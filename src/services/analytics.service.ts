import { Types } from "mongoose";
import {
  BillModel,
  BudgetModel,
  FinancialGoalModel,
  LiabilityModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import * as accountService from "./account.service";
import {
  fromPaise,
  resolveTxPaise,
  toPaise,
} from "./accountBalance.service";
import { isOverdueIst, toIstDateKey } from "../utils/istDate";
import { buildUnpaidBillFilter } from "./billQueries";
import {
  AnalyticsOverviewQuery,
  CashflowForecastQuery,
  MoneyHealthQuery,
  MonthlyReportQuery,
  UnusualSpendingQuery,
} from "../validators/analytics.validator";


function getMonthBounds(monthStr?: string): {
  start: Date;
  end: Date;
  label: string;
  monthKey: string;
} {
  const now = new Date();
  let year = now.getUTCFullYear();
  let monthIndex = now.getUTCMonth();

  if (monthStr) {
    const [y, m] = monthStr.split("-").map(Number);
    year = y;
    monthIndex = m - 1;
  }

  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const label = start.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return { start, end, label, monthKey };
}

function getPeriodBounds(query: AnalyticsOverviewQuery): {
  period: "month" | "6m" | "year" | "custom";
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  label: string;
  granularity: "week" | "month";
} {
  const period = query.period ?? "6m";
  const now = new Date();

  if (period === "custom" && query.startDate && query.endDate) {
    const start = new Date(query.startDate);
    const end = new Date(query.endDate);
    const durationMs = Math.max(24 * 60 * 60 * 1000, end.getTime() - start.getTime());
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = new Date(prevEnd.getTime() - durationMs);
    const spanDays = durationMs / (24 * 60 * 60 * 1000);
    return {
      period,
      start,
      end,
      prevStart,
      prevEnd,
      label: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
      granularity: spanDays <= 45 ? "week" : "month",
    };
  }

  if (period === "month") {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
    );
    const end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999),
    );
    const prevStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1, 0, 0, 0, 0),
    );
    const prevEnd = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999),
    );
    return {
      period,
      start,
      end,
      prevStart,
      prevEnd,
      label: start.toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      granularity: "week",
    };
  }

  if (period === "year") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(now.getUTCFullYear(), 11, 31, 23, 59, 59, 999));
    const prevStart = new Date(Date.UTC(now.getUTCFullYear() - 1, 0, 1, 0, 0, 0, 0));
    const prevEnd = new Date(
      Date.UTC(now.getUTCFullYear() - 1, 11, 31, 23, 59, 59, 999),
    );
    return {
      period,
      start,
      end,
      prevStart,
      prevEnd,
      label: String(now.getUTCFullYear()),
      granularity: "month",
    };
  }

  // Default: 6 months including current month
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1, 0, 0, 0, 0),
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999),
  );
  const prevStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1, 0, 0, 0, 0),
  );
  const prevEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 0, 23, 59, 59, 999),
  );
  return {
    period: "6m",
    start,
    end,
    prevStart,
    prevEnd,
    label: "Last 6 months",
    granularity: "month",
  };
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export async function getAnalyticsOverview(
  userId: string,
  query: AnalyticsOverviewQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const bounds = getPeriodBounds(query);

  const baseFilter: Record<string, unknown> = {
    userId: userObjId,
    deletedAt: null,
    type: { $in: ["income", "expense", "loan_interest"] },
  };
  if (query.accountId) {
    baseFilter.accountId = new Types.ObjectId(query.accountId);
  }
  if (query.categoryId) {
    baseFilter.categoryId = new Types.ObjectId(query.categoryId);
  }

  const [currentTxs, prevTxs, categories] = await Promise.all([
    TransactionModel.find({
      ...baseFilter,
      status: { $nin: ["pending", "voided"] },
      occurredAt: { $gte: bounds.start, $lte: bounds.end },
    })
      .select("type amountPaise amount categoryId name occurredAt")
      .sort({ occurredAt: -1 })
      .lean()
      .exec(),
    TransactionModel.find({
      ...baseFilter,
      status: { $nin: ["pending", "voided"] },
      occurredAt: { $gte: bounds.prevStart, $lte: bounds.prevEnd },
    })
      .select("type amountPaise amount")
      .lean()
      .exec(),
    TransactionCategoryModel.find({
      $or: [{ userId: null }, { userId: userObjId }],
    })
      .select("_id name icon")
      .lean()
      .exec(),
  ]);

  const categoryPalette = [
    "#10B981",
    "#3B82F6",
    "#F59E0B",
    "#8B5CF6",
    "#EC4899",
    "#14B8A6",
  ];
  const categoryMap = new Map<
    string,
    { name: string; icon: string; color: string }
  >();
  categories.forEach((cat, idx) => {
    categoryMap.set(String(cat._id), {
      name: cat.name,
      icon: cat.icon || "tag",
      color: categoryPalette[idx % categoryPalette.length] || "#10B981",
    });
  });

  let incomePaise = 0;
  let expensePaise = 0;
  const catTotals = new Map<
    string,
    { totalPaise: number; count: number }
  >();
  const bucketMap = new Map<
    string,
    { label: string; incomePaise: number; expensePaise: number }
  >();

  for (const tx of currentTxs) {
    const amt = resolveTxPaise(tx);
    if (tx.type === "income") {
      incomePaise += amt;
    } else if (tx.type === "expense" || tx.type === "loan_interest") {
      expensePaise += amt;
      const catKey = tx.categoryId ? String(tx.categoryId) : "uncategorized";
      const prev = catTotals.get(catKey) ?? { totalPaise: 0, count: 0 };
      catTotals.set(catKey, {
        totalPaise: prev.totalPaise + amt,
        count: prev.count + 1,
      });
    }

    const d = new Date(tx.occurredAt);
    let bucketKey: string;
    let bucketLabel: string;
    if (bounds.granularity === "week") {
      const weekNum = Math.min(5, Math.floor((d.getUTCDate() - 1) / 7) + 1);
      bucketKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-W${weekNum}`;
      bucketLabel = `W${weekNum}`;
    } else {
      bucketKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      bucketLabel = d.toLocaleDateString("en-IN", {
        month: "short",
        timeZone: "UTC",
      });
    }

    const bucket = bucketMap.get(bucketKey) ?? {
      label: bucketLabel,
      incomePaise: 0,
      expensePaise: 0,
    };
    if (tx.type === "income") bucket.incomePaise += amt;
    else if (tx.type === "expense" || tx.type === "loan_interest") bucket.expensePaise += amt;
    bucketMap.set(bucketKey, bucket);
  }

  let prevIncomePaise = 0;
  let prevExpensePaise = 0;
  for (const tx of prevTxs) {
    const amt = resolveTxPaise(tx);
    if (tx.type === "income") prevIncomePaise += amt;
    else if (tx.type === "expense" || tx.type === "loan_interest") prevExpensePaise += amt;
  }

  const netSavingsPaise = incomePaise - expensePaise;
  const savingsRate =
    incomePaise > 0
      ? Math.round((netSavingsPaise / incomePaise) * 1000) / 10
      : 0;

  const buckets = [...bucketMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, val]) => ({
      key,
      label: val.label,
      incomePaise: val.incomePaise,
      income: fromPaise(val.incomePaise),
      expensePaise: val.expensePaise,
      expense: fromPaise(val.expensePaise),
      netPaise: val.incomePaise - val.expensePaise,
      net: fromPaise(val.incomePaise - val.expensePaise),
    }));

  const categoryBreakdown = [...catTotals.entries()]
    .sort((a, b) => b[1].totalPaise - a[1].totalPaise)
    .map(([catId, info]) => {
      const meta = categoryMap.get(catId) ?? {
        name: "Uncategorized",
        icon: "tag",
        color: "#6B7280",
      };
      return {
        categoryId: catId,
        name: meta.name,
        icon: meta.icon,
        color: meta.color,
        totalPaise: info.totalPaise,
        total: fromPaise(info.totalPaise),
        percentage:
          expensePaise > 0
            ? Math.round((info.totalPaise / expensePaise) * 1000) / 10
            : 0,
        transactionCount: info.count,
      };
    });

  const topExpenses = currentTxs
    .filter((tx) => tx.type === "expense")
    .sort((a, b) => resolveTxPaise(b) - resolveTxPaise(a))
    .slice(0, 5)
    .map((tx) => {
      const amtPaise = resolveTxPaise(tx);
      return {
        transactionId: String(tx._id),
        name: tx.name,
        amountPaise: amtPaise,
        amount: fromPaise(amtPaise),
        occurredAt: tx.occurredAt,
        categoryName: categoryMap.get(String(tx.categoryId))?.name ?? "Others",
      };
    });

  return {
    period: bounds.period,
    dateRange: {
      startDate: bounds.start.toISOString(),
      endDate: bounds.end.toISOString(),
      label: bounds.label,
    },
    totals: {
      incomePaise,
      income: fromPaise(incomePaise),
      expensePaise,
      expense: fromPaise(expensePaise),
      netSavingsPaise,
      netSavings: fromPaise(netSavingsPaise),
      savingsRate,
      transactionCount: currentTxs.length,
    },
    comparison: {
      prevIncomePaise,
      prevIncome: fromPaise(prevIncomePaise),
      prevExpensePaise,
      prevExpense: fromPaise(prevExpensePaise),
      incomeChangePct: pctChange(incomePaise, prevIncomePaise),
      expenseChangePct: pctChange(expensePaise, prevExpensePaise),
    },
    buckets,
    categoryBreakdown,
    topExpenses,
  };
}

export async function getMoneyHealth(userId: string, query: MoneyHealthQuery) {
  const userObjId = new Types.ObjectId(userId);
  const bounds = getMonthBounds(query.month);
  const threeMonthsAgo = new Date(
    Date.UTC(
      bounds.start.getUTCFullYear(),
      bounds.start.getUTCMonth() - 3,
      1,
      0,
      0,
      0,
      0,
    ),
  );

  const [
    accountsSummary,
    monthTxs,
    rollingTxs,
    budgets,
    liabilities,
    goals,
    bills,
  ] = await Promise.all([
    accountService.listAccounts(userId),
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $nin: ["pending", "voided"] },
      type: { $in: ["income", "expense", "loan_interest"] },
      occurredAt: { $gte: bounds.start, $lte: bounds.end },
    })
      .select("type amountPaise amount categoryId")
      .lean()
      .exec(),
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $nin: ["pending", "voided"] },
      type: "expense",
      occurredAt: { $gte: threeMonthsAgo, $lt: bounds.start },
    })
      .select("amountPaise amount")
      .lean()
      .exec(),
    BudgetModel.find({
      userId: userObjId,
      deletedAt: null,
      isActive: true,
    })
      .select("limitPaise categoryId")
      .lean()
      .exec(),
    LiabilityModel.find({
      userId: userObjId,
      deletedAt: null,
    })
      .select("outstandingPaise")
      .lean()
      .exec(),
    FinancialGoalModel.find({
      userId: userObjId,
      deletedAt: null,
      status: "active",
    })
      .select("savedPaise")
      .lean()
      .exec(),
    BillModel.find(buildUnpaidBillFilter(userObjId))
      .select("dueDate amountPaise")
      .lean()
      .exec(),
  ]);

  let monthIncomePaise = 0;
  let monthExpensePaise = 0;
  const spendByCat = new Map<string, number>();

  for (const tx of monthTxs) {
    const amt = resolveTxPaise(tx);
    if (tx.type === "income") {
      monthIncomePaise += amt;
    } else if (tx.type === "expense" || tx.type === "loan_interest") {
      monthExpensePaise += amt;
      const catId = tx.categoryId ? String(tx.categoryId) : "uncategorized";
      spendByCat.set(catId, (spendByCat.get(catId) ?? 0) + amt);
    }
  }

  // 1. Savings Rate Pillar (25 pts)
  const savingsRatePct =
    monthIncomePaise > 0
      ? ((monthIncomePaise - monthExpensePaise) / monthIncomePaise) * 100
      : 0;
  const savingsScore =
    monthIncomePaise === 0
      ? 12
      : Math.max(0, Math.min(25, Math.round((savingsRatePct / 25) * 25)));

  // 2. Budget Adherence Pillar (20 pts)
  let budgetScore = 15;
  let budgetsWithinLimit = 0;
  if (budgets.length > 0) {
    for (const b of budgets) {
      const spent = b.categoryId
        ? spendByCat.get(String(b.categoryId)) ?? 0
        : monthExpensePaise;
      if (spent <= (b.limitPaise || 0)) budgetsWithinLimit += 1;
    }
    budgetScore = Math.round((budgetsWithinLimit / budgets.length) * 20);
  }

  // 3. Emergency Runway Pillar (25 pts -> 6 months = full 25)
  const liquidBalancePaise = toPaise(accountsSummary.totalBalance || 0);
  const rollingTotalPaise = rollingTxs.reduce(
    (sum, t) => sum + resolveTxPaise(t),
    0,
  );
  const avgMonthlyExpensePaise =
    rollingTotalPaise > 0
      ? Math.round(rollingTotalPaise / 3)
      : monthExpensePaise;
  const runwayMonths =
    avgMonthlyExpensePaise > 0
      ? Math.round((liquidBalancePaise / avgMonthlyExpensePaise) * 10) / 10
      : liquidBalancePaise > 0
        ? 6
        : 0;
  const runwayScore = Math.max(
    0,
    Math.min(25, Math.round((runwayMonths / 6) * 25)),
  );

  // 4. Debt-to-Asset Pillar (15 pts)
  const totalDebtPaise = liabilities.reduce(
    (sum, l) => sum + (l.outstandingPaise || 0),
    0,
  );
  const goalSavedPaise = goals.reduce((sum, g) => sum + (g.savedPaise || 0), 0);
  const grossAssetsPaise = Math.max(0, liquidBalancePaise + goalSavedPaise);
  const debtToAssetRatio =
    grossAssetsPaise > 0
      ? Math.round((totalDebtPaise / grossAssetsPaise) * 100) / 100
      : totalDebtPaise > 0
        ? 1
        : 0;
  const debtScore =
    totalDebtPaise === 0
      ? 15
      : Math.max(0, Math.min(15, Math.round((1 - Math.min(1, debtToAssetRatio)) * 15)));

  // 5. Bill Timeliness Pillar (15 pts)
  const now = new Date();
  const overdueCount = bills.filter((b) =>
    isOverdueIst(new Date(b.dueDate), "upcoming", now),
  ).length;
  const billScore =
    bills.length === 0
      ? 15
      : Math.max(0, 15 - overdueCount * 5);

  const score = Math.max(
    0,
    Math.min(100, savingsScore + budgetScore + runwayScore + debtScore + billScore),
  );
  const grade =
    score >= 85
      ? "Excellent"
      : score >= 70
        ? "Good"
        : score >= 50
          ? "Fair"
          : "Needs Attention";

  const recommendations: string[] = [];
  if (savingsScore < 18) {
    recommendations.push(
      "Aim to save at least 20% of your monthly income by trimming non-essential categories.",
    );
  }
  if (runwayMonths < 3) {
    recommendations.push(
      `Your liquid emergency runway is ${runwayMonths} months. Target 3–6 months of essential expenses.`,
    );
  }
  if (overdueCount > 0) {
    recommendations.push(
      `You have ${overdueCount} overdue bill(s). Pay them promptly to avoid late fees.`,
    );
  }
  if (budgets.length > 0 && budgetsWithinLimit < budgets.length) {
    recommendations.push(
      `${budgets.length - budgetsWithinLimit} budget(s) exceeded this month. Review category limits.`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      "Your cashflow, budgets, and emergency reserves are in healthy shape.",
    );
  }

  return {
    month: bounds.monthKey,
    score,
    grade,
    pillars: {
      savingsRate: {
        score: savingsScore,
        maxScore: 25,
        valuePct: Math.round(savingsRatePct * 10) / 10,
      },
      budgetAdherence: {
        score: budgetScore,
        maxScore: 20,
        withinLimit: budgetsWithinLimit,
        totalBudgets: budgets.length,
      },
      emergencyRunway: {
        score: runwayScore,
        maxScore: 25,
        months: runwayMonths,
      },
      debtToAsset: {
        score: debtScore,
        maxScore: 15,
        ratio: debtToAssetRatio,
      },
      billTimeliness: {
        score: billScore,
        maxScore: 15,
        overdueCount,
      },
    },
    recommendations,
  };
}

export async function getCashflowForecast(
  userId: string,
  query: CashflowForecastQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const days = Number(query.days) || 30;
  const now = new Date();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const horizonEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  const [accountsSummary, recentTxs, upcomingBills] = await Promise.all([
    accountService.listAccounts(userId),
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $nin: ["pending", "voided"] },
      type: { $in: ["income", "expense", "loan_interest"] },
      occurredAt: { $gte: ninetyDaysAgo, $lte: now },
    })
      .select("type amountPaise amount")
      .lean()
      .exec(),
    BillModel.find(
      buildUnpaidBillFilter(userObjId, { dueDate: { $lte: horizonEnd } }),
    )
      .select("name amountPaise dueDate")
      .sort({ dueDate: 1 })
      .lean()
      .exec(),
  ]);

  const currentBalancePaise = toPaise(accountsSummary.totalBalance || 0);

  let recentIncomePaise = 0;
  let recentExpensePaise = 0;
  for (const tx of recentTxs) {
    const amt = resolveTxPaise(tx);
    if (tx.type === "income") recentIncomePaise += amt;
    else if (tx.type === "expense" || tx.type === "loan_interest") recentExpensePaise += amt;
  }

  const avgDailyIncomePaise = Math.round(recentIncomePaise / 90);
  const avgDailyExpensePaise = Math.round(recentExpensePaise / 90);

  const billsByDay = new Map<string, number>();
  let upcomingBillsTotalPaise = 0;
  const todayKey = toIstDateKey(now);
  for (const bill of upcomingBills) {
    const due = new Date(bill.dueDate);
    const key = isOverdueIst(due, "upcoming", now)
      ? todayKey
      : due.toISOString().slice(0, 10);
    const amt = bill.amountPaise || 0;
    billsByDay.set(key, (billsByDay.get(key) ?? 0) + amt);
    upcomingBillsTotalPaise += amt;
  }

  const timeline: Array<{
    date: string;
    projectedBalancePaise: number;
    projectedBalance: number;
    scheduledBillsPaise: number;
  }> = [];

  let runningPaise = currentBalancePaise;
  let lowestProjectedPaise = currentBalancePaise;

  for (let i = 1; i <= days; i++) {
    const dayDate = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const dayKey = dayDate.toISOString().slice(0, 10);
    const billsDue = billsByDay.get(dayKey) ?? 0;

    runningPaise = runningPaise + avgDailyIncomePaise - avgDailyExpensePaise - billsDue;
    if (runningPaise < lowestProjectedPaise) {
      lowestProjectedPaise = runningPaise;
    }

    timeline.push({
      date: dayKey,
      projectedBalancePaise: runningPaise,
      projectedBalance: fromPaise(runningPaise),
      scheduledBillsPaise: billsDue,
    });
  }

  const availableAfterBillsPaise = Math.max(
    0,
    currentBalancePaise - upcomingBillsTotalPaise,
  );
  const safeDailySpendPaise = Math.floor(availableAfterBillsPaise / days);
  const netDailyBurnPaise = Math.max(0, avgDailyExpensePaise - avgDailyIncomePaise);
  const runwayDays =
    netDailyBurnPaise > 0
      ? Math.max(0, Math.floor(availableAfterBillsPaise / netDailyBurnPaise))
      : null;

  const riskLevel =
    lowestProjectedPaise < 0
      ? "high"
      : lowestProjectedPaise < upcomingBillsTotalPaise
        ? "moderate"
        : "low";

  return {
    horizonDays: days,
    currentBalancePaise,
    currentBalance: fromPaise(currentBalancePaise),
    projectedEndBalancePaise: runningPaise,
    projectedEndBalance: fromPaise(runningPaise),
    lowestProjectedBalancePaise: lowestProjectedPaise,
    lowestProjectedBalance: fromPaise(lowestProjectedPaise),
    upcomingBillsTotalPaise,
    upcomingBillsTotal: fromPaise(upcomingBillsTotalPaise),
    avgDailyIncomePaise,
    avgDailyExpensePaise,
    safeDailySpendPaise,
    safeDailySpend: fromPaise(safeDailySpendPaise),
    runwayDays,
    riskLevel,
    timeline,
  };
}

export async function getUnusualSpending(
  userId: string,
  query: UnusualSpendingQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const thresholdPct = Number(query.thresholdPct) || 35;
  const bounds = getMonthBounds(query.month);
  const baselineStart = new Date(
    Date.UTC(
      bounds.start.getUTCFullYear(),
      bounds.start.getUTCMonth() - 3,
      1,
      0,
      0,
      0,
      0,
    ),
  );

  const [currentExpenses, baselineExpenses, categories] = await Promise.all([
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $nin: ["pending", "voided"] },
      type: "expense",
      occurredAt: { $gte: bounds.start, $lte: bounds.end },
    })
      .select("_id name amountPaise amount categoryId occurredAt")
      .lean()
      .exec(),
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      status: { $nin: ["pending", "voided"] },
      type: "expense",
      occurredAt: { $gte: baselineStart, $lt: bounds.start },
    })
      .select("amountPaise amount categoryId")
      .lean()
      .exec(),
    TransactionCategoryModel.find({
      $or: [{ userId: null }, { userId: userObjId }],
    })
      .select("_id name icon")
      .lean()
      .exec(),
  ]);

  const catNameMap = new Map<string, string>();
  for (const c of categories) {
    catNameMap.set(String(c._id), c.name);
  }

  const currentByCat = new Map<string, number>();
  for (const tx of currentExpenses) {
    const key = tx.categoryId ? String(tx.categoryId) : "uncategorized";
    currentByCat.set(key, (currentByCat.get(key) ?? 0) + resolveTxPaise(tx));
  }

  const baselineByCat = new Map<string, number>();
  for (const tx of baselineExpenses) {
    const key = tx.categoryId ? String(tx.categoryId) : "uncategorized";
    baselineByCat.set(key, (baselineByCat.get(key) ?? 0) + resolveTxPaise(tx));
  }

  const anomalies: Array<{
    kind: "category_spike" | "large_transaction";
    severity: "info" | "warning" | "critical";
    title: string;
    description: string;
    categoryId: string;
    categoryName: string;
    currentPaise: number;
    currentAmount: number;
    baselinePaise: number;
    baselineAmount: number;
    deviationPct: number;
    transactionId?: string;
  }> = [];

  for (const [catId, currentPaise] of currentByCat.entries()) {
    const totalBaseline = baselineByCat.get(catId) ?? 0;
    const avgBaselinePaise = Math.round(totalBaseline / 3);
    if (avgBaselinePaise <= 0) continue;

    const deviationPct =
      Math.round(((currentPaise - avgBaselinePaise) / avgBaselinePaise) * 1000) /
      10;

    if (deviationPct >= thresholdPct && currentPaise - avgBaselinePaise >= 50000) {
      const categoryName = catNameMap.get(catId) ?? "Others";
      anomalies.push({
        kind: "category_spike",
        severity: deviationPct >= 100 ? "critical" : "warning",
        title: `${categoryName} spending spike`,
        description: `${categoryName} is ${deviationPct}% above your 3-month average.`,
        categoryId: catId,
        categoryName,
        currentPaise,
        currentAmount: fromPaise(currentPaise),
        baselinePaise: avgBaselinePaise,
        baselineAmount: fromPaise(avgBaselinePaise),
        deviationPct,
      });
    }
  }

  // Flag outlier individual expenses (> 2x average expense & >= ₹2,000)
  const avgTxPaise =
    currentExpenses.length > 0
      ? Math.round(
          currentExpenses.reduce((s, t) => s + resolveTxPaise(t), 0) /
            currentExpenses.length,
        )
      : 0;

  if (avgTxPaise > 0) {
    for (const tx of currentExpenses) {
      const amt = resolveTxPaise(tx);
      if (amt >= Math.max(200000, avgTxPaise * 2.5)) {
        const deviationPct =
          Math.round(((amt - avgTxPaise) / avgTxPaise) * 1000) / 10;
        const catId = String(tx.categoryId);
        const categoryName = catNameMap.get(catId) ?? "Others";
        anomalies.push({
          kind: "large_transaction",
          severity: amt >= avgTxPaise * 4 ? "critical" : "info",
          title: `Unusually large expense: ${tx.name}`,
          description: `₹${fromPaise(amt).toLocaleString("en-IN")} is ${deviationPct}% above your typical expense.`,
          categoryId: catId,
          categoryName,
          currentPaise: amt,
          currentAmount: fromPaise(amt),
          baselinePaise: avgTxPaise,
          baselineAmount: fromPaise(avgTxPaise),
          deviationPct,
          transactionId: String(tx._id),
        });
      }
    }
  }

  anomalies.sort((a, b) => b.deviationPct - a.deviationPct);

  return {
    month: bounds.monthKey,
    thresholdPct,
    anomalyCount: anomalies.length,
    anomalies,
  };
}

export async function getMonthlyReport(
  userId: string,
  query: MonthlyReportQuery,
) {
  const bounds = getMonthBounds(query.month);
  const [overview, accountsSummary, goals, budgets] = await Promise.all([
    getAnalyticsOverview(userId, {
      period: "custom",
      startDate: bounds.start.toISOString(),
      endDate: bounds.end.toISOString(),
    }),
    accountService.listAccounts(userId),
    FinancialGoalModel.find({
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    })
      .select("name targetPaise savedPaise status")
      .lean()
      .exec(),
    BudgetModel.find({
      userId: new Types.ObjectId(userId),
      deletedAt: null,
      isActive: true,
    })
      .select("name limitPaise categoryId")
      .lean()
      .exec(),
  ]);

  return {
    month: bounds.monthKey,
    label: bounds.label,
    summary: overview.totals,
    comparison: overview.comparison,
    categoryBreakdown: overview.categoryBreakdown,
    topExpenses: overview.topExpenses,
    accountsSnapshot: {
      totalBalance: accountsSummary.totalBalance,
      totalBalancePaise: toPaise(accountsSummary.totalBalance || 0),
      accountCount: accountsSummary.accounts.length,
    },
    activeBudgetsCount: budgets.length,
    goalsSummary: {
      totalGoals: goals.length,
      completedGoals: goals.filter((g) => g.status === "completed").length,
      totalSavedPaise: goals.reduce((s, g) => s + (g.savedPaise || 0), 0),
    },
  };
}
