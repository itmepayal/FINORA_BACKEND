import mongoose, { ClientSession, Types } from "mongoose";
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
  monthlyRequired: number | null;
  monthlyRequiredPaise: number | null;
  isOverdue: boolean;
  estimatedMonthsLeft: number | null;
  targetDate: string | null;
  icon: string;
  status: "active" | "completed" | "archived";
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_TZ_OFFSET_MINUTES = 330;

function toLocalDateParts(
  date: Date,
  tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES,
) {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  };
}

export function computeMonthlyRequired(params: {
  remainingPaise: number;
  status: string;
  targetDate: Date | string | null | undefined;
  referenceNow?: Date;
  tzOffsetMinutes?: number;
}): {
  monthlyRequired: number | null;
  monthlyRequiredPaise: number | null;
  isOverdue: boolean;
} {
  const {
    remainingPaise,
    status,
    targetDate,
    referenceNow = new Date(),
    tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES,
  } = params;

  if (status === "completed" || remainingPaise <= 0) {
    return { monthlyRequired: 0, monthlyRequiredPaise: 0, isOverdue: false };
  }
  if (!targetDate) {
    return {
      monthlyRequired: null,
      monthlyRequiredPaise: null,
      isOverdue: false,
    };
  }

  const targetObj = new Date(targetDate);
  if (Number.isNaN(targetObj.getTime())) {
    return {
      monthlyRequired: null,
      monthlyRequiredPaise: null,
      isOverdue: false,
    };
  }

  const nowParts = toLocalDateParts(referenceNow, tzOffsetMinutes);
  const targetParts = toLocalDateParts(targetObj, tzOffsetMinutes);

  const nowKey = nowParts.year * 10000 + nowParts.month * 100 + nowParts.day;
  const targetKey =
    targetParts.year * 10000 + targetParts.month * 100 + targetParts.day;

  if (targetKey < nowKey) {
    return {
      monthlyRequired: fromPaise(remainingPaise),
      monthlyRequiredPaise: remainingPaise,
      isOverdue: true,
    };
  }

  const monthsDiff =
    (targetParts.year - nowParts.year) * 12 +
    (targetParts.month - nowParts.month);
  const monthsLeft = Math.max(1, monthsDiff);
  const monthlyRequiredPaise = Math.ceil(remainingPaise / monthsLeft);

  return {
    monthlyRequired: fromPaise(monthlyRequiredPaise),
    monthlyRequiredPaise,
    isOverdue: false,
  };
}

export function toGoalView(
  doc: Record<string, unknown>,
  tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES,
  referenceNow = new Date(),
): GoalView {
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
    typeof doc.monthlyContribution === "number"
      ? doc.monthlyContribution
      : null;
  const monthlyPaise = monthlyContribution ? toPaise(monthlyContribution) : 0;
  const estimatedMonthsLeft =
    remainingPaise === 0
      ? 0
      : monthlyPaise > 0
        ? Math.ceil(remainingPaise / monthlyPaise)
        : null;
  const status = (doc.status as IFinancialGoal["status"]) ?? "active";
  const reqInfo = computeMonthlyRequired({
    remainingPaise,
    status,
    targetDate: doc.targetDate as Date | string | null | undefined,
    referenceNow,
    tzOffsetMinutes,
  });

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
    monthlyRequired: reqInfo.monthlyRequired,
    monthlyRequiredPaise: reqInfo.monthlyRequiredPaise,
    isOverdue: reqInfo.isOverdue,
    estimatedMonthsLeft,
    targetDate: doc.targetDate
      ? new Date(doc.targetDate as Date).toISOString()
      : null,
    icon: String(doc.icon ?? "target"),
    status,
    completedAt: doc.completedAt
      ? new Date(doc.completedAt as Date).toISOString()
      : null,
    archivedAt: doc.archivedAt
      ? new Date(doc.archivedAt as Date).toISOString()
      : null,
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
  return {
    goal: toGoalView(created.toObject() as unknown as Record<string, unknown>),
  };
}

export async function listGoals(userId: string, query: ListGoalsQuery) {
  const userObjId = new Types.ObjectId(userId);
  const tzOffset = query.tzOffsetMinutes ?? DEFAULT_TZ_OFFSET_MINUTES;
  const filter: Record<string, unknown> = {
    userId: userObjId,
    deletedAt: null,
  };
  if (query.status) filter.status = query.status;

  const [rawGoals, allNonDeletedGoals] = await Promise.all([
    FinancialGoalModel.find(filter).sort({ createdAt: -1 }).lean().exec(),
    FinancialGoalModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $in: ["active", "completed"] },
    })
      .select("targetAmount targetPaise savedAmount savedPaise status")
      .lean()
      .exec(),
  ]);

  let views = rawGoals.map((g) =>
    toGoalView(g as unknown as Record<string, unknown>, tzOffset),
  );

  if (query.search) {
    const q = query.search.toLowerCase();
    views = views.filter((g) => g.name.toLowerCase().includes(q));
  }

  const dir = query.sortOrder === "asc" ? 1 : -1;
  views.sort((a, b) => {
    if (query.sortBy === "targetAmount")
      return (a.targetPaise - b.targetPaise) * dir;
    if (query.sortBy === "progress")
      return (a.progressPercent - b.progressPercent) * dir;
    return (
      (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir
    );
  });

  let totalTargetPaise = 0;
  let totalSavedPaise = 0;
  let activeCount = 0;
  let completedCount = 0;
  for (const g of allNonDeletedGoals) {
    const t =
      typeof g.targetPaise === "number" && g.targetPaise > 0
        ? g.targetPaise
        : toPaise(Number(g.targetAmount ?? 0));
    const s =
      typeof g.savedPaise === "number" && g.savedPaise >= 0
        ? g.savedPaise
        : toPaise(Number(g.savedAmount ?? 0));
    totalTargetPaise += t;
    totalSavedPaise += s;
    if (g.status === "completed") completedCount += 1;
    else if (g.status === "active") activeCount += 1;
  }

  const total = views.length;
  const skip = (query.page - 1) * query.limit;
  const items = views.slice(skip, skip + query.limit);

  return {
    items,
    summary: {
      totalGoals: allNonDeletedGoals.length,
      activeCount,
      completedCount,
      archivedCount: 0,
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
    status: { $ne: "voided" },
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
    if (
      nextTargetPaise === existingSavedPaise &&
      existing.status === "active"
    ) {
      updates.status = "completed";
      updates.completedAt = new Date();
    } else if (
      nextTargetPaise > existingSavedPaise &&
      existing.status === "completed"
    ) {
      updates.status = "active";
      updates.completedAt = null;
    }
  }

  const updated = await FinancialGoalModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(goalId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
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

function isReplicaSetUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Transaction numbers are only allowed on a replica set") ||
    msg.includes("sessions are not supported")
  );
}

export async function deleteGoal(userId: string, goalId: string) {
  const userObjId = new Types.ObjectId(userId);
  const goalObjId = new Types.ObjectId(goalId);
  const now = new Date();

  const runDelete = async (session?: ClientSession) => {
    const opts = session ? { session } : undefined;
    const existing = await FinancialGoalModel.findOne(
      { _id: goalObjId, userId: userObjId, deletedAt: null },
      null,
      opts,
    )
      .lean()
      .exec();

    if (!existing) {
      throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
    }

    const existingSavedPaise =
      typeof existing.savedPaise === "number" && existing.savedPaise > 0
        ? existing.savedPaise
        : toPaise(Number(existing.savedAmount ?? 0));

    await FinancialGoalModel.findOneAndUpdate(
      { _id: goalObjId, userId: userObjId, deletedAt: null },
      {
        $set: {
          deletedAt: now,
          status: "archived",
          archivedAt: now,
          keepReserved: false,
          savedPaise: 0,
          savedAmount: 0,
        },
      },
      { new: true, ...(opts ?? {}) },
    )
      .lean()
      .exec();

    const activeAllocs = await GoalAllocationModel.find(
      { goalId: goalObjId, status: { $ne: "voided" } },
      null,
      opts,
    )
      .select("_id accountId transactionId")
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    if (activeAllocs.length > 0) {
      await GoalAllocationModel.updateMany(
        { goalId: goalObjId, status: { $ne: "voided" } },
        { $set: { status: "voided", voidedAt: now } },
        opts,
      ).exec();
    }

    if (existingSavedPaise > 0) {
      const releaseAccountId = activeAllocs[0]?.accountId ?? null;
      if (releaseAccountId) {
        const txPayload = {
          userId: userObjId,
          accountId: releaseAccountId,
          type: "goal_transfer_out" as const,
          status: "posted" as const,
          amountPaise: existingSavedPaise,
          amount: fromPaise(existingSavedPaise),
          currency: existing.currency || "INR",
          name: `Withdrawn from ${existing.name}`,
          occurredAt: now,
          note: "Released on goal deletion",
          relatedEntityType: "goal" as const,
          relatedEntityId: goalObjId,
        };
        if (session) {
          await TransactionModel.create([txPayload], { session });
        } else {
          await TransactionModel.create(txPayload);
        }
      }
    }
  };

  let session: ClientSession | null = null;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await runDelete(session ?? undefined);
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (
      isReplicaSetUnsupportedError(err) ||
      (err instanceof TypeError && String(err.message).includes("startSession"))
    ) {
      await runDelete();
    } else {
      throw err;
    }
  } finally {
    if (session) {
      await session.endSession().catch(() => undefined);
    }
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
    throw new ApiError(
      400,
      "Cannot contribute to an archived goal",
      "GOAL_ARCHIVED",
    );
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

  let updatedGoal: Record<string, unknown> | null = null;
  const runContribution = async (session?: ClientSession) => {
    const opts = session ? { session } : undefined;
    if (input.direction === "allocate") {
      const remainingPaise = Math.max(0, targetPaise - savedPaise);
      if (amountPaise > remainingPaise && !input.confirmOverTarget) {
        throw new ApiError(
          400,
          `You can add up to ₹${fromPaise(remainingPaise).toLocaleString("en-IN")}`,
          "GOAL_OVER_CONTRIBUTION",
        );
      }

      const summary = await computeAccountsSummary(userId, false);
      const computedAcc = summary.accounts.find(
        (a) => a._id === input.accountId,
      );
      const availablePaise =
        computedAcc?.availableBalancePaise ??
        computedAcc?.currentBalancePaise ??
        0;
      const totalAvailablePaise =
        summary.totalAvailableBalancePaise ?? summary.totalBalancePaise;
      if (amountPaise > availablePaise || amountPaise > totalAvailablePaise) {
        throw new ApiError(
          400,
          "Insufficient available balance in selected account",
          "INSUFFICIENT_BALANCE",
        );
      }

      const maxAllowedSavedPaise = targetPaise - amountPaise;
      const nextSavedCandidate = savedPaise + amountPaise;
      const nextStatusCandidate: IFinancialGoal["status"] =
        nextSavedCandidate >= targetPaise ? "completed" : "active";

      const filter: Record<string, unknown> = {
        _id: goal._id,
        userId: new Types.ObjectId(userId),
        deletedAt: null,
        status: { $ne: "archived" },
      };
      if (!input.confirmOverTarget) {
        filter.savedPaise = { $lte: maxAllowedSavedPaise };
      }

      updatedGoal = (await FinancialGoalModel.findOneAndUpdate(
        filter,
        {
          $inc: {
            savedPaise: amountPaise,
            savedAmount: fromPaise(amountPaise),
          },
          $set: {
            status: nextStatusCandidate,
            completedAt:
              nextStatusCandidate === "completed" ? new Date() : null,
          },
        },
        { new: true, ...(opts ?? {}) },
      )
        .lean()
        .exec()) as Record<string, unknown> | null;

      if (!updatedGoal) {
        throw new ApiError(
          400,
          `You can add up to ₹${fromPaise(remainingPaise).toLocaleString("en-IN")}`,
          "GOAL_OVER_CONTRIBUTION",
        );
      }
    } else {
      if (amountPaise > savedPaise) {
        throw new ApiError(
          400,
          "Release amount exceeds saved goal balance",
          "INSUFFICIENT_GOAL_BALANCE",
        );
      }
      const nextSavedCandidate = savedPaise - amountPaise;
      const nextStatusCandidate: IFinancialGoal["status"] =
        nextSavedCandidate >= targetPaise ? "completed" : "active";

      updatedGoal = (await FinancialGoalModel.findOneAndUpdate(
        {
          _id: goal._id,
          userId: new Types.ObjectId(userId),
          deletedAt: null,
          status: { $ne: "archived" },
          savedPaise: { $gte: amountPaise },
        },
        {
          $inc: {
            savedPaise: -amountPaise,
            savedAmount: -fromPaise(amountPaise),
          },
          $set: {
            status: nextStatusCandidate,
            completedAt:
              nextStatusCandidate === "completed" ? new Date() : null,
          },
        },
        { new: true, ...(opts ?? {}) },
      )
        .lean()
        .exec()) as Record<string, unknown> | null;

      if (!updatedGoal) {
        throw new ApiError(
          400,
          "Release amount exceeds saved goal balance",
          "INSUFFICIENT_GOAL_BALANCE",
        );
      }
    }

    // Normalize savedAmount from savedPaise to eliminate any float drift
    const finalSavedPaise = Number(updatedGoal.savedPaise ?? 0);
    const finalStatus: IFinancialGoal["status"] =
      finalSavedPaise >= targetPaise ? "completed" : "active";
    if (
      updatedGoal.savedAmount !== fromPaise(finalSavedPaise) ||
      updatedGoal.status !== finalStatus
    ) {
      updatedGoal =
        ((await FinancialGoalModel.findOneAndUpdate(
          { _id: goal._id },
          {
            $set: {
              savedAmount: fromPaise(finalSavedPaise),
              status: finalStatus,
              completedAt: finalStatus === "completed" ? new Date() : null,
            },
          },
          { new: true, ...(opts ?? {}) },
        )
          .lean()
          .exec()) as Record<string, unknown> | null) ?? updatedGoal;
    }

    const txPayload = {
      userId: new Types.ObjectId(userId),
      accountId: new Types.ObjectId(input.accountId),
      type:
        input.direction === "allocate"
          ? ("goal_transfer_in" as const)
          : ("goal_transfer_out" as const),
      status: "posted" as const,
      amountPaise,
      amount: fromPaise(amountPaise),
      currency: account.currency || goal.currency || "INR",
      name:
        input.direction === "allocate"
          ? `Moved to ${goal.name}`
          : `Withdrawn from ${goal.name}`,
      occurredAt: new Date(),
      note: input.note ?? null,
      relatedEntityType: "goal" as const,
      relatedEntityId: goal._id,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    };

    const ledgerTx = session
      ? (await TransactionModel.create([txPayload], { session }))[0]
      : await TransactionModel.create(txPayload);

    const allocPayload = {
      userId: new Types.ObjectId(userId),
      goalId: goal._id,
      accountId: new Types.ObjectId(input.accountId),
      transactionId: ledgerTx._id,
      direction: input.direction,
      status: "posted" as const,
      amount: fromPaise(amountPaise),
      amountPaise,
      note: input.note ?? null,
    };

    const allocation = session
      ? (await GoalAllocationModel.create([allocPayload], { session }))[0]
      : await GoalAllocationModel.create(allocPayload);

    if (input.direction === "allocate" && !session) {
      const postSummary = await computeAccountsSummary(userId, false);
      const postAcc = postSummary.accounts.find(
        (a) => a._id === input.accountId,
      );
      const postAvail =
        postAcc?.availableBalancePaise ?? postAcc?.currentBalancePaise ?? 0;
      if (postAvail < 0) {
        await Promise.all([
          GoalAllocationModel.deleteOne({ _id: allocation._id }).exec(),
          TransactionModel.deleteOne({ _id: ledgerTx._id }).exec(),
          FinancialGoalModel.updateOne(
            { _id: goal._id },
            {
              $inc: { savedPaise: -amountPaise },
              $set: {
                savedAmount: fromPaise(
                  Math.max(0, finalSavedPaise - amountPaise),
                ),
                status: "active",
                completedAt: null,
              },
            },
          ).exec(),
        ]);
        throw new ApiError(
          400,
          "Insufficient available balance in selected account",
          "INSUFFICIENT_BALANCE",
        );
      }
    }

    return allocation;
  };

  let session: ClientSession | null = null;
  let allocation: unknown = null;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      allocation = await runContribution(session ?? undefined);
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (
      isReplicaSetUnsupportedError(err) ||
      (err instanceof TypeError && String(err.message).includes("startSession"))
    ) {
      allocation = await runContribution();
    } else {
      throw err;
    }
  } finally {
    if (session) {
      await session.endSession().catch(() => undefined);
    }
  }

  await writeGoalAudit(userId, `GOAL_${input.direction.toUpperCase()}`, goalId);

  return {
    goal: toGoalView(updatedGoal!),
    contribution: allocation,
  };
}

export async function deleteGoalContribution(
  userId: string,
  goalId: string,
  contributionId: string,
) {
  const userObjId = new Types.ObjectId(userId);
  const goalObjId = new Types.ObjectId(goalId);
  const allocObjId = new Types.ObjectId(contributionId);
  const now = new Date();

  const [goal, alloc] = await Promise.all([
    FinancialGoalModel.findOne({
      _id: goalObjId,
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    GoalAllocationModel.findOne({
      _id: allocObjId,
      goalId: goalObjId,
      status: { $ne: "voided" },
    }).exec(),
  ]);

  if (!goal) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }
  if (!alloc) {
    throw ApiError.notFound("Contribution not found", "CONTRIBUTION_NOT_FOUND");
  }

  const amountPaise =
    typeof alloc.amountPaise === "number" && alloc.amountPaise > 0
      ? alloc.amountPaise
      : toPaise(alloc.amount);
  const targetPaise =
    typeof goal.targetPaise === "number" && goal.targetPaise > 0
      ? goal.targetPaise
      : toPaise(goal.targetAmount);
  const savedPaise =
    typeof goal.savedPaise === "number" && goal.savedPaise >= 0
      ? goal.savedPaise
      : toPaise(goal.savedAmount);

  let nextSavedPaise: number;
  if (alloc.direction === "allocate") {
    if (amountPaise > savedPaise) {
      throw new ApiError(
        400,
        "Cannot delete contribution: saved amount would become negative",
        "INVALID_CONTRIBUTION_DELETE",
      );
    }
    nextSavedPaise = savedPaise - amountPaise;
  } else {
    if (savedPaise + amountPaise > targetPaise) {
      throw new ApiError(
        400,
        "Cannot delete withdrawal: saved amount would exceed goal target",
        "GOAL_OVER_CONTRIBUTION",
      );
    }
    const summary = await computeAccountsSummary(userId, false);
    const acc = summary.accounts.find((a) => a._id === String(alloc.accountId));
    const availablePaise =
      acc?.availableBalancePaise ?? acc?.currentBalancePaise ?? 0;
    if (amountPaise > availablePaise) {
      throw new ApiError(
        400,
        "Cannot delete withdrawal: insufficient available balance in account",
        "INSUFFICIENT_BALANCE",
      );
    }
    nextSavedPaise = savedPaise + amountPaise;
  }

  const nextStatus: IFinancialGoal["status"] =
    nextSavedPaise >= targetPaise ? "completed" : "active";

  const updatedGoal = await FinancialGoalModel.findOneAndUpdate(
    { _id: goalObjId, userId: userObjId, deletedAt: null },
    {
      $set: {
        savedPaise: nextSavedPaise,
        savedAmount: fromPaise(nextSavedPaise),
        status: nextStatus,
        completedAt: nextStatus === "completed" ? now : null,
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  await GoalAllocationModel.updateOne(
    { _id: allocObjId },
    { $set: { status: "voided", voidedAt: now } },
  ).exec();

  if (alloc.transactionId) {
    await TransactionModel.updateOne(
      { _id: alloc.transactionId, userId: userObjId, deletedAt: null },
      { $set: { status: "voided", deletedAt: now } },
    ).exec();
  }

  await writeGoalAudit(userId, "GOAL_CONTRIBUTION_DELETED", goalId);

  return {
    goal: toGoalView(updatedGoal as unknown as Record<string, unknown>),
    deletedContributionId: contributionId,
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
    status: { $ne: "voided" },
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
    status: { $ne: "voided" },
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
  const userObjId = new Types.ObjectId(userId);
  const goalObjId = new Types.ObjectId(goalId);
  const now = new Date();

  const existing = await FinancialGoalModel.findOne({
    _id: goalObjId,
    userId: userObjId,
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!existing) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  const existingSavedPaise =
    typeof existing.savedPaise === "number" && existing.savedPaise > 0
      ? existing.savedPaise
      : toPaise(Number(existing.savedAmount ?? 0));

  if (
    input.status === "archived" &&
    existingSavedPaise > 0 &&
    !input.archiveAction
  ) {
    throw new ApiError(
      400,
      "Choose whether to release or keep reserved goal funds when archiving",
      "ARCHIVE_ACTION_REQUIRED",
    );
  }

  let updated: Record<string, unknown> | null = null;
  const runStatusUpdate = async (session?: ClientSession) => {
    const opts = session ? { session } : undefined;
    const updates: Record<string, unknown> = { status: input.status };

    if (input.status === "completed") {
      updates.completedAt = now;
      updates.archivedAt = null;
      updates.keepReserved = false;
    } else if (input.status === "archived") {
      updates.archivedAt = now;
      if (input.archiveAction === "release" && existingSavedPaise > 0) {
        updates.keepReserved = false;
        updates.savedPaise = 0;
        updates.savedAmount = 0;

        const activeAllocs = await GoalAllocationModel.find(
          { goalId: goalObjId, status: { $ne: "voided" } },
          null,
          opts,
        )
          .select("_id accountId")
          .sort({ createdAt: -1 })
          .lean()
          .exec();

        if (activeAllocs.length > 0) {
          await GoalAllocationModel.updateMany(
            { goalId: goalObjId, status: { $ne: "voided" } },
            { $set: { status: "voided", voidedAt: now } },
            opts,
          ).exec();
        }

        const releaseAccountId = activeAllocs[0]?.accountId ?? null;
        if (releaseAccountId) {
          const txPayload = {
            userId: userObjId,
            accountId: releaseAccountId,
            type: "goal_transfer_out" as const,
            status: "posted" as const,
            amountPaise: existingSavedPaise,
            amount: fromPaise(existingSavedPaise),
            currency: existing.currency || "INR",
            name: `Withdrawn from ${existing.name}`,
            occurredAt: now,
            note: "Released on goal archive",
            relatedEntityType: "goal" as const,
            relatedEntityId: goalObjId,
          };
          if (session) {
            await TransactionModel.create([txPayload], { session });
          } else {
            await TransactionModel.create(txPayload);
          }
        }
      } else {
        updates.keepReserved =
          existingSavedPaise > 0 && input.archiveAction === "keep_reserved";
      }
    } else {
      updates.completedAt = null;
      updates.archivedAt = null;
      updates.keepReserved = false;
    }

    updated = (await FinancialGoalModel.findOneAndUpdate(
      { _id: goalObjId, userId: userObjId, deletedAt: null },
      { $set: updates },
      { new: true, ...(opts ?? {}) },
    )
      .lean()
      .exec()) as Record<string, unknown> | null;
  };

  let session: ClientSession | null = null;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await runStatusUpdate(session ?? undefined);
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (
      isReplicaSetUnsupportedError(err) ||
      (err instanceof TypeError && String(err.message).includes("startSession"))
    ) {
      await runStatusUpdate();
    } else {
      throw err;
    }
  } finally {
    if (session) {
      await session.endSession().catch(() => undefined);
    }
  }

  if (!updated) {
    throw ApiError.notFound("Financial goal not found", "GOAL_NOT_FOUND");
  }

  await writeGoalAudit(
    userId,
    `GOAL_STATUS_${input.status.toUpperCase()}`,
    goalId,
  );
  return { goal: toGoalView(updated) };
}
