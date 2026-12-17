import { ClientSession, Types } from "mongoose";
import {
  FinancialAccountModel,
  FinancialGoalModel,
  GoalAllocationModel,
  LiabilityModel,
  TransactionModel,
} from "../models";

export function toPaise(rupees: number): number {
  return Math.round((Number.isFinite(rupees) ? rupees : 0) * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function resolveTxPaise(tx: {
  amountPaise?: number | null;
  amount?: number | null;
}): number {
  if (
    typeof tx.amountPaise === "number" &&
    Number.isFinite(tx.amountPaise) &&
    tx.amountPaise > 0
  ) {
    return Math.round(tx.amountPaise);
  }
  return toPaise(tx.amount ?? 0);
}

interface TxAggRow {
  _id: {
    accountId: Types.ObjectId | null;
    fromAccountId: Types.ObjectId | null;
    toAccountId: Types.ObjectId | null;
    type: string;
  };
  totalPaise: number;
  count: number;
}

interface GoalAllocAggRow {
  _id: {
    accountId: Types.ObjectId | null;
    direction: string;
  };
  totalPaise: number;
}

export interface ComputedAccountView {
  _id: string;
  userId: string;
  type: "bank" | "upi_wallet" | "cash";
  kind: "savings" | "wallet" | "cash";
  name: string;
  bankName: string | null;
  last4: string | null;
  openingBalancePaise: number;
  openingBalance: number;
  currentBalancePaise: number;
  ledgerBalancePaise?: number;
  reservedBalancePaise?: number;
  availableBalancePaise?: number;
  availableBalance?: number;
  balance: number;
  currency: string;
  isPrimary: boolean;
  isArchived: boolean;
  verificationStatus: "unverified" | "pending" | "verified" | "failed";
  source: "manual" | "aa_linked";
  activityCount: number;
  version: number;
}

export interface ComputedAccountsSummary {
  accounts: ComputedAccountView[];
  totalBalancePaise: number;
  totalBalance: number;
  totalLedgerBalancePaise?: number;
  totalReservedPaise?: number;
  totalAvailableBalancePaise?: number;
  totalAvailableBalance?: number;
  liabilities: Array<{
    _id: string;
    userId: string;
    type: string;
    name: string;
    outstandingPaise: number;
    balance: number;
    dueDate: Date | null;
    minDuePaise: number | null;
    linkedAccountId: string | null;
  }>;
  totalOutstandingPaise: number;
  totalOutstanding: number;
  netWorthPaise: number;
  netWorth: number;
  balancesByCurrency: Record<string, number>;
  balancesByCurrencyPaise?: Record<string, number>;
}

export async function computeAccountsSummary(
  userId: string,
  includeArchived = false,
): Promise<ComputedAccountsSummary> {
  const userObjId = new Types.ObjectId(userId);
  const accFilter: Record<string, unknown> = {
    userId: userObjId,
    deletedAt: null,
  };
  if (!includeArchived) {
    accFilter.isArchived = false;
  }

  const [rawAccounts, rawLiabilities, txAgg, activeGoals] = await Promise.all([
    FinancialAccountModel.find(accFilter)
      .sort({ isPrimary: -1, createdAt: 1 })
      .lean()
      .exec(),
    LiabilityModel.find({ userId: userObjId, deletedAt: null })
      .sort({ dueDate: 1, createdAt: 1 })
      .lean()
      .exec(),
    TransactionModel.aggregate<TxAggRow>([
      {
        $match: {
          userId: userObjId,
          deletedAt: null,
          status: { $nin: ["pending", "voided"] },
        },
      },
      {
        $group: {
          _id: {
            accountId: "$accountId",
            fromAccountId: "$fromAccountId",
            toAccountId: "$toAccountId",
            type: "$type",
          },
          totalPaise: {
            $sum: {
              $cond: [
                { $gt: ["$amountPaise", 0] },
                "$amountPaise",
                { $round: [{ $multiply: ["$amount", 100] }, 0] },
              ],
            },
          },
          count: { $sum: 1 },
        },
      },
    ]).exec(),
    FinancialGoalModel.find({
      userId: userObjId,
      deletedAt: null,
      $or: [
        { status: { $in: ["active", "completed"] } },
        { status: "archived", keepReserved: true },
      ],
    })
      .select("_id")
      .lean()
      .exec(),
  ]);

  const activeGoalIds = activeGoals.map((g) => g._id);
  const allocAgg =
    activeGoalIds.length > 0
      ? await GoalAllocationModel.aggregate<GoalAllocAggRow>([
          {
            $match: {
              goalId: { $in: activeGoalIds },
              status: { $ne: "voided" },
            },
          },
          {
            $group: {
              _id: {
                accountId: "$accountId",
                direction: "$direction",
              },
              totalPaise: {
                $sum: {
                  $cond: [
                    { $gt: ["$amountPaise", 0] },
                    "$amountPaise",
                    { $round: [{ $multiply: ["$amount", 100] }, 0] },
                  ],
                },
              },
            },
          },
        ]).exec()
      : [];

  const reservedByAccount = new Map<string, number>();
  for (const row of allocAgg) {
    const accId = row._id.accountId?.toString();
    if (!accId) continue;
    const amt = Math.round(row.totalPaise);
    const delta = row._id.direction === "release" ? -amt : amt;
    reservedByAccount.set(accId, (reservedByAccount.get(accId) ?? 0) + delta);
  }

  const netByAccount = new Map<string, number>();
  const activityByAccount = new Map<string, number>();
  const hasOpeningTx = new Set<string>();

  const addDelta = (
    accId: Types.ObjectId | null | undefined,
    delta: number,
    count: number,
  ) => {
    if (!accId) return;
    const key = accId.toString();
    netByAccount.set(key, (netByAccount.get(key) ?? 0) + delta);
    activityByAccount.set(key, (activityByAccount.get(key) ?? 0) + count);
  };

  for (const row of txAgg) {
    const { accountId, fromAccountId, toAccountId, type } = row._id;
    const amt = Math.round(row.totalPaise);
    if (type === "opening_balance") {
      if (accountId) hasOpeningTx.add(accountId.toString());
      addDelta(accountId, amt, row.count);
    } else if (
      type === "income" ||
      type === "refund" ||
      type === "investment_sale" ||
      type === "loan_disbursement" ||
      type === "split_settlement_in"
    ) {
      addDelta(accountId, amt, row.count);
    } else if (
      type === "expense" ||
      type === "liability_payment" ||
      type === "investment_purchase" ||
      type === "loan_principal" ||
      type === "loan_interest" ||
      type === "split_settlement_out"
    ) {
      addDelta(fromAccountId ?? accountId, -amt, row.count);
    } else if (type === "transfer") {
      const source = fromAccountId ?? accountId;
      addDelta(source, -amt, row.count);
      addDelta(toAccountId, amt, row.count);
    } else if (type === "adjustment" || type === "reversal") {
      if (fromAccountId || toAccountId) {
        if (fromAccountId) addDelta(fromAccountId, -amt, row.count);
        if (toAccountId) addDelta(toAccountId, amt, row.count);
      } else {
        addDelta(accountId, amt, row.count);
      }
    }
    // goal_transfer_in, goal_transfer_out, goal_allocation, and goal_release are reservations; they never alter total ledger cash.
  }

  const accounts: ComputedAccountView[] = rawAccounts.map((acc) => {
    const id = acc._id.toString();
    const openingBalancePaise =
      Number.isInteger(acc.openingBalancePaise) && acc.openingBalancePaise !== 0
        ? acc.openingBalancePaise
        : toPaise(acc.openingBalance ?? 0);

    const txDelta = netByAccount.get(id) ?? 0;
    const basePaise = hasOpeningTx.has(id) ? 0 : openingBalancePaise;
    const currentBalancePaise = basePaise + txDelta;
    const reservedBalancePaise = Math.max(0, reservedByAccount.get(id) ?? 0);
    const availableBalancePaise = currentBalancePaise - reservedBalancePaise;

    const derivedType =
      acc.type ??
      (acc.kind === "wallet"
        ? "upi_wallet"
        : acc.kind === "cash"
          ? "cash"
          : "bank");

    return {
      _id: id,
      userId: acc.userId.toString(),
      type: derivedType,
      kind: acc.kind,
      name: acc.name,
      bankName: acc.bankName ?? null,
      last4: acc.last4 ?? null,
      openingBalancePaise,
      openingBalance: fromPaise(openingBalancePaise),
      currentBalancePaise,
      ledgerBalancePaise: currentBalancePaise,
      reservedBalancePaise,
      availableBalancePaise,
      availableBalance: fromPaise(availableBalancePaise),
      balance: fromPaise(currentBalancePaise),
      currency: acc.currency || "INR",
      isPrimary: Boolean(acc.isPrimary),
      isArchived: Boolean(acc.isArchived),
      verificationStatus: acc.verificationStatus ?? "unverified",
      source: acc.source ?? "manual",
      activityCount: activityByAccount.get(id) ?? 0,
      version: acc.version ?? 1,
    };
  });

  const balancesByCurrencyPaise: Record<string, number> = {};
  const reservedByCurrencyPaise: Record<string, number> = {};
  for (const acc of accounts) {
    if (acc.isArchived) continue;
    const cur = acc.currency.toUpperCase();
    balancesByCurrencyPaise[cur] =
      (balancesByCurrencyPaise[cur] ?? 0) + acc.currentBalancePaise;
    reservedByCurrencyPaise[cur] =
      (reservedByCurrencyPaise[cur] ?? 0) + (acc.reservedBalancePaise ?? 0);
  }

  const primaryCurrency = (
    accounts.find((a) => a.isPrimary)?.currency ||
    accounts[0]?.currency ||
    "INR"
  ).toUpperCase();

  const totalBalancePaise = balancesByCurrencyPaise[primaryCurrency] ?? 0;
  const totalReservedPaise = reservedByCurrencyPaise[primaryCurrency] ?? 0;
  const totalAvailableBalancePaise = totalBalancePaise - totalReservedPaise;
  if (totalAvailableBalancePaise + totalReservedPaise !== totalBalancePaise) {
    throw new Error("Balance invariant violated: availableBalance + goalReserved !== totalBalance");
  }

  const liabilities = rawLiabilities.map((l) => {
    const outstandingPaise =
      Number.isInteger(l.outstandingPaise) && l.outstandingPaise > 0
        ? l.outstandingPaise
        : toPaise(l.balance ?? 0);
    return {
      _id: l._id.toString(),
      userId: l.userId.toString(),
      type: l.type ?? "credit_card",
      name: l.name,
      outstandingPaise,
      balance: fromPaise(outstandingPaise),
      dueDate: l.dueDate ?? null,
      minDuePaise: l.minDuePaise ?? null,
      linkedAccountId: l.linkedAccountId?.toString() ?? null,
    };
  });

  const totalOutstandingPaise = liabilities.reduce(
    (sum, item) => sum + item.outstandingPaise,
    0,
  );
  const netWorthPaise = totalBalancePaise - totalOutstandingPaise;

  const balancesByCurrency: Record<string, number> = {};
  for (const [k, v] of Object.entries(balancesByCurrencyPaise)) {
    balancesByCurrency[k] = fromPaise(v);
  }

  return {
    accounts,
    totalBalancePaise,
    totalBalance: fromPaise(totalBalancePaise),
    totalLedgerBalancePaise: totalBalancePaise,
    totalReservedPaise,
    totalAvailableBalancePaise,
    totalAvailableBalance: fromPaise(totalAvailableBalancePaise),
    liabilities,
    totalOutstandingPaise,
    totalOutstanding: fromPaise(totalOutstandingPaise),
    netWorthPaise,
    netWorth: fromPaise(netWorthPaise),
    balancesByCurrency,
    balancesByCurrencyPaise,
  };
}

export async function getAccountBalanceSnapshot(
  userId: string,
  accountId: string,
): Promise<ComputedAccountView | null> {
  const summary = await computeAccountsSummary(userId, true);
  return summary.accounts.find((a) => a._id === accountId) ?? null;
}

export async function syncCachedAccountBalances(
  userId: string,
  accountIds?: string[],
  session?: ClientSession,
): Promise<void> {
  const summary = await computeAccountsSummary(userId, true);
  const idFilter = accountIds ? new Set(accountIds) : null;
  const targets = idFilter
    ? summary.accounts.filter((a) => idFilter.has(a._id))
    : summary.accounts;

  await Promise.all(
    targets.map((acc) =>
      FinancialAccountModel.updateOne(
        { _id: acc._id, userId, deletedAt: null },
        { $set: { balance: acc.balance } },
        session ? { session } : undefined,
      ).exec(),
    ),
  );
}
