import { Types } from "mongoose";
import {
  FinancialAccountModel,
  TransactionCategoryModel,
  TransactionModel,
  UserStreakModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import {
  buildPaginationMeta,
  parsePaginationParams,
} from "../utils/pagination";
import {
  fromPaise,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";
import { toDateKey } from "./streak.service";
import {
  CreateTransactionInput,
  UpdateTransactionInput,
} from "../validators/transaction.validator";

const PROTECTED_SYSTEM_LEDGER_TYPES = new Set([
  "opening_balance",
  "adjustment",
  "reversal",
  "goal_transfer_in",
  "goal_transfer_out",
  "goal_allocation",
  "goal_release",
  "liability_payment",
  "investment_purchase",
  "investment_sale",
  "loan_disbursement",
  "loan_principal",
  "loan_interest",
  "split_settlement_out",
  "split_settlement_in",
]);

function assertEditableUserTransaction(type: string, action: "edit" | "delete") {
  if (PROTECTED_SYSTEM_LEDGER_TYPES.has(type)) {
    throw ApiError.forbidden(
      `System-generated ledger entries (${type}) cannot be ${action === "edit" ? "edited" : "deleted"}`,
      "SYSTEM_LEDGER_READONLY",
    );
  }
}

function collectAccountIds(
  ...ids: Array<Types.ObjectId | string | null | undefined>
): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    if (id) out.add(id.toString());
  }
  return Array.from(out);
}

async function validateOwnedAccount(userId: string, accountId?: string | null) {
  if (!accountId) return null;
  const acc = await FinancialAccountModel.findOne({
    _id: accountId,
    userId,
    deletedAt: null,
  }).exec();
  if (!acc) {
    throw ApiError.notFound("Financial account not found", "ACCOUNT_NOT_FOUND");
  }
  return acc;
}

async function validateAccessibleCategory(
  userId: string,
  categoryId: string,
  txType?: "income" | "expense" | "transfer",
) {
  const cat = await TransactionCategoryModel.findOne({
    _id: categoryId,
    $or: [{ userId: null }, { userId }],
  }).exec();
  if (!cat) {
    throw ApiError.notFound(
      "Transaction category not found",
      "CATEGORY_NOT_FOUND",
    );
  }
  if (
    txType &&
    txType !== "transfer" &&
    cat.kind !== "all" &&
    cat.kind !== txType
  ) {
    throw ApiError.badRequest(
      `Category "${cat.name}" cannot be used for ${txType} transactions`,
    );
  }
  return cat;
}

export async function listTransactions(
  userId: string,
  query: Record<string, unknown>,
) {
  const { page, limit, skip } = parsePaginationParams(query);
  const filter: Record<string, unknown> = { userId, deletedAt: null };

  if (typeof query.type === "string") filter.type = query.type;
  if (typeof query.categoryId === "string")
    filter.categoryId = query.categoryId;
  if (typeof query.accountId === "string") filter.accountId = query.accountId;

  if (query.startDate || query.endDate) {
    const occurredAt: Record<string, Date> = {};
    if (query.startDate) occurredAt.$gte = new Date(String(query.startDate));
    if (query.endDate) occurredAt.$lte = new Date(String(query.endDate));
    filter.occurredAt = occurredAt;
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const escaped = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [{ name: regex }, { note: regex }];
  }

  const sortDir = query.sortOrder === "asc" ? 1 : -1;

  const [items, total] = await Promise.all([
    TransactionModel.find(filter)
      .sort({ occurredAt: sortDir, _id: sortDir })
      .skip(skip)
      .limit(limit)
      .populate("categoryId", "name icon kind")
      .populate("accountId", "name kind icon")
      .exec(),
    TransactionModel.countDocuments(filter).exec(),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getTransactionById(
  userId: string,
  transactionId: string,
) {
  const transaction = await TransactionModel.findOne({
    _id: transactionId,
    userId,
    deletedAt: null,
  })
    .populate("categoryId", "name icon kind")
    .populate("accountId", "name kind icon")
    .exec();

  if (!transaction) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  return { transaction };
}

export async function createTransaction(
  userId: string,
  input: CreateTransactionInput,
) {
  if (input.idempotencyKey) {
    const existing = await TransactionModel.findOne({
      userId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    }).exec();
    if (existing) {
      return { transaction: existing };
    }
  }

  if (
    input.type === "transfer" &&
    input.accountId &&
    input.toAccountId &&
    input.accountId === input.toAccountId
  ) {
    throw new ApiError(
      400,
      "Source and destination accounts must be different",
      "VALIDATION_ERROR",
    );
  }

  await Promise.all([
    validateAccessibleCategory(userId, input.categoryId, input.type),
    validateOwnedAccount(userId, input.accountId),
    validateOwnedAccount(userId, input.toAccountId),
  ]);

  const amountPaise = toPaise(input.amount);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new ApiError(
      400,
      "Transaction amount must be greater than 0",
      "VALIDATION_ERROR",
    );
  }
  const amount = fromPaise(amountPaise);
  const fromAccountId =
    input.type === "transfer" ? (input.accountId ?? null) : null;

  const transaction = await TransactionModel.create({
    userId,
    accountId: input.accountId ?? null,
    fromAccountId,
    toAccountId: input.toAccountId ?? null,
    categoryId: input.categoryId,
    type: input.type,
    status: "posted",
    amountPaise,
    amount,
    currency: input.currency,
    name: input.name,
    occurredAt: input.occurredAt,
    paymentMethod: input.paymentMethod ?? null,
    note: input.note ?? null,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });

  const affectedIds = collectAccountIds(
    transaction.accountId,
    transaction.fromAccountId,
    transaction.toAccountId,
  );
  if (affectedIds.length > 0) {
    await syncCachedAccountBalances(userId, affectedIds);
  }

  const todayKey = toDateKey(new Date());
  await UserStreakModel.findOneAndUpdate(
    { userId },
    {
      $addToSet: { activeDates: todayKey },
      $set: { lastActivityDate: todayKey },
    },
    { upsert: true },
  ).exec();

  return { transaction };
}

export async function updateTransaction(
  userId: string,
  transactionId: string,
  input: UpdateTransactionInput,
) {
  const existing = await TransactionModel.findOne({
    _id: transactionId,
    userId,
    deletedAt: null,
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  assertEditableUserTransaction(existing.type, "edit");

  const nextType = input.type ?? existing.type;
  const categoryTxType =
    nextType === "income" || nextType === "expense" || nextType === "transfer"
      ? nextType
      : undefined;

  await Promise.all([
    input.categoryId
      ? validateAccessibleCategory(userId, input.categoryId, categoryTxType)
      : Promise.resolve(null),
    input.accountId !== undefined
      ? validateOwnedAccount(userId, input.accountId)
      : Promise.resolve(null),
    input.toAccountId !== undefined
      ? validateOwnedAccount(userId, input.toAccountId)
      : Promise.resolve(null),
  ]);

  const updates: Record<string, unknown> = {};
  if (input.accountId !== undefined) updates.accountId = input.accountId;
  if (input.toAccountId !== undefined) updates.toAccountId = input.toAccountId;
  if (input.categoryId !== undefined) updates.categoryId = input.categoryId;
  if (input.type !== undefined) updates.type = input.type;
  if (input.amount !== undefined) {
    const nextPaise = toPaise(input.amount);
    if (!Number.isSafeInteger(nextPaise) || nextPaise <= 0) {
      throw new ApiError(
        400,
        "Transaction amount must be greater than 0",
        "VALIDATION_ERROR",
      );
    }
    updates.amountPaise = nextPaise;
    updates.amount = fromPaise(nextPaise);
  }
  if (nextType === "transfer") {
    const nextSource =
      input.accountId !== undefined ? input.accountId : existing.accountId;
    updates.fromAccountId = nextSource ?? null;
  } else if (input.type !== undefined) {
    updates.fromAccountId = null;
  }
  if (input.currency !== undefined) updates.currency = input.currency;
  if (input.name !== undefined) updates.name = input.name;
  if (input.occurredAt !== undefined) updates.occurredAt = input.occurredAt;
  if (input.paymentMethod !== undefined)
    updates.paymentMethod = input.paymentMethod;
  if (input.note !== undefined) updates.note = input.note;

  const updated = await TransactionModel.findOneAndUpdate(
    { _id: transactionId, userId, deletedAt: null },
    { $set: updates },
    { new: true, runValidators: true },
  ).exec();

  if (!updated) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  const affectedIds = collectAccountIds(
    existing.accountId,
    existing.fromAccountId,
    existing.toAccountId,
    updated.accountId,
    updated.fromAccountId,
    updated.toAccountId,
  );
  if (affectedIds.length > 0) {
    await syncCachedAccountBalances(userId, affectedIds);
  }

  return { transaction: updated };
}

export async function deleteTransaction(userId: string, transactionId: string) {
  const target = await TransactionModel.findOne({
    _id: transactionId,
    userId,
    deletedAt: null,
  }).exec();

  if (!target) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  assertEditableUserTransaction(target.type, "delete");

  const existing = await TransactionModel.findOneAndUpdate(
    { _id: transactionId, userId, deletedAt: null },
    { $set: { deletedAt: new Date(), status: "voided" } },
    { new: true },
  ).exec();

  if (!existing) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  const affectedIds = collectAccountIds(
    existing.accountId,
    existing.fromAccountId,
    existing.toAccountId,
  );
  if (affectedIds.length > 0) {
    await syncCachedAccountBalances(userId, affectedIds);
  }
}

export async function getTransactionSummary(
  userId: string,
  startDate?: Date,
  endDate?: Date,
) {
  const match: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    deletedAt: null,
    status: { $nin: ["pending", "voided"] },
  };
  if (startDate || endDate) {
    const occurredAt: Record<string, Date> = {};
    if (startDate) occurredAt.$gte = startDate;
    if (endDate) occurredAt.$lte = endDate;
    match.occurredAt = occurredAt;
  }

  const paiseSumExpr = {
    $sum: {
      $cond: [
        { $gt: ["$amountPaise", 0] },
        "$amountPaise",
        { $round: [{ $multiply: ["$amount", 100] }, 0] },
      ],
    },
  };

  const [totalsByType, categoryBreakdown] = await Promise.all([
    TransactionModel.aggregate<{
      _id: string;
      totalPaise?: number;
      total?: number;
      count: number;
    }>([
      { $match: match },
      {
        $group: { _id: "$type", totalPaise: paiseSumExpr, count: { $sum: 1 } },
      },
    ]).exec(),
    TransactionModel.aggregate<{
      _id: Types.ObjectId;
      totalPaise?: number;
      total?: number;
      count: number;
    }>([
      { $match: { ...match, type: "expense" } },
      {
        $group: {
          _id: "$categoryId",
          totalPaise: paiseSumExpr,
          count: { $sum: 1 },
        },
      },
      { $sort: { totalPaise: -1 } },
      { $limit: 10 },
    ]).exec(),
  ]);

  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  let totalTransferPaise = 0;
  let transactionCount = 0;

  for (const row of totalsByType) {
    transactionCount += row.count;
    const paise =
      typeof row.totalPaise === "number"
        ? Math.round(row.totalPaise)
        : toPaise(row.total ?? 0);
    if (row._id === "income" || row._id === "refund") totalIncomePaise += paise;
    else if (row._id === "expense") totalExpensePaise += paise;
    else if (row._id === "transfer") totalTransferPaise += paise;
  }

  const categoryIds = categoryBreakdown.map((c) => c._id).filter(Boolean);
  const categories = categoryIds.length
    ? await TransactionCategoryModel.find({ _id: { $in: categoryIds } })
        .select("name icon")
        .lean()
        .exec()
    : [];
  const categoryMap = new Map(categories.map((c) => [c._id.toString(), c]));

  return {
    totalIncome: fromPaise(totalIncomePaise),
    totalExpense: fromPaise(totalExpensePaise),
    totalTransfer: fromPaise(totalTransferPaise),
    netCashflow: fromPaise(totalIncomePaise - totalExpensePaise),
    totalIncomePaise,
    totalExpensePaise,
    totalTransferPaise,
    netCashflowPaise: totalIncomePaise - totalExpensePaise,
    transactionCount,
    expenseByCategory: categoryBreakdown
      .filter((row) => row._id != null)
      .map((row) => {
        const cat = categoryMap.get(row._id.toString());
        const totalPaise =
          typeof row.totalPaise === "number"
            ? Math.round(row.totalPaise)
            : toPaise(row.total ?? 0);
        return {
          categoryId: row._id.toString(),
          name: cat?.name ?? "Other",
          icon: cat?.icon ?? "circle-help",
          total: fromPaise(totalPaise),
          totalPaise,
          count: row.count,
        };
      }),
  };
}
