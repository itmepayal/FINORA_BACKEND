import { Types } from "mongoose";
import {
  AppNotificationModel,
  BillModel,
  FinancialGoalModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import {
  computeAccountsSummary,
  fromPaise,
  toPaise,
} from "./accountBalance.service";
import { getBudgetSummary } from "./budget.service";
import {
  DashboardCashflowQuery,
  DashboardOverviewQuery,
} from "../validators/dashboard.validator";

function resolveMonthBounds(month?: string): {
  monthKey: string;
  start: Date;
  end: Date;
} {
  const now = new Date();
  let year = now.getUTCFullYear();
  let monthIdx = now.getUTCMonth();

  if (month) {
    const [y, m] = month.split("-").map(Number);
    year = y;
    monthIdx = m - 1;
  }

  const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
  return { monthKey, start, end };
}

export async function getDashboardOverview(
  userId: string,
  query: DashboardOverviewQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const recentLimit = Number(query.recentLimit) || 5;
  const upcomingDays = Number(query.upcomingDays) || 7;
  const { monthKey, start, end } = resolveMonthBounds(query.month);

  const now = new Date();
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const upcomingCutoff = new Date(todayStart);
  upcomingCutoff.setUTCDate(upcomingCutoff.getUTCDate() + upcomingDays);
  upcomingCutoff.setUTCHours(23, 59, 59, 999);

  const [
    accountsSummary,
    monthTransactions,
    recentTransactions,
    budgetSummary,
    goals,
    upcomingBillsRaw,
    unreadNotificationsCount,
  ] = await Promise.all([
    computeAccountsSummary(userId, false),
    TransactionModel.find({
      userId: userObjId,
      type: { $in: ["income", "expense", "loan_interest"] },
      status: { $nin: ["pending", "voided"] },
      deletedAt: null,
      occurredAt: { $gte: start, $lte: end },
    })
      .select("type categoryId amountPaise amount")
      .lean()
      .exec(),
    TransactionModel.find({
      userId: userObjId,
      status: { $nin: ["pending", "voided"] },
      deletedAt: null,
    })
      .sort({ occurredAt: -1, _id: -1 })
      .limit(recentLimit)
      .select(
        "_id name type amount amountPaise currency occurredAt categoryId accountId fromAccountId toAccountId",
      )
      .lean()
      .exec(),
    getBudgetSummary(userId, { month: monthKey }),
    FinancialGoalModel.find({ userId: userObjId, deletedAt: null })
      .select("targetAmount targetPaise savedAmount savedPaise status")
      .lean()
      .exec(),
    BillModel.find({
      userId: userObjId,
      status: "upcoming",
      deletedAt: null,
      dueDate: { $lte: upcomingCutoff },
    })
      .sort({ dueDate: 1 })
      .select("_id name amount amountPaise dueDate isSubscription recurrence")
      .lean()
      .exec(),
    AppNotificationModel.countDocuments({
      userId: userObjId,
      readAt: null,
    }).exec(),
  ]);

  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  const categorySpendMap = new Map<string, number>();

  for (const tx of monthTransactions) {
    const txPaise =
      typeof tx.amountPaise === "number" && tx.amountPaise > 0
        ? tx.amountPaise
        : toPaise(Number(tx.amount ?? 0));
    if (tx.type === "income") {
      totalIncomePaise += txPaise;
    } else if (tx.type === "expense" || tx.type === "loan_interest") {
      totalExpensePaise += txPaise;
      const catId = tx.categoryId ? String(tx.categoryId) : "uncategorized";
      categorySpendMap.set(catId, (categorySpendMap.get(catId) ?? 0) + txPaise);
    }
  }

  const netCashflowPaise = totalIncomePaise - totalExpensePaise;
  const availablePaise =
    accountsSummary.totalAvailableBalancePaise ?? accountsSummary.totalBalancePaise;
  const safeToSpendTodayPaise = Math.max(0, availablePaise - totalExpensePaise);

  const catIds = Array.from(categorySpendMap.keys())
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
  const categories =
    catIds.length > 0
      ? await TransactionCategoryModel.find({ _id: { $in: catIds } })
          .select("_id name icon")
          .lean()
          .exec()
      : [];
  const catMeta = new Map(
    categories.map((c) => [String(c._id), { name: c.name, icon: c.icon }]),
  );

  const spendingBreakdown = Array.from(categorySpendMap.entries())
    .map(([categoryId, spentPaise]) => {
      const meta = catMeta.get(categoryId);
      const percentage =
        totalExpensePaise > 0
          ? Math.round((spentPaise * 10000) / totalExpensePaise) / 100
          : 0;
      return {
        categoryId,
        name: meta?.name ?? "Other",
        icon: meta?.icon ?? "circle-help",
        amount: fromPaise(spentPaise),
        amountPaise: spentPaise,
        percentage,
      };
    })
    .sort((a, b) => b.amountPaise - a.amountPaise);

  const primaryAccount =
    accountsSummary.accounts.find((a) => a.isPrimary) ??
    accountsSummary.accounts[0] ??
    null;

  let goalTargetPaise = 0;
  let goalSavedPaise = 0;
  let activeGoals = 0;
  let completedGoals = 0;
  for (const g of goals) {
    const t =
      typeof g.targetPaise === "number" && g.targetPaise > 0
        ? g.targetPaise
        : toPaise(Number(g.targetAmount ?? 0));
    const s =
      typeof g.savedPaise === "number" && g.savedPaise >= 0
        ? g.savedPaise
        : toPaise(Number(g.savedAmount ?? 0));
    goalTargetPaise += t;
    goalSavedPaise += s;
    if (g.status === "completed") completedGoals += 1;
    else if (g.status === "active") activeGoals += 1;
  }

  let upcomingTotalPaise = 0;
  let overdueCount = 0;
  const upcomingItems = upcomingBillsRaw.map((b) => {
    const amountPaise =
      typeof b.amountPaise === "number" && b.amountPaise > 0
        ? b.amountPaise
        : toPaise(Number(b.amount ?? 0));
    upcomingTotalPaise += amountPaise;
    const isOverdue = new Date(b.dueDate).getTime() < todayStart.getTime();
    if (isOverdue) overdueCount += 1;
    return {
      _id: String(b._id),
      name: b.name,
      amount: fromPaise(amountPaise),
      amountPaise,
      dueDate: new Date(b.dueDate).toISOString(),
      isOverdue,
      isSubscription: Boolean(b.isSubscription),
      recurrence: b.recurrence,
    };
  });

  return {
    accounts: {
      totalBalance: accountsSummary.totalBalance,
      totalBalancePaise: accountsSummary.totalBalancePaise,
      totalReserved: fromPaise(accountsSummary.totalReservedPaise ?? 0),
      totalReservedPaise: accountsSummary.totalReservedPaise ?? 0,
      totalAvailableBalance:
        accountsSummary.totalAvailableBalance ?? accountsSummary.totalBalance,
      totalAvailableBalancePaise:
        accountsSummary.totalAvailableBalancePaise ??
        accountsSummary.totalBalancePaise,
      balancesByCurrency: accountsSummary.balancesByCurrency,
      totalOutstanding: accountsSummary.totalOutstanding,
      totalOutstandingPaise: accountsSummary.totalOutstandingPaise,
      netWorth: accountsSummary.netWorth,
      netWorthPaise: accountsSummary.netWorthPaise,
      accountCount: accountsSummary.accounts.length,
      primaryAccount,
    },
    cashflow: {
      month: monthKey,
      totalIncome: fromPaise(totalIncomePaise),
      totalIncomePaise,
      totalExpense: fromPaise(totalExpensePaise),
      totalExpensePaise,
      netCashflow: fromPaise(netCashflowPaise),
      netCashflowPaise,
      safeToSpendToday: fromPaise(safeToSpendTodayPaise),
      safeToSpendTodayPaise,
    },
    recentTransactions,
    spendingBreakdown,
    budgets: {
      totalBudgets: budgetSummary.totalBudgets,
      activeBudgets: budgetSummary.activeBudgets,
      exceededBudgets: budgetSummary.exceededBudgets,
      approachingBudgets: budgetSummary.approachingBudgets,
      totalBudgetAmount: budgetSummary.totalBudgetAmount,
      totalSpentAmount: budgetSummary.totalSpentAmount,
      overallUtilizationPercent: budgetSummary.overallUtilizationPercent,
      alerts: budgetSummary.alerts,
    },
    goals: {
      totalGoals: goals.length,
      activeCount: activeGoals,
      completedCount: completedGoals,
      totalTargetAmount: fromPaise(goalTargetPaise),
      totalTargetPaise: goalTargetPaise,
      totalSavedAmount: fromPaise(goalSavedPaise),
      totalSavedPaise: goalSavedPaise,
      overallProgressPercent:
        goalTargetPaise > 0
          ? Math.min(100, Math.round((goalSavedPaise * 10000) / goalTargetPaise) / 100)
          : 0,
    },
    upcomingBills: {
      count: upcomingItems.length,
      overdueCount,
      totalAmount: fromPaise(upcomingTotalPaise),
      totalPaise: upcomingTotalPaise,
      items: upcomingItems,
    },
    unreadNotificationsCount,
  };
}

export async function getDashboardCashflow(
  userId: string,
  query: DashboardCashflowQuery,
) {
  const range = query.range || "1M";
  const daysBack =
    range === "1W"
      ? 7
      : range === "1M"
        ? 30
        : range === "3M"
          ? 90
          : range === "6M"
            ? 180
            : 365;

  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - daysBack + 1);
  start.setUTCHours(0, 0, 0, 0);

  const transactions = await TransactionModel.find({
    userId: new Types.ObjectId(userId),
    type: { $in: ["income", "expense", "loan_interest"] },
    status: { $nin: ["pending", "voided"] },
    deletedAt: null,
    occurredAt: { $gte: start, $lte: end },
  })
    .select("type amountPaise amount occurredAt")
    .sort({ occurredAt: 1 })
    .lean()
    .exec();

  const buckets = new Map<string, { incomePaise: number; expensePaise: number }>();
  const useMonthlyBuckets = range === "6M" || range === "1Y";

  for (const tx of transactions) {
    const d = new Date(tx.occurredAt);
    const key = useMonthlyBuckets
      ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
      : d.toISOString().slice(0, 10);
    const entry = buckets.get(key) ?? { incomePaise: 0, expensePaise: 0 };
    const txPaise =
      typeof tx.amountPaise === "number" && tx.amountPaise > 0
        ? tx.amountPaise
        : toPaise(Number(tx.amount ?? 0));
    if (tx.type === "income") entry.incomePaise += txPaise;
    else entry.expensePaise += txPaise;
    buckets.set(key, entry);
  }

  const series = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, vals]) => ({
      period,
      income: fromPaise(vals.incomePaise),
      incomePaise: vals.incomePaise,
      expense: fromPaise(vals.expensePaise),
      expensePaise: vals.expensePaise,
    }));

  return {
    range,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    series,
  };
}
