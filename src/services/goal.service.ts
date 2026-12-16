import { Types } from "mongoose";
import {
  AuditLogModel,
  FinancialAccountModel,
  FinancialGoalModel,
  GoalAllocationModel,
  IFinancialGoal,
  TransactionModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { buildPaginationMeta } from "../utils/pagination";
import {
  computeAccountsSummary,
  fromPaise,
  toPaise,
} from "./accountBalance.service";
import {
  ContributeGoalInput,
  CreateGoalInput,
  ListGoalContributionsQuery,
  ListGoalsQuery,
  UpdateGoalInput,
  UpdateGoalStatusInput,
} from "../validators/goal.validator";

export interface GoalView {
  _id: string;
  userId: string;
  name: string;
  targetAmount: number;
  targetPaise: number;
  savedAmount: number;
  savedPaise: number;
  remainingAmount: number;
  remainingPaise: number;
  progressPercent: number;
  currency: string;
  monthlyContribution: number | null;
  estimatedMonthsLeft: number | null;
  targetDate: string | null;
  icon: string;
  status: "active" | "completed" | "archived";
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toGoalView(doc: Record<string, unknown>): GoalView {
  const targetPaise =
    typeof doc.targetPaise === "number" && doc.targetPaise > 0
      ? doc.targetPaise
      : toPaise(Number(doc.targetAmount ?? 0));
  const savedPaise =
    typeof doc.savedPaise === "number" && doc.savedPaise >= 0
      ? doc.savedPaise
      : toPaise(Number(doc.savedAmount ?? 0));
  const remainingPaise = Math.max(0, targetPaise - savedPaise);
  const progressPercent =
    targetPaise > 0
      ? Math.min(100, Math.round((savedPaise * 10000) / targetPaise) / 100)
      : 0;
  const monthlyContribution =
    typeof doc.monthlyContribution === "number" ? doc.monthlyContribution : null;
  const monthlyPaise = monthlyContribution ? toPaise(monthlyContribution) : 0;
  const estimatedMonthsLeft =
    remainingPaise === 0
      ? 0
      : monthlyPaise > 0
        ? Math.ceil(remainingPaise / monthlyPaise)
        : null;

  return {
    _id: String(doc._id),
    userId: String(doc.userId),
    name: String(doc.name ?? ""),
    targetAmount: fromPaise(targetPaise),
    targetPaise,
    savedAmount: fromPaise(savedPaise),
    savedPaise,
    remainingAmount: fromPaise(remainingPaise),
    remainingPaise,
    progressPercent,
    currency: String(doc.currency ?? "INR"),
    monthlyContribution,
    estimatedMonthsLeft,
    targetDate: doc.targetDate ? new Date(doc.targetDate as Date).toISOString() : null,
    icon: String(doc.icon ?? "target"),
    status: (doc.status as IFinancialGoal["status"]) ?? "active",
    completedAt: doc.completedAt ? new Date(doc.completedAt as Date).toISOString() : null,
    archivedAt: doc.archivedAt ? new Date(doc.archivedAt as Date).toISOString() : null,
    createdAt: new Date((doc.createdAt as Date) ?? Date.now()).toISOString(),
    updatedAt: new Date((doc.updatedAt as Date) ?? Date.now()).toISOString(),
  };
}

async function writeGoalAudit(userId: string, action: string, goalId: string) {
  await AuditLogModel.create({
    userId: new Types.ObjectId(userId),
    action,
    resourceType: "goal",
    resourceId: goalId,
  }).catch(() => undefined);
}

export async function createGoal(userId: string, input: CreateGoalInput) {
  const targetPaise = toPaise(input.targetAmount);
  const targetAmount = fromPaise(targetPaise);

  const created = await FinancialGoalModel.create({
    userId: new Types.ObjectId(userId),
    name: input.name,
    targetAmount,
    targetPaise,
    savedAmount: 0,
    savedPaise: 0,
    currency: input.currency,
    monthlyContribution:
      typeof input.monthlyContribution === "number"
        ? fromPaise(toPaise(input.monthlyContribution))
        : null,
    targetDate: input.targetDate ? new Date(input.targetDate) : null,
    icon: input.icon,
    status: "active",
  });

  await writeGoalAudit(userId, "GOAL_CREATED", String(created._id));
  return { goal: toGoalView(created.toObject() as unknown as Record<string, unknown>) };
}

export async function listGoals(userId: string, query: ListGoalsQuery) {
  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  };
  if (query.status) filter.status = query.status;

  const rawGoals = await FinancialGoalModel.find(filter)
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  let views = rawGoals.map((g) => toGoalView(g as unknown as Record<string, unknown>));

  if (query.search) {
    const q = query.search.toLowerCase();
    views = views.filter((g) => g.name.toLowerCase().includes(q));
  }

  const dir = query.sortOrder === "asc" ? 1 : -1;
  views.sort((a, b) => {
    if (query.sortBy === "targetAmount") return (a.targetPaise - b.targetPaise) * dir;
    if (query.sortBy === "progress") return (a.progressPercent - b.progressPercent) * dir;
    return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
  });

  const totalTargetPaise = views.reduce((s, g) => s + g.targetPaise, 0);
  const totalSavedPaise = views.reduce((s, g) => s + g.savedPaise, 0);

  const total = views.length;
  const skip = (query.page - 1) * query.limit;
  const items = views.slice(skip, skip + query.limit);

  return {
    items,
    summary: {
      totalGoals: total,
      activeCount: views.filter((g) => g.status === "active").length,
      completedCount: views.filter((g) => g.status === "completed").length,
      archivedCount: views.filter((g) => g.status === "archived").length,
      totalTargetAmount: fromPaise(totalTargetPaise),
      totalTargetPaise,
      totalSavedAmount: fromPaise(totalSavedPaise),
      totalSavedPaise,
    },
    pagination: buildPaginationMeta(total, query.page, query.limit),
  };
}

export async function getGoalById(userId: string, goalId: string) {
  const raw = await FinancialGoalModel.findOne({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  const recentContributions = await GoalAllocationModel.find({
    goalId: new Types.ObjectId(goalId),
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean()
    .exec();

  return {
    goal: toGoalView(raw as unknown as Record<string, unknown>),
    recentContributions,
  };
}

export async function updateGoal(
  userId: string,
  goalId: string,
  input: UpdateGoalInput,
) {
  const existing = await FinancialGoalModel.findOne({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  const existingSavedPaise =
    typeof existing.savedPaise === "number" && existing.savedPaise > 0
      ? existing.savedPaise
      : toPaise(existing.savedAmount);

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.icon !== undefined) updates.icon = input.icon;
  if (input.monthlyContribution !== undefined) {
    updates.monthlyContribution =
      input.monthlyContribution === null
        ? null
        : fromPaise(toPaise(input.monthlyContribution));
  }
  if (input.targetDate !== undefined) {
    updates.targetDate = input.targetDate ? new Date(input.targetDate) : null;
  }

  if (input.targetAmount !== undefined) {
    const nextTargetPaise = toPaise(input.targetAmount);
    if (nextTargetPaise < existingSavedPaise) {
      throw new ApiError(
        400,
        "targetAmount cannot be less than already savedAmount",
        "VALIDATION_ERROR",
      );
    }
    updates.targetPaise = nextTargetPaise;
    updates.targetAmount = fromPaise(nextTargetPaise);
    if (nextTargetPaise === existingSavedPaise && existing.status === "active") {
      updates.status = "completed";
      updates.completedAt = new Date();
    } else if (nextTargetPaise > existingSavedPaise && existing.status === "completed") {
      updates.status = "active";
      updates.completedAt = null;
    }
  }

  const updated = await FinancialGoalModel.findOneAndUpdate(
    { _id: new Types.ObjectId(goalId), userId: new Types.ObjectId(userId), deletedAt: null },
    { $set: updates },
    { new: true, runValidators: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  await writeGoalAudit(userId, "GOAL_UPDATED", goalId);
  return { goal: toGoalView(updated as unknown as Record<string, unknown>) };
}

export async function deleteGoal(userId: string, goalId: string) {
  const deleted = await FinancialGoalModel.findOneAndUpdate(
    { _id: new Types.ObjectId(goalId), userId: new Types.ObjectId(userId), deletedAt: null },
    { $set: { deletedAt: new Date(), status: "archived", archivedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  await writeGoalAudit(userId, "GOAL_DELETED", goalId);
  return { deletedId: goalId };
}

export async function contributeToGoal(
  userId: string,
  goalId: string,
  input: ContributeGoalInput & { idempotencyKey?: string },
) {
  if (input.idempotencyKey) {
    const existingTx = await TransactionModel.findOne({
      userId: new Types.ObjectId(userId),
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existingTx) {
      const [existingGoal, existingAlloc] = await Promise.all([
        FinancialGoalModel.findOne({
          _id: new Types.ObjectId(goalId),
          userId: new Types.ObjectId(userId),
          deletedAt: null,
        })
          .lean()
          .exec(),
        GoalAllocationModel.findOne({
          transactionId: existingTx._id,
        }).exec(),
      ]);
      if (existingGoal && existingAlloc) {
        return {
          goal: toGoalView(existingGoal as unknown as Record<string, unknown>),
          contribution: existingAlloc,
        };
      }
    }
  }

  const goal = await FinancialGoalModel.findOne({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  }).exec();

  if (!goal) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }
  if (goal.status === "archived") {
    throw new ApiError(400, "Cannot contribute to an archived goal", "GOAL_ARCHIVED");
  }

  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
    isArchived: false,
  })
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }

  const amountPaise = toPaise(input.amount);
  const targetPaise =
    typeof goal.targetPaise === "number" && goal.targetPaise > 0
      ? goal.targetPaise
      : toPaise(goal.targetAmount);
  const savedPaise =
    typeof goal.savedPaise === "number" && goal.savedPaise >= 0
      ? goal.savedPaise
      : toPaise(goal.savedAmount);

  let nextSavedPaise: number;
  if (input.direction === "allocate") {
    const remainingPaise = targetPaise - savedPaise;
    if (amountPaise > remainingPaise) {
      throw new ApiError(
        400,
        "Contribution exceeds remaining goal target",
        "GOAL_OVER_CONTRIBUTION",
      );
    }

    const summary = await computeAccountsSummary(userId, false);
    const computedAcc = summary.accounts.find((a) => a._id === input.accountId);
    const availablePaise =
      computedAcc?.availableBalancePaise ?? computedAcc?.currentBalancePaise ?? 0;
    if (amountPaise > availablePaise) {
      throw new ApiError(
        400,
        "Insufficient available balance in selected account",
        "INSUFFICIENT_BALANCE",
      );
    }
    nextSavedPaise = savedPaise + amountPaise;
  } else {
    if (amountPaise > savedPaise) {
      throw new ApiError(
        400,
        "Release amount exceeds saved goal balance",
        "INSUFFICIENT_GOAL_BALANCE",
      );
    }
    nextSavedPaise = savedPaise - amountPaise;
  }

  const nextStatus: IFinancialGoal["status"] =
    nextSavedPaise >= targetPaise ? "completed" : "active";

  const updatedGoal = await FinancialGoalModel.findOneAndUpdate(
    { _id: goal._id, userId: new Types.ObjectId(userId), deletedAt: null },
    {
      $set: {
        savedPaise: nextSavedPaise,
        savedAmount: fromPaise(nextSavedPaise),
        status: nextStatus,
        completedAt: nextStatus === "completed" ? new Date() : null,
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  const ledgerTx = await TransactionModel.create({
    userId: new Types.ObjectId(userId),
    accountId: new Types.ObjectId(input.accountId),
    type: input.direction === "allocate" ? "goal_allocation" : "goal_release",
    status: "posted",
    amountPaise,
    amount: fromPaise(amountPaise),
    currency: account.currency || goal.currency || "INR",
    name:
      input.direction === "allocate"
        ? `Goal allocation: ${goal.name}`
        : `Goal release: ${goal.name}`,
    occurredAt: new Date(),
    note: input.note ?? null,
    relatedEntityType: "goal",
    relatedEntityId: goal._id,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });

  const allocation = await GoalAllocationModel.create({
    userId: new Types.ObjectId(userId),
    goalId: goal._id,
    accountId: new Types.ObjectId(input.accountId),
    transactionId: ledgerTx._id,
    direction: input.direction,
    amount: fromPaise(amountPaise),
    amountPaise,
    note: input.note ?? null,
  });

  await writeGoalAudit(userId, `GOAL_${input.direction.toUpperCase()}`, goalId);

  return {
    goal: toGoalView(updatedGoal as unknown as Record<string, unknown>),
    contribution: allocation,
  };
}

export async function listGoalContributions(
  userId: string,
  goalId: string,
  query: ListGoalContributionsQuery,
) {
  const goal = await FinancialGoalModel.findOne({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .select("_id")
    .lean()
    .exec();

  if (!goal) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  const filter: Record<string, unknown> = {
    goalId: new Types.ObjectId(goalId),
  };
  if (query.direction) filter.direction = query.direction;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    GoalAllocationModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean()
      .exec(),
    GoalAllocationModel.countDocuments(filter).exec(),
  ]);

  return {
    goalId,
    items,
    pagination: buildPaginationMeta(total, query.page, query.limit),
  };
}

export async function getGoalProgress(userId: string, goalId: string) {
  const raw = await FinancialGoalModel.findOne({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  const view = toGoalView(raw as unknown as Record<string, unknown>);
  const allocationCount = await GoalAllocationModel.countDocuments({
    goalId: new Types.ObjectId(goalId),
  }).exec();

  return {
    goalId: view._id,
    name: view.name,
    targetAmount: view.targetAmount,
    targetPaise: view.targetPaise,
    savedAmount: view.savedAmount,
    savedPaise: view.savedPaise,
    remainingAmount: view.remainingAmount,
    remainingPaise: view.remainingPaise,
    progressPercent: view.progressPercent,
    monthlyContribution: view.monthlyContribution,
    estimatedMonthsLeft: view.estimatedMonthsLeft,
    status: view.status,
    allocationCount,
  };
}

export async function updateGoalStatus(
  userId: string,
  goalId: string,
  input: UpdateGoalStatusInput,
) {
  const now = new Date();
  const updates: Record<string, unknown> = { status: input.status };
  if (input.status === "completed") {
    updates.completedAt = now;
    updates.archivedAt = null;
  } else if (input.status === "archived") {
    updates.archivedAt = now;
  } else {
    updates.completedAt = null;
    updates.archivedAt = null;
  }

  const updated = await FinancialGoalModel.findOneAndUpdate(
    { _id: new Types.ObjectId(goalId), userId: new Types.ObjectId(userId), deletedAt: null },
    { $set: updates },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  await writeGoalAudit(userId, `GOAL_STATUS_${input.status.toUpperCase()}`, goalId);
  return { goal: toGoalView(updated as unknown as Record<string, unknown>) };
}
