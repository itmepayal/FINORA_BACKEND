import {
  FinancialAccountModel,
  TransactionCategoryModel,
  TransactionModel,
  UserStreakModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { toDateKey } from "./streak.service";
import {
  CreateAccountInput,
  TransferAccountInput,
  UpdateAccountInput,
} from "../validators/account.validator";

import {
  computeAccountsSummary,
  fromPaise,
  getAccountBalanceSnapshot,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function listAccounts(userId: string, includeArchived = false) {
  return computeAccountsSummary(userId, includeArchived);
}

export async function createAccount(userId: string, input: CreateAccountInput) {
  if (input.isPrimary) {
    await FinancialAccountModel.updateMany(
      { userId, isPrimary: true, deletedAt: null },
      { $set: { isPrimary: false } },
    ).exec();
  }

  const openingBalancePaise = toPaise(input.openingBalance ?? input.balance ?? 0);
  if (openingBalancePaise < 0) {
    throw ApiError.badRequest("Opening balance cannot be negative");
  }
  const initialBalance = fromPaise(openingBalancePaise);
  const account = await FinancialAccountModel.create({
    userId,
    name: input.name,
    kind: input.kind,
    openingBalancePaise,
    openingBalance: initialBalance,
    balance: initialBalance,
    currency: input.currency,
    isPrimary: input.isPrimary,
    icon: input.icon,
  });

  if (openingBalancePaise > 0) {
    try {
      const existingOpeningTx = await TransactionModel.findOne({
        userId,
        accountId: account._id,
        type: "opening_balance",
        deletedAt: null,
      }).exec();

      if (!existingOpeningTx) {
        await TransactionModel.create({
          userId,
          accountId: account._id,
          type: "opening_balance",
          status: "posted",
          amountPaise: openingBalancePaise,
          amount: initialBalance,
          currency: account.currency,
          name: `Opening balance: ${account.name}`,
          occurredAt: account.createdAt ?? new Date(),
          relatedEntityType: "account",
          relatedEntityId: account._id,
        });
      }
    } catch (error) {
      await FinancialAccountModel.deleteOne({ _id: account._id }).exec();
      throw error;
    }
  }

  return { account };
}

export async function updateAccount(
  userId: string,
  accountId: string,
  input: UpdateAccountInput,
) {
  const existing = await FinancialAccountModel.findOne({
    _id: accountId,
    userId,
    deletedAt: null,
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }

  if (input.isPrimary === true && !existing.isPrimary) {
    await FinancialAccountModel.updateMany(
      { userId, _id: { $ne: accountId }, isPrimary: true, deletedAt: null },
      { $set: { isPrimary: false } },
    ).exec();
  }

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.kind !== undefined) updates.kind = input.kind;
  if (input.currency !== undefined) updates.currency = input.currency;
  if (input.isPrimary !== undefined) updates.isPrimary = input.isPrimary;
  if (input.icon !== undefined) updates.icon = input.icon;
  if (input.isArchived !== undefined) updates.isArchived = input.isArchived;

  if (input.balance !== undefined) {
    const targetPaise = toPaise(input.balance);
    const snapshot = await getAccountBalanceSnapshot(userId, accountId);
    const currentPaise = snapshot?.ledgerBalancePaise ?? 0;
    const deltaPaise = targetPaise - currentPaise;

    if (deltaPaise !== 0) {
      const absPaise = Math.abs(deltaPaise);
      const reasonPrefix = input.reason?.trim() ? `${input.reason.trim()} · ` : "";
      await TransactionModel.create({
        userId,
        accountId: existing._id,
        fromAccountId: deltaPaise < 0 ? existing._id : null,
        toAccountId: deltaPaise > 0 ? existing._id : null,
        type: "adjustment",
        status: "posted",
        amountPaise: absPaise,
        amount: fromPaise(absPaise),
        currency: input.currency ?? existing.currency,
        name: `Balance adjustment: ${existing.name}`,
        occurredAt: new Date(),
        relatedEntityType: "account",
        relatedEntityId: existing._id,
        note: `${reasonPrefix}Adjusted from ${fromPaise(currentPaise)} to ${fromPaise(targetPaise)}`,
      });
    }
    updates.balance = fromPaise(targetPaise);
  }

  const account = await FinancialAccountModel.findOneAndUpdate(
    { _id: accountId, userId, deletedAt: null },
    { $set: updates, $inc: { version: 1 } },
    { new: true, runValidators: true },
  ).exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }

  return { account };
}

export async function deleteAccount(userId: string, accountId: string) {
  const account = await FinancialAccountModel.findOneAndUpdate(
    { _id: accountId, userId, deletedAt: null },
    {
      $set: { deletedAt: new Date(), isPrimary: false, isArchived: true },
      $inc: { version: 1 },
    },
    { new: true },
  ).exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
}

async function resolveTransferCategoryId(userId: string): Promise<string> {
  const existing = await TransactionCategoryModel.findOne({
    $or: [{ userId: null }, { userId }],
    kind: { $in: ["transfer", "all"] },
  })
    .sort({ userId: 1 })
    .exec();

  if (existing) {
    return existing._id.toString();
  }

  const created = await TransactionCategoryModel.findOneAndUpdate(
    { userId: null, name: "Transfer" },
    {
      $setOnInsert: {
        userId: null,
        name: "Transfer",
        icon: "arrow-left-right",
        kind: "transfer",
      },
    },
    { upsert: true, new: true },
  ).exec();

  return created._id.toString();
}

export async function transferBetweenAccounts(
  userId: string,
  input: TransferAccountInput,
) {
  if (input.idempotencyKey) {
    const existingTx = await TransactionModel.findOne({
      userId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    }).exec();
    if (existingTx) {
      const [fromAccount, toAccount] = await Promise.all([
        FinancialAccountModel.findById(existingTx.accountId).exec(),
        FinancialAccountModel.findById(existingTx.toAccountId).exec(),
      ]);
      return { transaction: existingTx, fromAccount, toAccount };
    }
  }

  const [fromAccount, toAccount] = await Promise.all([
    FinancialAccountModel.findOne({
      _id: input.fromAccountId,
      userId,
      deletedAt: null,
      isArchived: false,
    }).exec(),
    FinancialAccountModel.findOne({
      _id: input.toAccountId,
      userId,
      deletedAt: null,
      isArchived: false,
    }).exec(),
  ]);

  if (!fromAccount) {
    throw ApiError.notFound("Source account not found", "ACCOUNT_NOT_FOUND");
  }
  if (!toAccount) {
    throw ApiError.notFound(
      "Destination account not found",
      "ACCOUNT_NOT_FOUND",
    );
  }

  const amountPaise = toPaise(input.amount);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new ApiError(400, "Transfer amount must be greater than 0", "VALIDATION_ERROR");
  }
  const amount = fromPaise(amountPaise);

  if (fromAccount.currency !== toAccount.currency) {
    throw new ApiError(
      400,
      `Cross-currency transfer (${fromAccount.currency} -> ${toAccount.currency}) is not supported without a conversion rate`,
      "CURRENCY_MISMATCH",
    );
  }

  const snapshot = await getAccountBalanceSnapshot(
    userId,
    fromAccount._id.toString(),
  );
  const availablePaise = snapshot?.availableBalancePaise ?? 0;
  if (amountPaise > availablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in source account",
      "INSUFFICIENT_BALANCE",
    );
  }

  const categoryId = await resolveTransferCategoryId(userId);
  const transaction = await TransactionModel.create({
    userId,
    accountId: fromAccount._id,
    fromAccountId: fromAccount._id,
    toAccountId: toAccount._id,
    categoryId,
    type: "transfer",
    status: "posted",
    amountPaise,
    amount,
    currency: fromAccount.currency,
    name: input.note || `Transfer: ${fromAccount.name} -> ${toAccount.name}`,
    occurredAt: input.occurredAt ?? new Date(),
    note: input.note ?? null,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });

  await syncCachedAccountBalances(userId, [
    fromAccount._id.toString(),
    toAccount._id.toString(),
  ]);

  const [updatedFrom, updatedTo] = await Promise.all([
    FinancialAccountModel.findOneAndUpdate(
      { _id: fromAccount._id, userId, deletedAt: null },
      { $inc: { version: 1 } },
      { new: true },
    ).exec(),
    FinancialAccountModel.findOneAndUpdate(
      { _id: toAccount._id, userId, deletedAt: null },
      { $inc: { version: 1 } },
      { new: true },
    ).exec(),
  ]);

  const todayKey = toDateKey(new Date());
  await UserStreakModel.findOneAndUpdate(
    { userId },
    {
      $addToSet: { activeDates: todayKey },
      $set: { lastActivityDate: todayKey },
    },
    { upsert: true },
  ).exec();

  return {
    transaction,
    fromAccount: updatedFrom,
    toAccount: updatedTo,
  };
}
