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
  scopeType: "categories" | "all";
  needsScopeSelection: boolean;
  categoryId: string | null;
  categoryIds: string[];
  category: CategoryRef | null;
  categories: CategoryRef[];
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

const DEFAULT_TZ_OFFSET_MINUTES = 330;

function toLocalParts(date: Date, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60 * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(),
  };
}

function localBoundaryToUtc(
  year: number,
  monthIndex: number,
  day: number,
  endOfDay = false,
  tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES,
): Date {
  const utcMs = endOfDay
    ? Date.UTC(year, monthIndex, day, 23, 59, 59, 999)
    : Date.UTC(year, monthIndex, day, 0, 0, 0, 0);
  return new Date(utcMs - tzOffsetMinutes * 60 * 1000);
}

export function resolveEffectiveScope(raw: {
  scopeType?: string | null;
  categoryId?: unknown;
  categoryIds?: unknown[];
}): {
  scopeType: "categories" | "all";
  categoryIds: string[];
  needsScopeSelection: boolean;
} {
  const rawIds = Array.isArray(raw.categoryIds)
    ? raw.categoryIds.map((id) => String(id)).filter(Boolean)
    : [];
  const legacyId = raw.categoryId ? String(raw.categoryId) : null;
  const mergedIds = Array.from(
    new Set([...rawIds, ...(legacyId ? [legacyId] : [])]),
  );

  if (raw.scopeType === "all") {
    return { scopeType: "all", categoryIds: [], needsScopeSelection: false };
  }
  if (raw.scopeType === "categories") {
    return {
      scopeType: "categories",
      categoryIds: mergedIds,
      needsScopeSelection: mergedIds.length === 0,
    };
  }
  if (mergedIds.length > 0) {
    return {
      scopeType: "categories",
      categoryIds: mergedIds,
      needsScopeSelection: false,
    };
  }
  return {
    scopeType: "all",
    categoryIds: [],
    needsScopeSelection: true,
  };
}

export function resolveBudgetWindow(
  budget: Pick<IBudget, "period" | "startDate" | "endDate">,
  monthOverride?: string,
  referenceNow: Date = new Date(),
  tzOffsetMinutes: number = DEFAULT_TZ_OFFSET_MINUTES,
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

  const parts = toLocalParts(referenceNow, tzOffsetMinutes);

  if (budget.period === "weekly") {
    const diffToMonday = parts.dayOfWeek === 0 ? -6 : 1 - parts.dayOfWeek;
    const start = localBoundaryToUtc(
      parts.year,
      parts.month,
      parts.day + diffToMonday,
      false,
      tzOffsetMinutes,
    );
    const end = localBoundaryToUtc(
      parts.year,
      parts.month,
      parts.day + diffToMonday + 6,
      true,
      tzOffsetMinutes,
    );
    const startParts = toLocalParts(start, tzOffsetMinutes);
    const weekKey = `${startParts.year}-${String(startParts.month + 1).padStart(2, "0")}-${String(startParts.day).padStart(2, "0")}`;
    return { start, end, windowKey: `weekly:${weekKey}` };
  }

  if (budget.period === "quarterly") {
    const quarter = Math.floor(parts.month / 3);
    const startMonth = quarter * 3;
    const start = localBoundaryToUtc(
      parts.year,
      startMonth,
      1,
      false,
      tzOffsetMinutes,
    );
    const end = localBoundaryToUtc(
      parts.year,
      startMonth + 3,
      0,
      true,
      tzOffsetMinutes,
    );
    return { start, end, windowKey: `${parts.year}-Q${quarter + 1}` };
  }

  if (budget.period === "yearly") {
    const start = localBoundaryToUtc(parts.year, 0, 1, false, tzOffsetMinutes);
    const end = localBoundaryToUtc(parts.year, 12, 0, true, tzOffsetMinutes);
    return { start, end, windowKey: `${parts.year}` };
  }

  let year: number;
  let monthIndex: number;
  if (monthOverride) {
    const [y, m] = monthOverride.split("-").map(Number);
    year = y;
    monthIndex = m - 1;
  } else {
    year = parts.year;
    monthIndex = parts.month;
  }

  const start = localBoundaryToUtc(year, monthIndex, 1, false, tzOffsetMinutes);
  const end = localBoundaryToUtc(
    year,
    monthIndex + 1,
    0,
    true,
    tzOffsetMinutes,
  );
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

async function writeAuditLog(userId: string, action: string, budgetId: string) {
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
    const prevKey =
      (raw.notifiedWindowKey as string | null | undefined) ?? null;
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
        {
          _id: new Types.ObjectId(view._id),
          userId: new Types.ObjectId(userId),
        },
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
  tzOffsetMinutes: number = DEFAULT_TZ_OFFSET_MINUTES,
): Promise<{
  enriched: BudgetProgressView[];
  eligibleTransactions: Array<{
    _id: Types.ObjectId;
    type: string;
    categoryId?: Types.ObjectId | null;
    amountPaise?: number;
    amount?: number;
    occurredAt: Date;
  }>;
  windows: BudgetWindow[];
}> {
  if (budgets.length === 0) {
    return { enriched: [], eligibleTransactions: [], windows: [] };
  }

  const userObjId = new Types.ObjectId(userId);
  const scopes = budgets.map((b) =>
    resolveEffectiveScope({
      scopeType: (b.scopeType as string | null | undefined) ?? null,
      categoryId: b.categoryId,
      categoryIds: Array.isArray(b.categoryIds) ? b.categoryIds : undefined,
    }),
  );

  const allCategoryObjectIds = Array.from(
    new Set(scopes.flatMap((s) => s.categoryIds)),
  ).map((id) => new Types.ObjectId(id));

  const categories =
    allCategoryObjectIds.length > 0
      ? await TransactionCategoryModel.find({
          _id: { $in: allCategoryObjectIds },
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
      new Date(),
      tzOffsetMinutes,
    ),
  );

  const minStart = new Date(Math.min(...windows.map((w) => w.start.getTime())));
  const maxEnd = new Date(Math.max(...windows.map((w) => w.end.getTime())));

  const expenses = await TransactionModel.find({
    userId: userObjId,
    type: { $in: ["expense", "refund"] },
    status: { $nin: ["pending", "voided"] },
    deletedAt: null,
    occurredAt: { $gte: minStart, $lte: maxEnd },
  })
    .select("_id type categoryId amountPaise amount occurredAt")
    .lean()
    .exec();

  const enriched: BudgetProgressView[] = budgets.map((b, idx) => {
    const win = windows[idx];
    const scope = scopes[idx];
    const scopeCategorySet = new Set(scope.categoryIds);
    const primaryCatId = scope.categoryIds[0] ?? null;
    const limitPaise =
      typeof b.limitPaise === "number" && b.limitPaise > 0
        ? b.limitPaise
        : toPaise(Number(b.limitAmount ?? 0));

    let spentPaise = 0;
    for (const tx of expenses) {
      const txTime = new Date(tx.occurredAt).getTime();
      if (txTime < win.start.getTime() || txTime > win.end.getTime()) continue;
      if (
        scope.scopeType === "categories" &&
        !scopeCategorySet.has(String(tx.categoryId ?? ""))
      ) {
        continue;
      }
      const txPaise =
        typeof tx.amountPaise === "number" && tx.amountPaise > 0
          ? tx.amountPaise
          : toPaise(Number(tx.amount ?? 0));
      if (tx.type === "refund") {
        spentPaise -= txPaise;
      } else {
        spentPaise += txPaise;
      }
    }
    spentPaise = Math.max(0, spentPaise);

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
    const resolvedCategories = scope.categoryIds
      .map((id) => categoryMap.get(id))
      .filter((c): c is CategoryRef => Boolean(c));

    return {
      _id: String(b._id),
      userId: String(b.userId),
      scopeType: scope.scopeType,
      needsScopeSelection: scope.needsScopeSelection,
      categoryId: primaryCatId,
      categoryIds: scope.categoryIds,
      category: primaryCatId ? (categoryMap.get(primaryCatId) ?? null) : null,
      categories: resolvedCategories,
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
      startDate: b.startDate
        ? new Date(b.startDate as Date).toISOString()
        : null,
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

  return {
    enriched,
    eligibleTransactions: expenses as Array<{
      _id: Types.ObjectId;
      type: string;
      categoryId?: Types.ObjectId | null;
      amountPaise?: number;
      amount?: number;
      occurredAt: Date;
    }>,
    windows,
  };
}

export async function createBudget(userId: string, input: CreateBudgetInput) {
  const scopeType =
    input.scopeType ?? (input.categoryId ? "categories" : "all");
  const rawCategoryIds =
    scopeType === "all"
      ? []
      : Array.from(
          new Set([
            ...(input.categoryIds ?? []),
            ...(input.categoryId ? [input.categoryId] : []),
          ]),
        );

  await Promise.all(
    rawCategoryIds.map((catId) => ensureCategoryAccessible(userId, catId)),
  );

  const limitPaise = toPaise(input.limitAmount);
  const limitAmount = fromPaise(limitPaise);
  const sortedThresholds = [...new Set(input.alertThresholds)].sort(
    (a, b) => a - b,
  );

  try {
    const created = await BudgetModel.create({
      userId: new Types.ObjectId(userId),
      scopeType,
      categoryId:
        rawCategoryIds.length === 1
          ? new Types.ObjectId(rawCategoryIds[0])
          : null,
      categoryIds: rawCategoryIds.map((id) => new Types.ObjectId(id)),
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

    const { enriched } = await enrichBudgetsWithProgress(userId, [
      created.toObject() as unknown as Record<string, unknown>,
    ]);
    return { budget: enriched[0] };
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
  if (query.categoryId)
    filter.categoryId = new Types.ObjectId(query.categoryId);
  if (typeof query.isActive === "boolean") filter.isActive = query.isActive;

  const rawBudgets = await BudgetModel.find(filter)
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  let { enriched } = await enrichBudgetsWithProgress(
    userId,
    rawBudgets as unknown as Array<Record<string, unknown>>,
    undefined,
    false,
    query.tzOffsetMinutes ?? DEFAULT_TZ_OFFSET_MINUTES,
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

  const { enriched } = await enrichBudgetsWithProgress(userId, [
    raw as unknown as Record<string, unknown>,
  ]);
  const budget = enriched[0];

  const scope = resolveEffectiveScope(raw);
  const txFilter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    type: { $in: ["expense", "refund"] },
    status: { $nin: ["pending", "voided"] },
    deletedAt: null,
    occurredAt: {
      $gte: new Date(budget.windowStart),
      $lte: new Date(budget.windowEnd),
    },
  };
  if (scope.scopeType === "categories") {
    txFilter.categoryId = {
      $in: scope.categoryIds.map((id) => new Types.ObjectId(id)),
    };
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

  const { enriched } = await enrichBudgetsWithProgress(
    userId,
    [raw as unknown as Record<string, unknown>],
    undefined,
    true,
  );
  const budget = enriched[0];

  const startMs = new Date(budget.windowStart).getTime();
  const endMs = new Date(budget.windowEnd).getTime();
  const nowMs = Date.now();
  const msPerDay = 86400000;
  const totalDays = Math.max(1, Math.ceil((endMs - startMs) / msPerDay));
  const elapsedDays = Math.max(
    1,
    Math.min(
      totalDays,
      Math.ceil((Math.max(nowMs, startMs) - startMs) / msPerDay),
    ),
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
    ? new Date(
        Math.max(win.start.getTime(), new Date(query.startDate).getTime()),
      )
    : win.start;
  const effectiveEnd = query.endDate
    ? new Date(Math.min(win.end.getTime(), new Date(query.endDate).getTime()))
    : win.end;

  const scope = resolveEffectiveScope(raw);
  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    type: { $in: ["expense", "refund"] },
    status: { $nin: ["pending", "voided"] },
    deletedAt: null,
    occurredAt: { $gte: effectiveStart, $lte: effectiveEnd },
  };
  if (scope.scopeType === "categories") {
    filter.categoryId = {
      $in: scope.categoryIds.map((id) => new Types.ObjectId(id)),
    };
  }

  const sortDir = query.sortOrder === "asc" ? 1 : -1;
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    TransactionModel.find(filter)
      .sort({ occurredAt: sortDir, _id: sortDir })
      .skip(skip)
      .limit(query.limit)
      .select(
        "_id name amount amountPaise currency type occurredAt categoryId accountId note",
      )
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

  const updates: Record<string, unknown> = {};
  const nextScopeType =
    input.scopeType ??
    (input.categoryIds !== undefined
      ? "categories"
      : input.categoryId !== undefined
        ? input.categoryId
          ? "categories"
          : "all"
        : undefined);

  if (nextScopeType === "all") {
    updates.scopeType = "all";
    updates.categoryId = null;
    updates.categoryIds = [];
  } else if (
    nextScopeType === "categories" ||
    input.categoryIds !== undefined ||
    input.categoryId !== undefined
  ) {
    const nextIds = Array.from(
      new Set([
        ...(input.categoryIds ?? []),
        ...(input.categoryId ? [input.categoryId] : []),
      ]),
    );
    await Promise.all(
      nextIds.map((catId) => ensureCategoryAccessible(userId, catId)),
    );
    updates.scopeType = "categories";
    updates.categoryId =
      nextIds.length === 1 ? new Types.ObjectId(nextIds[0]) : null;
    updates.categoryIds = nextIds.map((id) => new Types.ObjectId(id));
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

    const { enriched } = await enrichBudgetsWithProgress(userId, [
      updated as unknown as Record<string, unknown>,
    ]);
    return { budget: enriched[0] };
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

  const {
    enriched: budgets,
    eligibleTransactions,
    windows,
  } = await enrichBudgetsWithProgress(
    userId,
    rawBudgets as unknown as Array<Record<string, unknown>>,
    query.month,
    true,
    query.tzOffsetMinutes ?? DEFAULT_TZ_OFFSET_MINUTES,
  );

  const activeBudgetsList = budgets.filter((b) => b.isActive);
  const overallBudget = activeBudgetsList.find((b) => b.scopeType === "all");
  const categoryBudgets = activeBudgetsList.filter(
    (b) => b.scopeType === "categories",
  );

  let totalBudgetPaise = 0;
  let totalSpentPaise = 0;

  if (overallBudget) {
    totalBudgetPaise = overallBudget.limitPaise;
    totalSpentPaise = overallBudget.spentPaise;
  } else {
    totalBudgetPaise = categoryBudgets.reduce(
      (sum, b) => sum + b.limitPaise,
      0,
    );
    const seenTxIds = new Set<string>();
    const activeCatBudgetEntries = budgets
      .map((b, idx) => ({ budget: b, win: windows[idx] }))
      .filter(
        (entry) =>
          entry.budget.isActive && entry.budget.scopeType === "categories",
      );

    for (const tx of eligibleTransactions) {
      const txId = tx._id ? String(tx._id) : "";
      if (txId && seenTxIds.has(txId)) continue;
      const txTime = new Date(tx.occurredAt).getTime();
      const txCatId = tx.categoryId ? String(tx.categoryId) : "";
      const matchesAny = activeCatBudgetEntries.some(
        ({ budget, win }) =>
          txTime >= win.start.getTime() &&
          txTime <= win.end.getTime() &&
          budget.categoryIds.includes(txCatId),
      );
      if (!matchesAny) continue;
      if (txId) seenTxIds.add(txId);
      const txPaise =
        typeof tx.amountPaise === "number" && tx.amountPaise > 0
          ? tx.amountPaise
          : toPaise(Number(tx.amount ?? 0));
      if (tx.type === "refund") {
        totalSpentPaise -= txPaise;
      } else {
        totalSpentPaise += txPaise;
      }
    }
    totalSpentPaise = Math.max(0, totalSpentPaise);
  }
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
