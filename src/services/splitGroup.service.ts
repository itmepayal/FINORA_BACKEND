import { Types } from "mongoose";
import {
  SplitActivityModel,
  SplitGroupExpenseModel,
  SplitGroupModel,
  SplitParticipantModel,
  SplitSettlementModel,
  UserModel,
  type ISplitActivity,
  type ISplitGroup,
  type ISplitParticipant,
  type SplitActivityAction,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { fromPaise, toPaise } from "./accountBalance.service";
import { dispatchNotification } from "./notification-dispatcher.service";
import {
  calculateSplitAllocations,
  simplifyGroupBalances,
} from "./splitCalculation";
import type {
  AddParticipantsInput,
  CreateGroupExpenseInput,
  CreateGroupInput,
  CreateSettlementInput,
  GroupActivityQuery,
  GroupReportQuery,
  ListGroupExpensesQuery,
  ListGroupsQuery,
  ListSettlementsQuery,
  RejectSettlementInput,
  UpdateGroupExpenseInput,
  UpdateGroupInput,
} from "../validators/splitGroup.validator";

function notifyBestEffort(
  userId: string,
  title: string,
  body: string,
  idempotencyKey: string,
  data?: Record<string, string>,
) {
  void dispatchNotification({
    userId,
    category: "transaction",
    title,
    body,
    route: "/screens/split-udhaar",
    idempotencyKey,
    data,
  }).catch(() => undefined);
}

async function logGroupActivity(
  groupId: Types.ObjectId,
  actorUserId: Types.ObjectId,
  action: SplitActivityAction,
  summary: string,
  targetId?: Types.ObjectId | null,
  metadata?: Record<string, unknown>,
): Promise<ISplitActivity> {
  return SplitActivityModel.create({
    groupId,
    actorUserId,
    action,
    summary,
    targetId: targetId ?? null,
    metadata,
  });
}

async function assertGroupExists(groupId: string): Promise<ISplitGroup> {
  const group = await SplitGroupModel.findById(groupId).exec();
  if (!group) {
    throw ApiError.notFound("Split group not found", "SPLIT_GROUP_NOT_FOUND");
  }
  return group;
}

async function assertActiveMember(
  groupId: string,
  userId: string,
): Promise<{ group: ISplitGroup; participant: ISplitParticipant }> {
  const [group, participant] = await Promise.all([
    assertGroupExists(groupId),
    SplitParticipantModel.findOne({
      groupId: new Types.ObjectId(groupId),
      userId: new Types.ObjectId(userId),
      status: "active",
    }).exec(),
  ]);

  if (!participant) {
    throw ApiError.forbidden(
      "You are not an active participant of this split group",
      "SPLIT_GROUP_FORBIDDEN",
    );
  }
  return { group, participant };
}

async function assertGroupAdmin(
  groupId: string,
  userId: string,
): Promise<{ group: ISplitGroup; participant: ISplitParticipant }> {
  const { group, participant } = await assertActiveMember(groupId, userId);
  if (
    participant.role !== "admin" &&
    String(group.createdBy) !== String(userId)
  ) {
    throw ApiError.forbidden(
      "Only a group admin can perform this action",
      "SPLIT_GROUP_ADMIN_REQUIRED",
    );
  }
  return { group, participant };
}

function assertGroupActive(group: ISplitGroup) {
  if (group.status === "archived") {
    throw new ApiError(
      400,
      "Cannot modify an archived split group",
      "SPLIT_GROUP_ARCHIVED",
    );
  }
}

export interface ParticipantBalanceSummary {
  userId: string;
  displayName: string;
  role: string;
  status: string;
  paidPaise: number;
  paid: number;
  owedPaise: number;
  owed: number;
  settlementsPaidPaise: number;
  settlementsPaid: number;
  settlementsReceivedPaise: number;
  settlementsReceived: number;
  netBalancePaise: number;
  netBalance: number;
  receivablePaise: number;
  receivable: number;
  payablePaise: number;
  payable: number;
}

export async function computeGroupLedgerBalances(groupId: string) {
  const groupObjId = new Types.ObjectId(groupId);
  const [participants, expenses, settlements] = await Promise.all([
    SplitParticipantModel.find({ groupId: groupObjId }).lean().exec(),
    SplitGroupExpenseModel.find({ groupId: groupObjId, status: "active" })
      .lean()
      .exec(),
    SplitSettlementModel.find({
      groupId: groupObjId,
      status: { $in: ["confirmed", "pending"] },
    })
      .lean()
      .exec(),
  ]);

  const paidMap = new Map<string, number>();
  const owedMap = new Map<string, number>();
  const settPaidMap = new Map<string, number>();
  const settRecvMap = new Map<string, number>();
  const pendingOutMap = new Map<string, number>();

  let totalGroupExpensesPaise = 0;
  for (const exp of expenses) {
    totalGroupExpensesPaise += exp.amountPaise;
    const payerId = String(exp.paidByUserId);
    paidMap.set(payerId, (paidMap.get(payerId) ?? 0) + exp.amountPaise);
    for (const alloc of exp.allocations) {
      const uid = String(alloc.userId);
      owedMap.set(uid, (owedMap.get(uid) ?? 0) + alloc.amountPaise);
    }
  }

  let totalConfirmedSettlementsPaise = 0;
  let totalPendingSettlementsPaise = 0;
  for (const s of settlements) {
    const fromId = String(s.fromUserId);
    const toId = String(s.toUserId);
    if (s.status === "confirmed") {
      totalConfirmedSettlementsPaise += s.amountPaise;
      settPaidMap.set(fromId, (settPaidMap.get(fromId) ?? 0) + s.amountPaise);
      settRecvMap.set(toId, (settRecvMap.get(toId) ?? 0) + s.amountPaise);
    } else if (s.status === "pending") {
      totalPendingSettlementsPaise += s.amountPaise;
      pendingOutMap.set(
        fromId,
        (pendingOutMap.get(fromId) ?? 0) + s.amountPaise,
      );
    }
  }

  const participantBalances: ParticipantBalanceSummary[] = participants.map(
    (p) => {
      const uid = String(p.userId);
      const paidPaise = paidMap.get(uid) ?? 0;
      const owedPaise = owedMap.get(uid) ?? 0;
      const settlementsPaidPaise = settPaidMap.get(uid) ?? 0;
      const settlementsReceivedPaise = settRecvMap.get(uid) ?? 0;
      const netBalancePaise =
        paidPaise - owedPaise + settlementsPaidPaise - settlementsReceivedPaise;
      const receivablePaise = netBalancePaise > 0 ? netBalancePaise : 0;
      const payablePaise = netBalancePaise < 0 ? -netBalancePaise : 0;

      return {
        userId: uid,
        displayName: p.displayName,
        role: p.role,
        status: p.status,
        paidPaise,
        paid: fromPaise(paidPaise),
        owedPaise,
        owed: fromPaise(owedPaise),
        settlementsPaidPaise,
        settlementsPaid: fromPaise(settlementsPaidPaise),
        settlementsReceivedPaise,
        settlementsReceived: fromPaise(settlementsReceivedPaise),
        netBalancePaise,
        netBalance: fromPaise(netBalancePaise),
        receivablePaise,
        receivable: fromPaise(receivablePaise),
        payablePaise,
        payable: fromPaise(payablePaise),
      };
    },
  );

  const totalReceivablePaise = participantBalances.reduce(
    (s, b) => s + b.receivablePaise,
    0,
  );
  const totalPayablePaise = participantBalances.reduce(
    (s, b) => s + b.payablePaise,
    0,
  );

  return {
    totalGroupExpensesPaise,
    totalGroupExpenses: fromPaise(totalGroupExpensesPaise),
    expenseCount: expenses.length,
    totalConfirmedSettlementsPaise,
    totalConfirmedSettlements: fromPaise(totalConfirmedSettlementsPaise),
    totalPendingSettlementsPaise,
    totalPendingSettlements: fromPaise(totalPendingSettlementsPaise),
    totalReceivablePaise,
    totalReceivable: fromPaise(totalReceivablePaise),
    totalPayablePaise,
    totalPayable: fromPaise(totalPayablePaise),
    participantBalances,
    pendingOutMap,
  };
}

export async function createSplitGroup(
  userId: string,
  input: CreateGroupInput,
) {
  const creatorObjId = new Types.ObjectId(userId);
  const uniqueIds = Array.from(
    new Set([userId, ...(input.participantUserIds ?? [])]),
  );

  const users = await UserModel.find({
    _id: { $in: uniqueIds.map((id) => new Types.ObjectId(id)) },
  })
    .select("_id name displayName email")
    .lean()
    .exec();

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  if (!userMap.has(userId)) {
    throw ApiError.notFound("Authenticated user not found", "USER_NOT_FOUND");
  }
  for (const pid of uniqueIds) {
    if (!userMap.has(pid)) {
      throw ApiError.notFound(
        `Participant user not found: ${pid}`,
        "PARTICIPANT_USER_NOT_FOUND",
      );
    }
  }

  const group = await SplitGroupModel.create({
    name: input.name,
    description: input.description ?? "",
    createdBy: creatorObjId,
    currency: input.currency,
    status: "active",
  });

  const participants = await SplitParticipantModel.insertMany(
    uniqueIds.map((uid) => {
      const u = userMap.get(uid)!;
      return {
        groupId: group._id,
        userId: new Types.ObjectId(uid),
        displayName:
          (u as { displayName?: string; name?: string }).displayName ||
          (u as { name?: string }).name ||
          "Finora User",
        email: (u as { email?: string }).email,
        role: uid === userId ? "admin" : "member",
        status: "active",
        joinedAt: new Date(),
      };
    }),
  );

  await logGroupActivity(
    group._id as Types.ObjectId,
    creatorObjId,
    "group_created",
    `Created split group "${group.name}"`,
    group._id as Types.ObjectId,
  );

  for (const uid of uniqueIds) {
    if (uid !== userId) {
      notifyBestEffort(
        uid,
        `Added to ${group.name}`,
        `You were added to the split group "${group.name}".`,
        `split-group-add:${String(group._id)}:${uid}`,
        { groupId: String(group._id) },
      );
    }
  }

  return { group: group.toObject(), participants };
}

export async function listSplitGroups(
  userId: string,
  query: ListGroupsQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const memberships = await SplitParticipantModel.find({
    userId: userObjId,
    status: "active",
  })
    .select("groupId")
    .lean()
    .exec();

  const groupIds = memberships.map((m) => m.groupId);
  if (!groupIds.length) {
    return {
      groups: [],
      pagination: {
        page: query.page,
        limit: query.limit,
        total: 0,
        totalPages: 0,
      },
    };
  }

  const filter: Record<string, unknown> = { _id: { $in: groupIds } };
  if (query.status !== "all") {
    filter.status = query.status;
  }

  const skip = (query.page - 1) * query.limit;
  const [groups, total] = await Promise.all([
    SplitGroupModel.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean()
      .exec(),
    SplitGroupModel.countDocuments(filter),
  ]);

  const enriched = await Promise.all(
    groups.map(async (g) => {
      const ledger = await computeGroupLedgerBalances(String(g._id));
      const myBal = ledger.participantBalances.find((b) => b.userId === userId);
      return {
        ...g,
        participantCount: ledger.participantBalances.filter(
          (b) => b.status === "active",
        ).length,
        totalExpensesPaise: ledger.totalGroupExpensesPaise,
        totalExpenses: ledger.totalGroupExpenses,
        myNetBalancePaise: myBal?.netBalancePaise ?? 0,
        myNetBalance: myBal?.netBalance ?? 0,
      };
    }),
  );

  return {
    groups: enriched,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getSplitGroupDetails(groupId: string, userId: string) {
  const { group } = await assertActiveMember(groupId, userId);
  const [ledger, recentExpenses, recentSettlements] = await Promise.all([
    computeGroupLedgerBalances(groupId),
    SplitGroupExpenseModel.find({ groupId: group._id, status: "active" })
      .sort({ expenseDate: -1, createdAt: -1 })
      .limit(10)
      .lean()
      .exec(),
    SplitSettlementModel.find({ groupId: group._id })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean()
      .exec(),
  ]);

  return {
    group: group.toObject(),
    balances: ledger,
    recentExpenses,
    recentSettlements,
  };
}

export async function updateSplitGroup(
  groupId: string,
  userId: string,
  input: UpdateGroupInput,
) {
  const { group } = await assertGroupAdmin(groupId, userId);
  if (input.name !== undefined) group.name = input.name;
  if (input.description !== undefined) group.description = input.description;
  if (input.status !== undefined) {
    group.status = input.status;
    group.archivedAt = input.status === "archived" ? new Date() : null;
  }
  await group.save();

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(userId),
    input.status === "archived" ? "group_archived" : "group_updated",
    input.status === "archived"
      ? `Archived group "${group.name}"`
      : `Updated group "${group.name}"`,
    group._id as Types.ObjectId,
  );

  return { group: group.toObject() };
}

export async function archiveSplitGroup(groupId: string, userId: string) {
  const { group } = await assertGroupAdmin(groupId, userId);
  group.status = "archived";
  group.archivedAt = new Date();
  await group.save();

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(userId),
    "group_archived",
    `Archived group "${group.name}"`,
    group._id as Types.ObjectId,
  );

  return { group: group.toObject() };
}

export async function listGroupParticipants(groupId: string, userId: string) {
  await assertActiveMember(groupId, userId);
  const ledger = await computeGroupLedgerBalances(groupId);
  return { participants: ledger.participantBalances };
}

export async function addGroupParticipants(
  groupId: string,
  userId: string,
  input: AddParticipantsInput,
) {
  const { group } = await assertGroupAdmin(groupId, userId);
  assertGroupActive(group);

  const candidateIds = Array.from(
    new Set([
      ...(input.userId ? [input.userId] : []),
      ...(input.userIds ?? []),
    ]),
  );

  const users = await UserModel.find({
    _id: { $in: candidateIds.map((id) => new Types.ObjectId(id)) },
  })
    .select("_id name displayName email")
    .lean()
    .exec();

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  for (const cid of candidateIds) {
    if (!userMap.has(cid)) {
      throw ApiError.notFound(
        `User not found: ${cid}`,
        "PARTICIPANT_USER_NOT_FOUND",
      );
    }
  }

  const added: ISplitParticipant[] = [];
  for (const cid of candidateIds) {
    const u = userMap.get(cid)!;
    const displayName =
      (u as { displayName?: string; name?: string }).displayName ||
      (u as { name?: string }).name ||
      "Finora User";

    const existing = await SplitParticipantModel.findOne({
      groupId: group._id,
      userId: new Types.ObjectId(cid),
    }).exec();

    if (existing) {
      if (existing.status === "active") continue;
      existing.status = "active";
      existing.leftAt = null;
      existing.joinedAt = new Date();
      existing.displayName = displayName;
      await existing.save();
      added.push(existing);
    } else {
      const created = await SplitParticipantModel.create({
        groupId: group._id,
        userId: new Types.ObjectId(cid),
        displayName,
        email: (u as { email?: string }).email,
        role: "member",
        status: "active",
        joinedAt: new Date(),
      });
      added.push(created);
    }

    await logGroupActivity(
      group._id as Types.ObjectId,
      new Types.ObjectId(userId),
      "participant_added",
      `Added ${displayName} to group`,
      new Types.ObjectId(cid),
    );

    notifyBestEffort(
      cid,
      `Added to ${group.name}`,
      `You were added to split group "${group.name}".`,
      `split-group-add:${String(group._id)}:${cid}:${Date.now()}`,
      { groupId: String(group._id) },
    );
  }

  const participants = await SplitParticipantModel.find({
    groupId: group._id,
    status: "active",
  })
    .lean()
    .exec();

  return { addedCount: added.length, participants };
}

export async function removeOrLeaveGroupParticipant(
  groupId: string,
  actorUserId: string,
  targetUserId: string,
) {
  const isSelfLeave = actorUserId === targetUserId;
  const { group } = isSelfLeave
    ? await assertActiveMember(groupId, actorUserId)
    : await assertGroupAdmin(groupId, actorUserId);

  assertGroupActive(group);

  const target = await SplitParticipantModel.findOne({
    groupId: group._id,
    userId: new Types.ObjectId(targetUserId),
    status: "active",
  }).exec();

  if (!target) {
    throw ApiError.notFound(
      "Active participant not found in group",
      "PARTICIPANT_NOT_FOUND",
    );
  }

  if (target.role === "admin" && String(group.createdBy) === targetUserId) {
    throw new ApiError(
      400,
      "Group creator cannot leave or be removed while group is active; archive the group instead",
      "CANNOT_REMOVE_GROUP_CREATOR",
    );
  }

  const ledger = await computeGroupLedgerBalances(groupId);
  const targetBal = ledger.participantBalances.find(
    (b) => b.userId === targetUserId,
  );
  if (targetBal && targetBal.netBalancePaise !== 0) {
    throw new ApiError(
      400,
      `Participant has an unsettled balance of ${fromPaise(targetBal.netBalancePaise)} ${group.currency}`,
      "PARTICIPANT_HAS_UNSETTLED_BALANCE",
    );
  }

  const pendingCount = await SplitSettlementModel.countDocuments({
    groupId: group._id,
    status: "pending",
    $or: [
      { fromUserId: new Types.ObjectId(targetUserId) },
      { toUserId: new Types.ObjectId(targetUserId) },
    ],
  });
  if (pendingCount > 0) {
    throw new ApiError(
      400,
      "Participant has pending settlements that must be resolved first",
      "PARTICIPANT_HAS_PENDING_SETTLEMENTS",
    );
  }

  target.status = isSelfLeave ? "left" : "removed";
  target.leftAt = new Date();
  await target.save();

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(actorUserId),
    isSelfLeave ? "participant_left" : "participant_removed",
    isSelfLeave
      ? `${target.displayName} left the group`
      : `Removed ${target.displayName} from the group`,
    target.userId,
  );

  return { participant: target.toObject() };
}

export async function createGroupExpense(
  groupId: string,
  userId: string,
  input: CreateGroupExpenseInput,
) {
  const { group } = await assertActiveMember(groupId, userId);
  assertGroupActive(group);

  if (input.currency && input.currency !== group.currency) {
    throw new ApiError(
      400,
      `Expense currency (${input.currency}) must match group currency (${group.currency})`,
      "CURRENCY_MISMATCH",
    );
  }

  if (input.idempotencyKey) {
    const existing = await SplitGroupExpenseModel.findOne({
      groupId: group._id,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();
    if (existing) {
      return { expense: existing, idempotentReplay: true };
    }
  }

  const paidByUserId = input.paidByUserId ?? userId;
  const activeParticipants = await SplitParticipantModel.find({
    groupId: group._id,
    status: "active",
  })
    .lean()
    .exec();
  const activeIds = new Set(activeParticipants.map((p) => String(p.userId)));

  if (!activeIds.has(paidByUserId)) {
    throw new ApiError(
      400,
      "Payer must be an active participant in the group",
      "PAYER_NOT_IN_GROUP",
    );
  }
  for (const alloc of input.allocations) {
    if (!activeIds.has(alloc.userId)) {
      throw new ApiError(
        400,
        `Allocated participant ${alloc.userId} is not an active member of the group`,
        "ALLOCATION_PARTICIPANT_NOT_IN_GROUP",
      );
    }
  }

  const { totalPaise, allocations } = calculateSplitAllocations(
    input.amount,
    input.splitMethod,
    input.allocations,
  );

  const expense = await SplitGroupExpenseModel.create({
    groupId: group._id,
    createdBy: new Types.ObjectId(userId),
    paidByUserId: new Types.ObjectId(paidByUserId),
    description: input.description,
    amount: fromPaise(totalPaise),
    amountPaise: totalPaise,
    currency: group.currency,
    splitMethod: input.splitMethod,
    expenseDate: input.expenseDate ? new Date(input.expenseDate) : new Date(),
    notes: input.notes ?? "",
    attachmentId: input.attachmentId
      ? new Types.ObjectId(input.attachmentId)
      : null,
    allocations: allocations.map((a) => ({
      userId: new Types.ObjectId(a.userId),
      amountPaise: a.amountPaise,
      amount: a.amount,
      percentage: a.percentage,
      shares: a.shares,
    })),
    status: "active",
    idempotencyKey: input.idempotencyKey ?? null,
  });

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(userId),
    "expense_created",
    `Added expense "${expense.description}" (${expense.amount} ${expense.currency})`,
    expense._id as Types.ObjectId,
    { amountPaise: totalPaise, splitMethod: input.splitMethod },
  );

  for (const alloc of allocations) {
    if (alloc.userId !== userId && alloc.amountPaise > 0) {
      notifyBestEffort(
        alloc.userId,
        `New split expense in ${group.name}`,
        `"${expense.description}" — your share is ${alloc.amount} ${group.currency}.`,
        `split-exp:${String(expense._id)}:${alloc.userId}`,
        { groupId: String(group._id), expenseId: String(expense._id) },
      );
    }
  }

  return { expense: expense.toObject(), idempotentReplay: false };
}

export async function listGroupExpenses(
  groupId: string,
  userId: string,
  query: ListGroupExpensesQuery,
) {
  const { group } = await assertActiveMember(groupId, userId);
  const filter: Record<string, unknown> = { groupId: group._id };
  if (query.status !== "all") {
    filter.status = query.status;
  }

  const skip = (query.page - 1) * query.limit;
  const [expenses, total] = await Promise.all([
    SplitGroupExpenseModel.find(filter)
      .sort({ expenseDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean()
      .exec(),
    SplitGroupExpenseModel.countDocuments(filter),
  ]);

  return {
    expenses,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getGroupExpenseById(expenseId: string, userId: string) {
  const expense = await SplitGroupExpenseModel.findById(expenseId).lean().exec();
  if (!expense) {
    throw ApiError.notFound("Split expense not found", "SPLIT_EXPENSE_NOT_FOUND");
  }
  await assertActiveMember(String(expense.groupId), userId);
  return { expense };
}

export async function updateGroupExpense(
  expenseId: string,
  userId: string,
  input: UpdateGroupExpenseInput,
) {
  const expense = await SplitGroupExpenseModel.findById(expenseId).exec();
  if (!expense) {
    throw ApiError.notFound("Split expense not found", "SPLIT_EXPENSE_NOT_FOUND");
  }
  if (expense.status === "voided") {
    throw new ApiError(
      400,
      "Cannot update a voided expense",
      "SPLIT_EXPENSE_VOIDED",
    );
  }

  const { group, participant } = await assertActiveMember(
    String(expense.groupId),
    userId,
  );
  assertGroupActive(group);

  const canModify =
    String(expense.createdBy) === userId ||
    String(expense.paidByUserId) === userId ||
    participant.role === "admin";
  if (!canModify) {
    throw ApiError.forbidden(
      "Only the expense creator, payer, or group admin can update this expense",
      "SPLIT_EXPENSE_FORBIDDEN",
    );
  }

  if (input.description !== undefined) expense.description = input.description;
  if (input.expenseDate !== undefined) {
    expense.expenseDate = new Date(input.expenseDate);
  }
  if (input.notes !== undefined) expense.notes = input.notes;
  if (input.attachmentId !== undefined) {
    expense.attachmentId = input.attachmentId
      ? new Types.ObjectId(input.attachmentId)
      : null;
  }

  const activeParticipants = await SplitParticipantModel.find({
    groupId: group._id,
    status: "active",
  })
    .lean()
    .exec();
  const activeIds = new Set(activeParticipants.map((p) => String(p.userId)));

  if (input.paidByUserId !== undefined) {
    if (!activeIds.has(input.paidByUserId)) {
      throw new ApiError(
        400,
        "Payer must be an active participant in the group",
        "PAYER_NOT_IN_GROUP",
      );
    }
    expense.paidByUserId = new Types.ObjectId(input.paidByUserId);
  }

  if (
    input.amount !== undefined ||
    input.splitMethod !== undefined ||
    input.allocations !== undefined
  ) {
    const nextAmount = input.amount ?? expense.amount;
    const nextMethod = input.splitMethod ?? expense.splitMethod;
    const nextRawAllocations =
      input.allocations ??
      expense.allocations.map((a) => ({
        userId: String(a.userId),
        amount: a.amount,
        percentage: a.percentage,
        shares: a.shares,
      }));

    for (const alloc of nextRawAllocations) {
      if (!activeIds.has(alloc.userId)) {
        throw new ApiError(
          400,
          `Allocated participant ${alloc.userId} is not an active member`,
          "ALLOCATION_PARTICIPANT_NOT_IN_GROUP",
        );
      }
    }

    const { totalPaise, allocations } = calculateSplitAllocations(
      nextAmount,
      nextMethod,
      nextRawAllocations,
    );
    expense.amountPaise = totalPaise;
    expense.amount = fromPaise(totalPaise);
    expense.splitMethod = nextMethod;
    expense.allocations = allocations.map((a) => ({
      userId: new Types.ObjectId(a.userId),
      amountPaise: a.amountPaise,
      amount: a.amount,
      percentage: a.percentage,
      shares: a.shares,
    }));
  }

  await expense.save();

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(userId),
    "expense_updated",
    `Updated expense "${expense.description}"`,
    expense._id as Types.ObjectId,
  );

  return { expense: expense.toObject() };
}

export async function voidGroupExpense(expenseId: string, userId: string) {
  const expense = await SplitGroupExpenseModel.findById(expenseId).exec();
  if (!expense) {
    throw ApiError.notFound("Split expense not found", "SPLIT_EXPENSE_NOT_FOUND");
  }
  const { group, participant } = await assertActiveMember(
    String(expense.groupId),
    userId,
  );
  assertGroupActive(group);

  const canVoid =
    String(expense.createdBy) === userId ||
    String(expense.paidByUserId) === userId ||
    participant.role === "admin";
  if (!canVoid) {
    throw ApiError.forbidden(
      "Only the expense creator, payer, or group admin can void this expense",
      "SPLIT_EXPENSE_FORBIDDEN",
    );
  }

  if (expense.status === "voided") {
    return { expense: expense.toObject(), alreadyVoided: true };
  }

  expense.status = "voided";
  expense.voidedAt = new Date();
  expense.voidedBy = new Types.ObjectId(userId);
  await expense.save();

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(userId),
    "expense_voided",
    `Voided expense "${expense.description}"`,
    expense._id as Types.ObjectId,
  );

  return { expense: expense.toObject(), alreadyVoided: false };
}

export async function getGroupBalances(groupId: string, userId: string) {
  const { group } = await assertActiveMember(groupId, userId);
  const ledger = await computeGroupLedgerBalances(groupId);
  return {
    groupId: String(group._id),
    currency: group.currency,
    ...ledger,
  };
}

export async function getGroupSummary(groupId: string, userId: string) {
  const { group } = await assertActiveMember(groupId, userId);
  const ledger = await computeGroupLedgerBalances(groupId);
  const myBalance = ledger.participantBalances.find((b) => b.userId === userId);
  return {
    group: group.toObject(),
    totalGroupExpensesPaise: ledger.totalGroupExpensesPaise,
    totalGroupExpenses: ledger.totalGroupExpenses,
    expenseCount: ledger.expenseCount,
    totalConfirmedSettlementsPaise: ledger.totalConfirmedSettlementsPaise,
    totalConfirmedSettlements: ledger.totalConfirmedSettlements,
    totalPendingSettlementsPaise: ledger.totalPendingSettlementsPaise,
    totalPendingSettlements: ledger.totalPendingSettlements,
    myBalance: myBalance ?? null,
    participantCount: ledger.participantBalances.filter(
      (b) => b.status === "active",
    ).length,
  };
}

export async function getGroupSimplifiedSettlements(
  groupId: string,
  userId: string,
) {
  const { group } = await assertActiveMember(groupId, userId);
  const ledger = await computeGroupLedgerBalances(groupId);
  const nameMap = new Map(
    ledger.participantBalances.map((p) => [p.userId, p.displayName]),
  );

  const suggestions = simplifyGroupBalances(
    ledger.participantBalances.map((b) => ({
      userId: b.userId,
      netBalancePaise: b.netBalancePaise,
    })),
  ).map((t) => ({
    ...t,
    fromDisplayName: nameMap.get(t.fromUserId) ?? "Member",
    toDisplayName: nameMap.get(t.toUserId) ?? "Member",
    currency: group.currency,
  }));

  return {
    groupId: String(group._id),
    currency: group.currency,
    suggestedSettlements: suggestions,
  };
}

export async function createGroupSettlement(
  groupId: string,
  actorUserId: string,
  input: CreateSettlementInput,
) {
  const { group } = await assertActiveMember(groupId, actorUserId);
  assertGroupActive(group);

  const fromUserId = input.fromUserId ?? actorUserId;
  const toUserId = input.toUserId;

  if (fromUserId === toUserId) {
    throw new ApiError(
      400,
      "Self-settlement is not allowed",
      "SELF_SETTLEMENT_FORBIDDEN",
    );
  }

  if (input.idempotencyKey) {
    const existing = await SplitSettlementModel.findOne({
      groupId: group._id,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();
    if (existing) {
      return { settlement: existing, idempotentReplay: true };
    }
  }

  const amountPaise = toPaise(input.amount);
  if (amountPaise <= 0) {
    throw new ApiError(
      400,
      "Settlement amount must be greater than 0",
      "INVALID_SETTLEMENT_AMOUNT",
    );
  }

  const ledger = await computeGroupLedgerBalances(groupId);
  const fromBal = ledger.participantBalances.find(
    (b) => b.userId === fromUserId && b.status === "active",
  );
  const toBal = ledger.participantBalances.find(
    (b) => b.userId === toUserId && b.status === "active",
  );

  if (!fromBal || !toBal) {
    throw new ApiError(
      400,
      "Both payer and receiver must be active group participants",
      "SETTLEMENT_PARTICIPANT_INVALID",
    );
  }

  const pendingOutgoing = ledger.pendingOutMap.get(fromUserId) ?? 0;
  const maxSettleablePaise = Math.max(0, fromBal.payablePaise - pendingOutgoing);

  if (fromBal.payablePaise <= 0) {
    throw new ApiError(
      400,
      "Payer does not owe any outstanding balance in this group",
      "NO_OUTSTANDING_PAYABLE",
    );
  }
  if (amountPaise > maxSettleablePaise) {
    throw new ApiError(
      400,
      `Settlement amount (${fromPaise(amountPaise)}) exceeds outstanding settleable balance (${fromPaise(maxSettleablePaise)})`,
      "SETTLEMENT_EXCEEDS_BALANCE",
    );
  }

  // Always created as 'pending' — never marked paid until receiver confirms
  const settlement = await SplitSettlementModel.create({
    groupId: group._id,
    fromUserId: new Types.ObjectId(fromUserId),
    toUserId: new Types.ObjectId(toUserId),
    createdBy: new Types.ObjectId(actorUserId),
    amount: fromPaise(amountPaise),
    amountPaise,
    currency: group.currency,
    status: "pending",
    note: input.note ?? "",
    idempotencyKey: input.idempotencyKey ?? null,
  });

  await logGroupActivity(
    group._id as Types.ObjectId,
    new Types.ObjectId(actorUserId),
    "settlement_created",
    `Recorded pending settlement of ${settlement.amount} ${settlement.currency} from ${fromBal.displayName} to ${toBal.displayName}`,
    settlement._id as Types.ObjectId,
    { amountPaise, fromUserId, toUserId },
  );

  notifyBestEffort(
    toUserId,
    `Settlement pending confirmation`,
    `${fromBal.displayName} recorded a ${settlement.amount} ${settlement.currency} payment in ${group.name}. Please confirm once received.`,
    `split-sett-req:${String(settlement._id)}`,
    { groupId: String(group._id), settlementId: String(settlement._id) },
  );

  return { settlement: settlement.toObject(), idempotentReplay: false };
}

export async function listGroupSettlements(
  groupId: string,
  userId: string,
  query: ListSettlementsQuery,
) {
  const { group } = await assertActiveMember(groupId, userId);
  const filter: Record<string, unknown> = { groupId: group._id };
  if (query.status !== "all") {
    filter.status = query.status;
  }

  const skip = (query.page - 1) * query.limit;
  const [settlements, total] = await Promise.all([
    SplitSettlementModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean()
      .exec(),
    SplitSettlementModel.countDocuments(filter),
  ]);

  return {
    settlements,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getSettlementById(settlementId: string, userId: string) {
  const settlement = await SplitSettlementModel.findById(settlementId)
    .lean()
    .exec();
  if (!settlement) {
    throw ApiError.notFound("Settlement not found", "SPLIT_SETTLEMENT_NOT_FOUND");
  }
  await assertActiveMember(String(settlement.groupId), userId);
  return { settlement };
}

export async function confirmGroupSettlement(
  settlementId: string,
  userId: string,
) {
  const existing = await SplitSettlementModel.findById(settlementId).exec();
  if (!existing) {
    throw ApiError.notFound("Settlement not found", "SPLIT_SETTLEMENT_NOT_FOUND");
  }
  const { group } = await assertActiveMember(String(existing.groupId), userId);

  if (String(existing.toUserId) !== userId) {
    throw ApiError.forbidden(
      "Only the receiving participant can confirm this settlement",
      "SETTLEMENT_CONFIRM_FORBIDDEN",
    );
  }

  const updated = await SplitSettlementModel.findOneAndUpdate(
    { _id: existing._id, status: "pending" },
    {
      $set: {
        status: "confirmed",
        confirmedAt: new Date(),
        confirmedBy: new Types.ObjectId(userId),
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw new ApiError(
      409,
      `Settlement cannot be confirmed from status "${existing.status}"`,
      "SETTLEMENT_INVALID_STATE_TRANSITION",
    );
  }

  await logGroupActivity(
    existing.groupId,
    new Types.ObjectId(userId),
    "settlement_confirmed",
    `Confirmed settlement of ${updated.amount} ${updated.currency}`,
    existing._id as Types.ObjectId,
  );

  notifyBestEffort(
    String(existing.fromUserId),
    `Settlement confirmed`,
    `Your ${updated.amount} ${updated.currency} settlement in ${group.name} was confirmed.`,
    `split-sett-conf:${String(existing._id)}`,
    { groupId: String(group._id), settlementId: String(existing._id) },
  );

  return { settlement: updated };
}

export async function rejectGroupSettlement(
  settlementId: string,
  userId: string,
  input: RejectSettlementInput,
) {
  const existing = await SplitSettlementModel.findById(settlementId).exec();
  if (!existing) {
    throw ApiError.notFound("Settlement not found", "SPLIT_SETTLEMENT_NOT_FOUND");
  }
  const { group } = await assertActiveMember(String(existing.groupId), userId);

  if (String(existing.toUserId) !== userId) {
    throw ApiError.forbidden(
      "Only the receiving participant can reject this settlement",
      "SETTLEMENT_REJECT_FORBIDDEN",
    );
  }

  const updated = await SplitSettlementModel.findOneAndUpdate(
    { _id: existing._id, status: "pending" },
    {
      $set: {
        status: "rejected",
        rejectedAt: new Date(),
        rejectedBy: new Types.ObjectId(userId),
        rejectionReason: input.reason ?? "",
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw new ApiError(
      409,
      `Settlement cannot be rejected from status "${existing.status}"`,
      "SETTLEMENT_INVALID_STATE_TRANSITION",
    );
  }

  await logGroupActivity(
    existing.groupId,
    new Types.ObjectId(userId),
    "settlement_rejected",
    `Rejected settlement of ${updated.amount} ${updated.currency}`,
    existing._id as Types.ObjectId,
    input.reason ? { reason: input.reason } : undefined,
  );

  notifyBestEffort(
    String(existing.fromUserId),
    `Settlement disputed`,
    `Your ${updated.amount} ${updated.currency} settlement in ${group.name} was rejected.`,
    `split-sett-rej:${String(existing._id)}`,
    { groupId: String(group._id), settlementId: String(existing._id) },
  );

  return { settlement: updated };
}

export async function cancelGroupSettlement(
  settlementId: string,
  userId: string,
) {
  const existing = await SplitSettlementModel.findById(settlementId).exec();
  if (!existing) {
    throw ApiError.notFound("Settlement not found", "SPLIT_SETTLEMENT_NOT_FOUND");
  }
  const { group, participant } = await assertActiveMember(
    String(existing.groupId),
    userId,
  );

  const canCancel =
    String(existing.fromUserId) === userId ||
    String(existing.createdBy) === userId ||
    participant.role === "admin";
  if (!canCancel) {
    throw ApiError.forbidden(
      "Only the payer, creator, or group admin can cancel this pending settlement",
      "SETTLEMENT_CANCEL_FORBIDDEN",
    );
  }

  const updated = await SplitSettlementModel.findOneAndUpdate(
    { _id: existing._id, status: "pending" },
    {
      $set: {
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledBy: new Types.ObjectId(userId),
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw new ApiError(
      409,
      `Settlement cannot be cancelled from status "${existing.status}"`,
      "SETTLEMENT_INVALID_STATE_TRANSITION",
    );
  }

  await logGroupActivity(
    existing.groupId,
    new Types.ObjectId(userId),
    "settlement_cancelled",
    `Cancelled pending settlement of ${updated.amount} ${updated.currency}`,
    existing._id as Types.ObjectId,
  );

  notifyBestEffort(
    String(existing.toUserId),
    `Settlement cancelled`,
    `A pending ${updated.amount} ${updated.currency} settlement in ${group.name} was cancelled.`,
    `split-sett-can:${String(existing._id)}`,
    { groupId: String(group._id), settlementId: String(existing._id) },
  );

  return { settlement: updated };
}

export async function getGroupReports(
  groupId: string,
  userId: string,
  query: GroupReportQuery,
) {
  const { group } = await assertActiveMember(groupId, userId);
  const ledger = await computeGroupLedgerBalances(groupId);

  const expenseFilter: Record<string, unknown> = {
    groupId: group._id,
    status: "active",
  };
  if (query.month) {
    const [yr, mo] = query.month.split("-").map(Number);
    const start = new Date(Date.UTC(yr, mo - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(yr, mo, 0, 23, 59, 59, 999));
    expenseFilter.expenseDate = { $gte: start, $lte: end };
  }

  const [filteredExpenses, pendingSettlements] = await Promise.all([
    SplitGroupExpenseModel.find(expenseFilter)
      .sort({ expenseDate: -1 })
      .lean()
      .exec(),
    SplitSettlementModel.find({ groupId: group._id, status: "pending" })
      .sort({ createdAt: -1 })
      .lean()
      .exec(),
  ]);

  const periodTotalPaise = filteredExpenses.reduce(
    (s, e) => s + e.amountPaise,
    0,
  );

  const monthlyMap = new Map<string, { month: string; totalPaise: number; count: number }>();
  for (const exp of filteredExpenses) {
    const d = new Date(exp.expenseDate);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const cur = monthlyMap.get(key) ?? { month: key, totalPaise: 0, count: 0 };
    cur.totalPaise += exp.amountPaise;
    cur.count += 1;
    monthlyMap.set(key, cur);
  }

  return {
    groupId: String(group._id),
    currency: group.currency,
    month: query.month ?? null,
    periodSummary: {
      totalExpensesPaise: periodTotalPaise,
      totalExpenses: fromPaise(periodTotalPaise),
      expenseCount: filteredExpenses.length,
    },
    monthlyBreakdown: [...monthlyMap.values()].map((m) => ({
      ...m,
      total: fromPaise(m.totalPaise),
    })),
    participantSummary: ledger.participantBalances,
    pendingDues: {
      totalReceivablePaise: ledger.totalReceivablePaise,
      totalReceivable: ledger.totalReceivable,
      totalPayablePaise: ledger.totalPayablePaise,
      totalPayable: ledger.totalPayable,
      pendingSettlements,
    },
  };
}

export async function getGroupActivity(
  groupId: string,
  userId: string,
  query: GroupActivityQuery,
) {
  const { group } = await assertActiveMember(groupId, userId);
  const skip = (query.page - 1) * query.limit;
  const [activities, total] = await Promise.all([
    SplitActivityModel.find({ groupId: group._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean()
      .exec(),
    SplitActivityModel.countDocuments({ groupId: group._id }),
  ]);

  return {
    activities,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
