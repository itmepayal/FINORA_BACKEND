import { Types } from "mongoose";
import {
  AppNotificationModel,
  AuditLogModel,
  BudgetModel,
  IBudget,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { buildPaginationMeta } from "../utils/pagination";
import { fromPaise, toPaise } from "./accountBalance.service";
import {
  BudgetSummaryQuery,
  BudgetTransactionsQuery,
  CreateBudgetInput,
  ListBudgetsQuery,
  UpdateBudgetInput,
} from "../validators/budget.validator";

export type BudgetAlertStatus = "ok" | "warning" | "exceeded";

interface BudgetWindow {
  start: Date;
  end: Date;
  windowKey: string;
}

interface CategoryRef {
  _id: string;
  name: string;
  icon: string;
  kind: string;
}

export interface BudgetProgressView {
  _id: string;
  userId: string;
  categoryId: string | null;
  category: CategoryRef | null;
  name: string | null;
  limitAmount: number;
  limitPaise: number;
  spentAmount: number;
  spentPaise: number;
  remainingAmount: number;
  remainingPaise: number;
  overspentAmount: number;
  utilizationPercent: number;
  currency: string;
  period: IBudget["period"];
  alertThresholdPercent: number;
  alertThresholds: number[];
  crossedThresholds: number[];
  alertStatus: BudgetAlertStatus;
  isActive: boolean;
  windowStart: string;
  windowEnd: string;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
}

function resolveBudgetWindow(
  budget: Pick<IBudget, "period" | "startDate" | "endDate">,
  monthOverride?: string,
): BudgetWindow {
  if (budget.period === "custom" && budget.startDate && budget.endDate) {
    const start = new Date(budget.startDate);
    const end = new Date(budget.endDate);
    return {
      start,
      end,
      windowKey: `custom:${start.toISOString().slice(0, 10)}:${end.toISOString().slice(0, 10)}`,
    };
  }

  const now = new Date();

  if (budget.period === "weekly") {
    const utcDay = now.getUTCDay();
    const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
    const start = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + diffToMonday,
        0,
        0,
        0,
        0,
      ),
    );
    const end = new Date(
      Date.UTC(
        start.getUTCFullYear(),
        start.getUTCMonth(),
        start.getUTCDate() + 6,
        23,
        59,
        59,
        999,
      ),
    );
    return { start, end, windowKey: `weekly:${start.toISOString().slice(0, 10)}` };
  }

  if (budget.period === "quarterly") {
    const year = now.getUTCFullYear();
    const quarter = Math.floor(now.getUTCMonth() / 3);
    const startMonth = quarter * 3;
    const start = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, startMonth + 3, 0, 23, 59, 59, 999));
    return { start, end, windowKey: `${year}-Q${quarter + 1}` };
  }

  if (budget.period === "yearly") {
    const year = now.getUTCFullYear();
    const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, 12, 0, 23, 59, 59, 999));
    return { start, end, windowKey: `${year}` };
  }

  let year: number;
  let monthIndex: number;
  if (monthOverride) {
    const [y, m] = monthOverride.split("-").map(Number);
    year = y;
    monthIndex = m - 1;
  } else {
    year = now.getUTCFullYear();
    monthIndex = now.getUTCMonth();
  }

  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
  return {
    start,
    end,
    windowKey: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
  };
}

function computeAlertStatus(
  utilizationPercent: number,
  threshold: number,
): BudgetAlertStatus {
  if (utilizationPercent >= 100) return "exceeded";
  if (utilizationPercent >= threshold) return "warning";
  return "ok";
}

async function ensureCategoryAccessible(
  userId: string,
  categoryId: string,
): Promise<void> {
  const userObjId = new Types.ObjectId(userId);
  const category = await TransactionCategoryModel.findOne({
    _id: new Types.ObjectId(categoryId),
    deletedAt: null,
    $or: [{ isSystem: true }, { userId: userObjId }],
  })
    .select("_id")
    .lean()
    .exec();

  if (!category) {
    throw ApiError.notFound("Category not found", "CATEGORY_NOT_FOUND");
  }
}

async function writeAuditLog(
  userId: string,
  action: string,
  budgetId: string,
) {
  await AuditLogModel.create({
    userId: new Types.ObjectId(userId),
    action,
    resourceType: "budget",
    resourceId: budgetId,
  }).catch(() => undefined);
}

async function syncThresholdNotifications(
  userId: string,
  rawBudgets: Array<Record<string, unknown>>,
  enriched: BudgetProgressView[],
  windowKeys: string[],
) {
  for (let i = 0; i < enriched.length; i++) {
    const view = enriched[i];
    const raw = rawBudgets[i];
    if (!view.isActive) continue;

    const windowKey = windowKeys[i];
    const prevKey = (raw.notifiedWindowKey as string | null | undefined) ?? null;
    const prevNotified =
      prevKey === windowKey && Array.isArray(raw.notifiedThresholds)
        ? (raw.notifiedThresholds as number[])
        : [];

    // Keep only thresholds still crossed (so reversals/deletes reset cleared thresholds)
    const stillCrossed = prevNotified.filter((t) =>
      view.crossedThresholds.includes(t),
    );
    const newlyCrossed = view.crossedThresholds.filter(
      (t) => !stillCrossed.includes(t),
    );

    if (newlyCrossed.length > 0) {
      const label = view.name || view.category?.name || "Overall budget";
      const highestNew = Math.max(...newlyCrossed);
      await AppNotificationModel.create({
        userId: new Types.ObjectId(userId),
        title:
          highestNew >= 100
            ? `Budget exceeded: ${label}`
            : `Budget alert (${highestNew}%): ${label}`,
        body: `You have spent ₹${view.spentAmount.toLocaleString("en-IN")} of ₹${view.limitAmount.toLocaleString("en-IN")} (${view.utilizationPercent}%).`,
        route: "/screens/budget",
      }).catch(() => undefined);
    }

    if (
      newlyCrossed.length > 0 ||
      stillCrossed.length !== prevNotified.length ||
      prevKey !== windowKey
    ) {
      await BudgetModel.updateOne(
        { _id: new Types.ObjectId(view._id), userId: new Types.ObjectId(userId) },
        {
          $set: {
            notifiedWindowKey: windowKey,
            notifiedThresholds: view.crossedThresholds,
          },
        },
      )
        .exec()
        .catch(() => undefined);
    }
  }
}

async function enrichBudgetsWithProgress(
  userId: string,
  budgets: Array<Record<string, unknown>>,
  monthOverride?: string,
  syncAlerts = false,
): Promise<BudgetProgressView[]> {
  if (budgets.length === 0) return [];

  const userObjId = new Types.ObjectId(userId);
  const categoryIds = budgets
    .map((b) => b.categoryId)
    .filter((id): id is Types.ObjectId => Boolean(id));

  const categories =
    categoryIds.length > 0
      ? await TransactionCategoryModel.find({
          _id: { $in: categoryIds },
          deletedAt: null,
        })
          .select("_id name icon kind")
          .lean()
          .exec()
      : [];

  const categoryMap = new Map<string, CategoryRef>();
  for (const cat of categories) {
    categoryMap.set(String(cat._id), {
      _id: String(cat._id),
      name: cat.name,
      icon: cat.icon,
      kind: cat.kind,
    });
  }

  const windows = budgets.map((b) =>
    resolveBudgetWindow(
      {
        period: (b.period as IBudget["period"]) ?? "monthly",
        startDate: (b.startDate as Date | null | undefined) ?? null,
        endDate: (b.endDate as Date | null | undefined) ?? null,
      },
      monthOverride,
    ),
  );

  const minStart = new Date(Math.min(...windows.map((w) => w.start.getTime())));
  const maxEnd = new Date(Math.max(...windows.map((w) => w.end.getTime())));

  // Strictly aggregate expense transactions only (exclude income, transfers, soft-deleted)
  const expenses = await TransactionModel.find({
    userId: userObjId,
    type: "expense",
    deletedAt: null,
    occurredAt: { $gte: minStart, $lte: maxEnd },
  })
    .select("categoryId amountPaise amount occurredAt")
    .lean()
    .exec();

  const enriched: BudgetProgressView[] = budgets.map((b, idx) => {
    const win = windows[idx];
    const catId = b.categoryId ? String(b.categoryId) : null;
    const limitPaise =
      typeof b.limitPaise === "number" && b.limitPaise > 0
        ? b.limitPaise
        : toPaise(Number(b.limitAmount ?? 0));

    let spentPaise = 0;
    for (const tx of expenses) {
      const txTime = new Date(tx.occurredAt).getTime();
      if (txTime < win.start.getTime() || txTime > win.end.getTime()) continue;
      if (catId && String(tx.categoryId) !== catId) continue;
      const txPaise =
        typeof tx.amountPaise === "number" && tx.amountPaise > 0
          ? tx.amountPaise
          : toPaise(Number(tx.amount ?? 0));
      spentPaise += txPaise;
    }

    const remainingPaise = limitPaise - spentPaise;
    const overspentPaise = remainingPaise < 0 ? Math.abs(remainingPaise) : 0;
    const utilizationPercent =
      limitPaise > 0 ? Math.round((spentPaise * 10000) / limitPaise) / 100 : 0;
    const alertThresholdPercent = Number(b.alertThresholdPercent ?? 80);
    const alertThresholds =
      Array.isArray(b.alertThresholds) && b.alertThresholds.length > 0
        ? [...new Set((b.alertThresholds as number[]).map(Number))].sort(
            (a, b2) => a - b2,
          )
        : [50, 75, 90, 100];
    const crossedThresholds = alertThresholds.filter(
      (t) => utilizationPercent >= t,
    );
    const alertStatus = computeAlertStatus(
      utilizationPercent,
      alertThresholdPercent,
    );

    return {
      _id: String(b._id),
      userId: String(b.userId),
      categoryId: catId,
      category: catId ? categoryMap.get(catId) ?? null : null,
      name: (b.name as string | null | undefined) ?? null,
      limitAmount: fromPaise(limitPaise),
      limitPaise,
      spentAmount: fromPaise(spentPaise),
      spentPaise,
      remainingAmount: fromPaise(remainingPaise),
      remainingPaise,
      overspentAmount: fromPaise(overspentPaise),
      utilizationPercent,
      currency: String(b.currency ?? "INR"),
      period: (b.period as IBudget["period"]) ?? "monthly",
      alertThresholdPercent,
      alertThresholds,
      crossedThresholds,
      alertStatus,
      isActive: b.isActive !== false,
      windowStart: win.start.toISOString(),
      windowEnd: win.end.toISOString(),
      startDate: b.startDate ? new Date(b.startDate as Date).toISOString() : null,
      endDate: b.endDate ? new Date(b.endDate as Date).toISOString() : null,
      createdAt: new Date((b.createdAt as Date) ?? Date.now()).toISOString(),
      updatedAt: new Date((b.updatedAt as Date) ?? Date.now()).toISOString(),
    };
  });

  if (syncAlerts && !monthOverride) {
    await syncThresholdNotifications(
      userId,
      budgets,
      enriched,
      windows.map((w) => w.windowKey),
    );
  }

  return enriched;
}

export async function createBudget(userId: string, input: CreateBudgetInput) {
  if (input.categoryId) {
    await ensureCategoryAccessible(userId, input.categoryId);
  }

  const limitPaise = toPaise(input.limitAmount);
  const limitAmount = fromPaise(limitPaise);
  const sortedThresholds = [...new Set(input.alertThresholds)].sort((a, b) => a - b);

  try {
    const created = await BudgetModel.create({
      userId: new Types.ObjectId(userId),
      categoryId: input.categoryId ? new Types.ObjectId(input.categoryId) : null,
      name: input.name ?? null,
      limitAmount,
      limitPaise,
      currency: input.currency,
      period: input.period,
      alertThresholdPercent: input.alertThresholdPercent,
      alertThresholds: sortedThresholds,
      isActive: input.isActive,
      startDate: input.startDate ? new Date(input.startDate) : null,
      endDate: input.endDate ? new Date(input.endDate) : null,
    });

    await writeAuditLog(userId, "BUDGET_CREATED", String(created._id));

    const [budget] = await enrichBudgetsWithProgress(userId, [
      created.toObject() as unknown as Record<string, unknown>,
    ]);
    return { budget };
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      throw new ApiError(
        409,
        "A budget already exists for this category and period",
        "DUPLICATE_BUDGET",
      );
    }
    throw err;
  }
}

export async function listBudgets(userId: string, query: ListBudgetsQuery) {
  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  };
  if (query.period) filter.period = query.period;
  if (query.categoryId) filter.categoryId = new Types.ObjectId(query.categoryId);
  if (typeof query.isActive === "boolean") filter.isActive = query.isActive;

  const rawBudgets = await BudgetModel.find(filter)
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  let enriched = await enrichBudgetsWithProgress(
    userId,
    rawBudgets as unknown as Array<Record<string, unknown>>,
  );

  if (query.status) {
    enriched = enriched.filter((b) => b.alertStatus === query.status);
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    enriched = enriched.filter(
      (b) =>
        (b.name && b.name.toLowerCase().includes(q)) ||
        (b.category?.name && b.category.name.toLowerCase().includes(q)),
    );
  }

  const dir = query.sortOrder === "asc" ? 1 : -1;
  enriched.sort((a, b) => {
    if (query.sortBy === "limitAmount") {
      return (a.limitPaise - b.limitPaise) * dir;
    }
    if (query.sortBy === "utilization") {
      return (a.utilizationPercent - b.utilizationPercent) * dir;
    }
    return (
      (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir
    );
  });

  const total = enriched.length;
  const skip = (query.page - 1) * query.limit;
  const items = enriched.slice(skip, skip + query.limit);

  return {
    items,
    pagination: buildPaginationMeta(total, query.page, query.limit),
  };
}

export async function getBudgetById(userId: string, budgetId: string) {
  const raw = await BudgetModel.findOne({
    _id: new Types.ObjectId(budgetId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
  }

  const [budget] = await enrichBudgetsWithProgress(userId, [
    raw as unknown as Record<string, unknown>,
  ]);

  const txFilter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    type: "expense",
    deletedAt: null,
    occurredAt: {
      $gte: new Date(budget.windowStart),
      $lte: new Date(budget.windowEnd),
    },
  };
  if (budget.categoryId) {
    txFilter.categoryId = new Types.ObjectId(budget.categoryId);
  }

  const recentTransactions = await TransactionModel.find(txFilter)
    .sort({ occurredAt: -1 })
    .limit(10)
    .select("_id name amount amountPaise occurredAt categoryId accountId")
    .lean()
    .exec();

  return { budget, recentTransactions };
}

export async function getBudgetProgress(userId: string, budgetId: string) {
  const raw = await BudgetModel.findOne({
    _id: new Types.ObjectId(budgetId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
  }

  const [budget] = await enrichBudgetsWithProgress(
    userId,
    [raw as unknown as Record<string, unknown>],
    undefined,
    true,
  );

  const startMs = new Date(budget.windowStart).getTime();
  const endMs = new Date(budget.windowEnd).getTime();
  const nowMs = Date.now();
  const msPerDay = 86400000;
  const totalDays = Math.max(1, Math.ceil((endMs - startMs) / msPerDay));
  const elapsedDays = Math.max(
    1,
    Math.min(totalDays, Math.ceil((Math.max(nowMs, startMs) - startMs) / msPerDay)),
  );
  const dailyAveragePaise = Math.round(budget.spentPaise / elapsedDays);
  const nextThreshold =
    budget.alertThresholds.find((t) => t > budget.utilizationPercent) ?? null;

  return {
    budgetId: budget._id,
    budgetAmount: budget.limitAmount,
    limitPaise: budget.limitPaise,
    totalSpending: budget.spentAmount,
    spentPaise: budget.spentPaise,
    remainingBalance: budget.remainingAmount,
    remainingPaise: budget.remainingPaise,
    overspentAmount: budget.overspentAmount,
    spendingPercentage: budget.utilizationPercent,
    dailyAverageSpending: fromPaise(dailyAveragePaise),
    dailyAveragePaise,
    categorySpending: budget.category
      ? {
          categoryId: budget.category._id,
          categoryName: budget.category.name,
          spentAmount: budget.spentAmount,
          spentPaise: budget.spentPaise,
        }
      : null,
    budgetStatus: {
      isActive: budget.isActive,
      period: budget.period,
      windowStart: budget.windowStart,
      windowEnd: budget.windowEnd,
      elapsedDays,
      totalDays,
    },
    alertThresholdStatus: {
      alertStatus: budget.alertStatus,
      alertThresholdPercent: budget.alertThresholdPercent,
      alertThresholds: budget.alertThresholds,
      crossedThresholds: budget.crossedThresholds,
      nextThreshold,
    },
  };
}

export async function getBudgetTransactions(
  userId: string,
  budgetId: string,
  query: BudgetTransactionsQuery,
) {
  const raw = await BudgetModel.findOne({
    _id: new Types.ObjectId(budgetId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
  }

  const win = resolveBudgetWindow({
    period: raw.period,
    startDate: raw.startDate,
    endDate: raw.endDate,
  });

  const effectiveStart = query.startDate
    ? new Date(Math.max(win.start.getTime(), new Date(query.startDate).getTime()))
    : win.start;
  const effectiveEnd = query.endDate
    ? new Date(Math.min(win.end.getTime(), new Date(query.endDate).getTime()))
    : win.end;

  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    type: "expense",
    deletedAt: null,
    occurredAt: { $gte: effectiveStart, $lte: effectiveEnd },
  };
  if (raw.categoryId) {
    filter.categoryId = raw.categoryId;
  }

  const sortDir = query.sortOrder === "asc" ? 1 : -1;
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    TransactionModel.find(filter)
      .sort({ occurredAt: sortDir, _id: sortDir })
      .skip(skip)
      .limit(query.limit)
      .select("_id name amount amountPaise currency type occurredAt categoryId accountId note")
      .lean()
      .exec(),
    TransactionModel.countDocuments(filter).exec(),
  ]);

  return {
    budgetId,
    windowStart: effectiveStart.toISOString(),
    windowEnd: effectiveEnd.toISOString(),
    items,
    pagination: buildPaginationMeta(total, query.page, query.limit),
  };
}

export async function updateBudget(
  userId: string,
  budgetId: string,
  input: UpdateBudgetInput,
) {
  const existing = await BudgetModel.findOne({
    _id: new Types.ObjectId(budgetId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
  }

  if (input.categoryId) {
    await ensureCategoryAccessible(userId, input.categoryId);
  }

  const updates: Record<string, unknown> = {};
  if (input.categoryId !== undefined) {
    updates.categoryId = input.categoryId
      ? new Types.ObjectId(input.categoryId)
      : null;
  }
  if (input.name !== undefined) updates.name = input.name;
  if (input.limitAmount !== undefined) {
    const limitPaise = toPaise(input.limitAmount);
    updates.limitPaise = limitPaise;
    updates.limitAmount = fromPaise(limitPaise);
  }
  if (input.currency !== undefined) updates.currency = input.currency;
  if (input.period !== undefined) updates.period = input.period;
  if (input.alertThresholdPercent !== undefined) {
    updates.alertThresholdPercent = input.alertThresholdPercent;
  }
  if (input.alertThresholds !== undefined) {
    updates.alertThresholds = [...new Set(input.alertThresholds)].sort(
      (a, b) => a - b,
    );
  }
  if (input.isActive !== undefined) updates.isActive = input.isActive;
  if (input.startDate !== undefined) {
    updates.startDate = input.startDate ? new Date(input.startDate) : null;
  }
  if (input.endDate !== undefined) {
    updates.endDate = input.endDate ? new Date(input.endDate) : null;
  }

  const effectivePeriod = input.period ?? existing.period;
  const effectiveStart =
    updates.startDate !== undefined ? updates.startDate : existing.startDate;
  const effectiveEnd =
    updates.endDate !== undefined ? updates.endDate : existing.endDate;
  if (effectivePeriod === "custom" && (!effectiveStart || !effectiveEnd)) {
    throw new ApiError(
      400,
      "startDate and endDate are required for custom period budgets",
      "VALIDATION_ERROR",
    );
  }

  try {
    const updated = await BudgetModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(budgetId),
        userId: new Types.ObjectId(userId),
        deletedAt: null,
      },
      { $set: updates },
      { new: true, runValidators: true },
    )
      .lean()
      .exec();

    if (!updated) {
      throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
    }

    await writeAuditLog(userId, "BUDGET_UPDATED", budgetId);

    const [budget] = await enrichBudgetsWithProgress(userId, [
      updated as unknown as Record<string, unknown>,
    ]);
    return { budget };
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      throw new ApiError(
        409,
        "A budget already exists for this category and period",
        "DUPLICATE_BUDGET",
      );
    }
    throw err;
  }
}

export async function deleteBudget(userId: string, budgetId: string) {
  const deleted = await BudgetModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(budgetId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date(), isActive: false } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Budget not found", "BUDGET_NOT_FOUND");
  }

  await writeAuditLog(userId, "BUDGET_DELETED", budgetId);
  return { deletedId: budgetId };
}

export async function getBudgetSummary(
  userId: string,
  query: BudgetSummaryQuery,
) {
  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  };
  if (query.period) filter.period = query.period;

  const rawBudgets = await BudgetModel.find(filter)
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  const budgets = await enrichBudgetsWithProgress(
    userId,
    rawBudgets as unknown as Array<Record<string, unknown>>,
    query.month,
    true,
  );

  const activeBudgetsList = budgets.filter((b) => b.isActive);
  const overallBudget = activeBudgetsList.find((b) => b.categoryId === null);
  const categoryBudgets = activeBudgetsList.filter((b) => b.categoryId !== null);

  const totalBudgetPaise = overallBudget
    ? overallBudget.limitPaise
    : categoryBudgets.reduce((sum, b) => sum + b.limitPaise, 0);
  const totalSpentPaise = overallBudget
    ? overallBudget.spentPaise
    : categoryBudgets.reduce((sum, b) => sum + b.spentPaise, 0);
  const totalRemainingPaise = totalBudgetPaise - totalSpentPaise;
  const overallUtilizationPercent =
    totalBudgetPaise > 0
      ? Math.round((totalSpentPaise * 10000) / totalBudgetPaise) / 100
      : 0;

  const alerts = activeBudgetsList.filter(
    (b) => b.alertStatus !== "ok" || b.crossedThresholds.length > 0,
  );

  const activeBudgets = activeBudgetsList.length;
  const exceededBudgets = activeBudgetsList.filter(
    (b) => b.alertStatus === "exceeded",
  ).length;
  const approachingBudgets = activeBudgetsList.filter(
    (b) => b.alertStatus === "warning",
  ).length;

  return {
    totalBudgets: budgets.length,
    activeBudgets,
    exceededBudgets,
    approachingBudgets,
    totalBudgetAmount: fromPaise(totalBudgetPaise),
    totalBudgetPaise,
    totalSpentAmount: fromPaise(totalSpentPaise),
    totalSpentPaise,
    totalRemainingAmount: fromPaise(totalRemainingPaise),
    totalRemainingPaise,
    overallUtilizationPercent,
    statusCounts: {
      ok: activeBudgetsList.filter((b) => b.alertStatus === "ok").length,
      warning: approachingBudgets,
      exceeded: exceededBudgets,
    },
    categoryUtilization: categoryBudgets,
    alerts,
    budgets,
  };
}

export async function getBudgetAlerts(userId: string) {
  const summary = await getBudgetSummary(userId, {});
  return {
    alerts: summary.alerts,
    counts: summary.statusCounts,
  };
}
