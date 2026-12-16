import mongoose, { ClientSession, Types } from "mongoose";
import {
  FinancialAccountModel,
  SharedExpenseModel,
  SplitShareModel,
  TransactionModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import {
  fromPaise,
  getAccountBalanceSnapshot,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";
import {
  CreateSplitInput,
  ListSplitsQuery,
  SettleShareInput,
  UpdateSplitInput,
} from "../validators/split.validator";

function isReplicaSetUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("Transaction numbers are only allowed on a replica set") ||
    msg.includes("Sessions are not supported")
  );
}

interface NormalizedShare {
  participantName: string;
  amount: number;
  amountPaise: number;
  settledAmountPaise: number;
  direction: "receive" | "pay";
  settled: boolean;
  settledAt: Date | null;
}

function normalizeShares(
  totalAmount: number,
  splitMode: "equal" | "custom" | "percentage",
  rawShares: CreateSplitInput["shares"],
): NormalizedShare[] {
  const totalPaise = toPaise(totalAmount);
  if (totalPaise <= 0) {
    throw new ApiError(
      400,
      "totalAmount must be greater than 0",
      "INVALID_SPLIT_TOTAL",
    );
  }

  const seenNames = new Set<string>();
  for (const share of rawShares) {
    const key = share.participantName.trim().toLowerCase();
    if (seenNames.has(key)) {
      throw new ApiError(
        400,
        `Duplicate participant: ${share.participantName}`,
        "DUPLICATE_PARTICIPANT",
      );
    }
    seenNames.add(key);
  }

  if (splitMode === "equal") {
    const count = rawShares.length;
    const basePaise = Math.floor(totalPaise / count);
    let remainder = totalPaise - basePaise * count;

    return rawShares.map((share) => {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      const amtPaise = basePaise + extra;
      const settled = Boolean(share.settled);
      return {
        participantName: share.participantName,
        amount: fromPaise(amtPaise),
        amountPaise: amtPaise,
        settledAmountPaise: settled ? amtPaise : 0,
        direction: share.direction ?? "receive",
        settled,
        settledAt: settled ? new Date() : null,
      };
    });
  }

  if (splitMode === "percentage") {
    let pctSum = 0;
    const rawPaiseList: number[] = [];
    for (const share of rawShares) {
      const pct = share.percentage ?? 0;
      if (pct <= 0 || pct > 100) {
        throw new ApiError(
          400,
          `Invalid percentage for ${share.participantName}`,
          "INVALID_SPLIT_PERCENTAGE",
        );
      }
      pctSum += pct;
      rawPaiseList.push(Math.floor((totalPaise * pct) / 100));
    }

    if (pctSum > 100.01) {
      throw new ApiError(
        400,
        "Split percentages cannot exceed 100%",
        "SPLIT_PERCENTAGE_EXCEEDED",
      );
    }

    // Distribute integer paise remainder deterministically when percentages sum to 100%
    if (Math.abs(pctSum - 100) < 0.01) {
      let remainder = totalPaise - rawPaiseList.reduce((s, p) => s + p, 0);
      for (let i = 0; i < rawPaiseList.length && remainder > 0; i += 1) {
        rawPaiseList[i] += 1;
        remainder -= 1;
      }
    }

    return rawShares.map((share, idx) => {
      const amtPaise = rawPaiseList[idx];
      const settled = Boolean(share.settled);
      return {
        participantName: share.participantName,
        amount: fromPaise(amtPaise),
        amountPaise: amtPaise,
        settledAmountPaise: settled ? amtPaise : 0,
        direction: share.direction ?? "receive",
        settled,
        settledAt: settled ? new Date() : null,
      };
    });
  }

  // custom mode
  let sumPaise = 0;
  const normalized = rawShares.map((share) => {
    const amt = share.amount ?? 0;
    if (amt <= 0) {
      throw new ApiError(
        400,
        `Custom share amount must be > 0 for ${share.participantName}`,
        "INVALID_SPLIT_AMOUNT",
      );
    }
    const amtPaise = toPaise(amt);
    sumPaise += amtPaise;
    const settled = Boolean(share.settled);
    return {
      participantName: share.participantName,
      amount: fromPaise(amtPaise),
      amountPaise: amtPaise,
      settledAmountPaise: settled ? amtPaise : 0,
      direction: share.direction ?? "receive",
      settled,
      settledAt: settled ? new Date() : null,
    };
  });

  if (sumPaise > totalPaise) {
    throw new ApiError(
      400,
      "Sum of custom shares cannot exceed totalAmount",
      "SPLIT_SHARES_EXCEED_TOTAL",
    );
  }

  return normalized;
}

export async function listSplits(userId: string, query: ListSplitsQuery) {
  const userObjId = new Types.ObjectId(userId);
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const statusFilter = query.status ?? "all";
  const directionFilter = query.direction ?? "all";

  const expenses = await SharedExpenseModel.find({
    userId: userObjId,
    deletedAt: null,
  })
    .sort({ expenseDate: -1, createdAt: -1 })
    .lean()
    .exec();

  if (expenses.length === 0) {
    return {
      items: [],
      summary: {
        receiveTotal: 0,
        payableTotal: 0,
        netBalance: 0,
        unsettledCount: 0,
      },
      pagination: {
        page,
        limit,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    };
  }

  const expenseIds = expenses.map((e) => e._id);
  const allShares = await SplitShareModel.find({
    sharedExpenseId: { $in: expenseIds },
  })
    .sort({ createdAt: 1 })
    .lean()
    .exec();

  const sharesByExpense = new Map<string, typeof allShares>();
  const participantNetPaise = new Map<string, { name: string; receivePaise: number; payPaise: number }>();
  let receivePaise = 0;
  let payablePaise = 0;
  let unsettledCount = 0;

  for (const share of allShares) {
    const key = String(share.sharedExpenseId);
    const list = sharesByExpense.get(key) ?? [];
    list.push(share);
    sharesByExpense.set(key, list);

    const sharePaise =
      typeof share.amountPaise === "number" && share.amountPaise > 0
        ? share.amountPaise
        : toPaise(share.amount);
    const settledPaise =
      typeof share.settledAmountPaise === "number" && share.settledAmountPaise > 0
        ? share.settledAmountPaise
        : share.settled
          ? sharePaise
          : 0;
    const remainingPaise = Math.max(0, sharePaise - settledPaise);

    if (!share.settled && remainingPaise > 0) {
      unsettledCount += 1;
      if (share.direction === "receive") receivePaise += remainingPaise;
      else payablePaise += remainingPaise;

      const pKey = share.participantName.trim().toLowerCase();
      const entry = participantNetPaise.get(pKey) ?? {
        name: share.participantName,
        receivePaise: 0,
        payPaise: 0,
      };
      if (share.direction === "receive") entry.receivePaise += remainingPaise;
      else entry.payPaise += remainingPaise;
      participantNetPaise.set(pKey, entry);
    }
  }

  const hydrated = expenses
    .map((exp) => {
      const shares = sharesByExpense.get(String(exp._id)) ?? [];
      const allSettled =
        shares.length > 0 && shares.every((s) => Boolean(s.settled));
      return {
        ...exp,
        shares,
        isFullySettled: allSettled,
      };
    })
    .filter((exp) => {
      if (statusFilter === "settled" && !exp.isFullySettled) return false;
      if (statusFilter === "unsettled" && exp.isFullySettled) return false;
      if (
        directionFilter !== "all" &&
        !exp.shares.some((s) => s.direction === directionFilter)
      ) {
        return false;
      }
      return true;
    });

  const total = hydrated.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const items = hydrated.slice(start, start + limit);

  const participantBalances = Array.from(participantNetPaise.values()).map((p) => {
    const netPaise = p.receivePaise - p.payPaise;
    return {
      participantName: p.name,
      receivePaise: p.receivePaise,
      receive: fromPaise(p.receivePaise),
      payablePaise: p.payPaise,
      payable: fromPaise(p.payPaise),
      netPaise,
      net: fromPaise(netPaise),
    };
  });

  return {
    items,
    summary: {
      receiveTotal: fromPaise(receivePaise),
      receiveTotalPaise: receivePaise,
      payableTotal: fromPaise(payablePaise),
      payableTotalPaise: payablePaise,
      netBalance: fromPaise(receivePaise - payablePaise),
      netBalancePaise: receivePaise - payablePaise,
      unsettledCount,
      participantBalances,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getSplitById(userId: string, splitId: string) {
  const expense = await SharedExpenseModel.findOne({
    _id: new Types.ObjectId(splitId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!expense) {
    throw ApiError.notFound("Shared expense not found", "SPLIT_NOT_FOUND");
  }

  const shares = await SplitShareModel.find({
    sharedExpenseId: expense._id,
  })
    .sort({ createdAt: 1 })
    .lean()
    .exec();

  return {
    split: {
      ...expense,
      shares,
      isFullySettled:
        shares.length > 0 && shares.every((s) => Boolean(s.settled)),
    },
  };
}

export async function createSplit(userId: string, input: CreateSplitInput) {
  const userObjId = new Types.ObjectId(userId);
  const splitMode = input.splitMode ?? "equal";
  const currency = (input.currency || "INR").toUpperCase();
  const totalAmountPaise = toPaise(input.totalAmount);
  const expenseDate = input.expenseDate ? new Date(input.expenseDate) : new Date();

  if (input.idempotencyKey) {
    const existing = await SharedExpenseModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existing) {
      const shares = await SplitShareModel.find({ sharedExpenseId: existing._id })
        .sort({ createdAt: 1 })
        .lean()
        .exec();
      return {
        split: {
          ...existing,
          shares,
          isFullySettled: shares.length > 0 && shares.every((s) => Boolean(s.settled)),
        },
        replay: true,
      };
    }
  }

  const normalizedShares = normalizeShares(
    input.totalAmount,
    splitMode,
    input.shares,
  );

  // Optional ledger-backed payment if user explicitly paid from a Finora account
  let accountDoc: { _id: Types.ObjectId; currency?: string } | null = null;
  if (input.accountId) {
    accountDoc = await FinancialAccountModel.findOne({
      _id: new Types.ObjectId(input.accountId),
      userId: userObjId,
      deletedAt: null,
      isArchived: false,
    })
      .select("_id currency")
      .lean()
      .exec();
    if (!accountDoc) {
      throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
    }
    const accCur = (accountDoc.currency || "INR").toUpperCase();
    if (accCur !== currency) {
      throw new ApiError(
        400,
        `Split currency (${currency}) does not match account currency (${accCur})`,
        "CURRENCY_MISMATCH",
      );
    }
    const snapshot = await getAccountBalanceSnapshot(userId, input.accountId);
    const availablePaise =
      snapshot?.availableBalancePaise ?? snapshot?.currentBalancePaise ?? 0;
    if (totalAmountPaise > availablePaise) {
      throw new ApiError(
        400,
        "Insufficient available balance in selected account",
        "INSUFFICIENT_BALANCE",
      );
    }
  }

  const expense = await SharedExpenseModel.create({
    userId: userObjId,
    accountId: accountDoc ? accountDoc._id : null,
    title: input.title,
    totalAmount: fromPaise(totalAmountPaise),
    totalAmountPaise,
    currency,
    splitMode,
    expenseDate,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });

  const createdShares = await SplitShareModel.insertMany(
    normalizedShares.map((share) => ({
      sharedExpenseId: expense._id,
      participantName: share.participantName,
      amount: share.amount,
      amountPaise: share.amountPaise,
      settledAmountPaise: share.settledAmountPaise,
      direction: share.direction,
      settled: share.settled,
      settledAt: share.settledAt,
    })),
  );

  let paymentTx: unknown = null;
  if (accountDoc) {
    try {
      const tx = await TransactionModel.create({
        userId: userObjId,
        accountId: accountDoc._id,
        type: "expense",
        status: "posted",
        amountPaise: totalAmountPaise,
        amount: fromPaise(totalAmountPaise),
        currency,
        name: input.title,
        occurredAt: expenseDate,
        relatedEntityType: "split",
        relatedEntityId: expense._id,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      });
      paymentTx = tx;
      await SharedExpenseModel.updateOne(
        { _id: expense._id, userId: userObjId },
        { $set: { paymentTransactionId: tx._id } },
      ).exec();
      await syncCachedAccountBalances(userId, [input.accountId!]).catch(
        () => undefined,
      );
    } catch (err) {
      await SplitShareModel.deleteMany({ sharedExpenseId: expense._id })
        .exec()
        .catch(() => undefined);
      await SharedExpenseModel.updateOne(
        { _id: expense._id, userId: userObjId },
        { $set: { deletedAt: new Date() } },
      )
        .exec()
        .catch(() => undefined);
      throw err;
    }
  }

  return {
    split: {
      ...(typeof expense.toObject === "function" ? expense.toObject() : expense),
      ...(paymentTx && typeof paymentTx === "object" && "_id" in paymentTx
        ? { paymentTransactionId: (paymentTx as { _id: Types.ObjectId })._id }
        : {}),
      shares: createdShares,
      isFullySettled:
        createdShares.length > 0 &&
        createdShares.every((s) => Boolean(s.settled)),
    },
    ...(paymentTx ? { transaction: paymentTx } : {}),
  };
}

export async function updateSplit(
  userId: string,
  splitId: string,
  input: UpdateSplitInput,
) {
  const existing = await SharedExpenseModel.findOne({
    _id: new Types.ObjectId(splitId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Shared expense not found", "SPLIT_NOT_FOUND");
  }

  const nextTotal =
    input.totalAmount !== undefined
      ? fromPaise(toPaise(input.totalAmount))
      : existing.totalAmount;
  const nextMode = input.splitMode ?? existing.splitMode;

  if (input.title !== undefined) existing.title = input.title;
  if (input.totalAmount !== undefined) existing.totalAmount = nextTotal;
  if (input.splitMode !== undefined) existing.splitMode = nextMode;
  if (input.expenseDate !== undefined) {
    existing.expenseDate = new Date(input.expenseDate);
  }

  let shares;
  if (input.shares !== undefined) {
    const normalizedShares = normalizeShares(nextTotal, nextMode, input.shares);
    await SplitShareModel.deleteMany({ sharedExpenseId: existing._id }).exec();
    shares = await SplitShareModel.insertMany(
      normalizedShares.map((share) => ({
        sharedExpenseId: existing._id,
        participantName: share.participantName,
        amount: share.amount,
        direction: share.direction,
        settled: share.settled,
        settledAt: share.settledAt,
      })),
    );
  } else {
    shares = await SplitShareModel.find({
      sharedExpenseId: existing._id,
    })
      .sort({ createdAt: 1 })
      .lean()
      .exec();
  }

  await existing.save();

  return {
    split: {
      ...existing.toObject(),
      shares,
      isFullySettled:
        shares.length > 0 && shares.every((s) => Boolean(s.settled)),
    },
  };
}

export async function settleSplitShare(
  userId: string,
  splitId: string,
  shareId: string,
  input: SettleShareInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const expense = await SharedExpenseModel.findOne({
    _id: new Types.ObjectId(splitId),
    userId: userObjId,
    deletedAt: null,
  })
    .select("_id title currency")
    .lean()
    .exec();

  if (!expense) {
    throw ApiError.notFound("Shared expense not found", "SPLIT_NOT_FOUND");
  }

  const shareObjId = new Types.ObjectId(shareId);
  const existingShare = await SplitShareModel.findOne({
    _id: shareObjId,
    sharedExpenseId: expense._id,
  }).exec();

  if (!existingShare) {
    throw ApiError.notFound("Split share not found", "SPLIT_SHARE_NOT_FOUND");
  }

  const targetSettled = input.settled ?? true;
  const shareCurrency = (
    (expense as { currency?: string }).currency || "INR"
  ).toUpperCase();

  // Reversal / unsettle flow
  if (!targetSettled) {
    let reversalTx: unknown = null;
    if (existingShare.settlementTransactionId) {
      const origTx = await TransactionModel.findOne({
        _id: existingShare.settlementTransactionId,
        userId: userObjId,
        deletedAt: null,
      })
        .lean()
        .exec();

      if (origTx && origTx.accountId) {
        const origPaise =
          typeof origTx.amountPaise === "number" && origTx.amountPaise > 0
            ? origTx.amountPaise
            : toPaise(origTx.amount);
        const isOrigCredit = origTx.type === "split_settlement_in";
        reversalTx = await TransactionModel.create({
          userId: userObjId,
          accountId: origTx.accountId,
          fromAccountId: isOrigCredit ? origTx.accountId : null,
          toAccountId: isOrigCredit ? null : origTx.accountId,
          type: "reversal",
          status: "posted",
          amountPaise: origPaise,
          amount: fromPaise(origPaise),
          currency: origTx.currency || shareCurrency,
          name: `Settlement reversal: ${existingShare.participantName}`,
          occurredAt: new Date(),
          reversalOfTransactionId: origTx._id,
          relatedEntityType: "split",
          relatedEntityId: expense._id,
        });
        await syncCachedAccountBalances(userId, [
          origTx.accountId.toString(),
        ]).catch(() => undefined);
      }
    }

    const resetShare = await SplitShareModel.findOneAndUpdate(
      { _id: shareObjId, sharedExpenseId: expense._id },
      {
        $set: {
          settled: false,
          settledAmountPaise: 0,
          settledAt: null,
          settlementIdempotencyKey: null,
        },
      },
      { new: true },
    )
      .lean()
      .exec();

    return { share: resetShare, ...(reversalTx ? { reversalTransaction: reversalTx } : {}) };
  }

  // Settlement flow (full or partial)
  const effectiveKey = input.idempotencyKey?.trim() || null;
  if (effectiveKey && existingShare.settlementIdempotencyKey === effectiveKey) {
    return { share: existingShare.toObject ? existingShare.toObject() : existingShare, replay: true };
  }

  const sharePaise =
    typeof existingShare.amountPaise === "number" && existingShare.amountPaise > 0
      ? existingShare.amountPaise
      : toPaise(existingShare.amount);
  const alreadySettledPaise =
    typeof existingShare.settledAmountPaise === "number" &&
    existingShare.settledAmountPaise > 0
      ? existingShare.settledAmountPaise
      : existingShare.settled
        ? sharePaise
        : 0;
  const remainingPaise = Math.max(0, sharePaise - alreadySettledPaise);

  if (remainingPaise <= 0) {
    throw new ApiError(409, "Split share is already settled", "SHARE_ALREADY_SETTLED");
  }

  const settlePaise =
    input.amount !== undefined ? toPaise(input.amount) : remainingPaise;
  if (!Number.isSafeInteger(settlePaise) || settlePaise <= 0) {
    throw new ApiError(400, "Settlement amount must be greater than 0", "VALIDATION_ERROR");
  }
  if (settlePaise > remainingPaise) {
    throw new ApiError(
      400,
      "Settlement amount exceeds remaining share obligation",
      "OVER_SETTLEMENT",
    );
  }

  const settledAt = input.settledAt ? new Date(input.settledAt) : new Date();
  const nextSettledPaise = alreadySettledPaise + settlePaise;
  const isNowFullySettled = nextSettledPaise >= sharePaise;

  // External settlement (no Finora account specified)
  if (!input.accountId) {
    const share = await SplitShareModel.findOneAndUpdate(
      {
        _id: shareObjId,
        sharedExpenseId: expense._id,
        settledAmountPaise: { $lte: sharePaise - settlePaise },
      },
      {
        $inc: { settledAmountPaise: settlePaise },
        $set: {
          settled: isNowFullySettled,
          settledAt: isNowFullySettled ? settledAt : null,
          ...(effectiveKey ? { settlementIdempotencyKey: effectiveKey } : {}),
        },
      },
      { new: true },
    )
      .lean()
      .exec();

    if (!share) {
      throw new ApiError(
        409,
        "Split share was modified concurrently or over-settled",
        "CONCURRENT_MODIFICATION",
      );
    }
    return { share, replay: false };
  }

  // Ledger-backed settlement using a Finora account
  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id currency")
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const accCur = (account.currency || "INR").toUpperCase();
  if (accCur !== shareCurrency) {
    throw new ApiError(
      400,
      `Settlement currency (${shareCurrency}) does not match account currency (${accCur})`,
      "CURRENCY_MISMATCH",
    );
  }

  if (existingShare.direction === "pay") {
    const snapshot = await getAccountBalanceSnapshot(userId, input.accountId);
    const availablePaise =
      snapshot?.availableBalancePaise ?? snapshot?.currentBalancePaise ?? 0;
    if (settlePaise > availablePaise) {
      throw new ApiError(
        400,
        "Insufficient available balance in selected account",
        "INSUFFICIENT_BALANCE",
      );
    }
  }

  const runAtomicSettlement = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let updatedShare: unknown = null;
    let createdTxId: Types.ObjectId | null = null;

    try {
      updatedShare = await SplitShareModel.findOneAndUpdate(
        {
          _id: shareObjId,
          sharedExpenseId: expense._id,
          settledAmountPaise: { $lte: sharePaise - settlePaise },
        },
        {
          $inc: { settledAmountPaise: settlePaise },
          $set: {
            settled: isNowFullySettled,
            settledAt: isNowFullySettled ? settledAt : null,
            settlementAccountId: account._id,
            ...(effectiveKey ? { settlementIdempotencyKey: effectiveKey } : {}),
          },
        },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      if (!updatedShare) {
        throw new ApiError(
          409,
          "Split share was modified concurrently or over-settled",
          "CONCURRENT_MODIFICATION",
        );
      }

      const txType =
        existingShare.direction === "pay"
          ? "split_settlement_out"
          : "split_settlement_in";
      const txPayload = {
        userId: userObjId,
        accountId: account._id,
        type: txType as "split_settlement_out" | "split_settlement_in",
        status: "posted" as const,
        amountPaise: settlePaise,
        amount: fromPaise(settlePaise),
        currency: shareCurrency,
        name: `Split settlement (${existingShare.participantName}): ${expense.title}`,
        occurredAt: settledAt,
        note: input.note ?? null,
        relatedEntityType: "split" as const,
        relatedEntityId: expense._id,
        ...(effectiveKey ? { idempotencyKey: effectiveKey } : {}),
      };
      const txRaw = session
        ? await TransactionModel.create([txPayload], opt)
        : await TransactionModel.create(txPayload);
      const tx = Array.isArray(txRaw) ? txRaw[0] : txRaw;
      createdTxId = tx._id as Types.ObjectId;

      const finalShare = await SplitShareModel.findOneAndUpdate(
        { _id: shareObjId, sharedExpenseId: expense._id },
        { $set: { settlementTransactionId: tx._id } },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      return { share: finalShare ?? updatedShare, transaction: tx };
    } catch (err) {
      if (!session) {
        if (createdTxId) {
          await TransactionModel.updateOne(
            { _id: createdTxId, userId: userObjId },
            { $set: { status: "voided", deletedAt: new Date() } },
          )
            .exec()
            .catch(() => undefined);
        }
        if (updatedShare) {
          await SplitShareModel.updateOne(
            { _id: shareObjId, sharedExpenseId: expense._id },
            {
              $set: {
                settled: existingShare.settled,
                settledAmountPaise: alreadySettledPaise,
                settledAt: existingShare.settledAt ?? null,
                settlementIdempotencyKey:
                  existingShare.settlementIdempotencyKey ?? null,
              },
            },
          )
            .exec()
            .catch(() => undefined);
        }
      }
      throw err;
    }
  };

  let result: { share: unknown; transaction: unknown };
  const session = await mongoose.startSession();
  try {
    let txRes: typeof result | undefined;
    await session.withTransaction(async () => {
      txRes = await runAtomicSettlement(session);
    });
    if (!txRes) {
      throw new ApiError(500, "Split settlement failed", "INTERNAL_SERVER_ERROR");
    }
    result = txRes;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicSettlement(undefined);
    } else {
      throw sessionErr;
    }
  } finally {
    await session.endSession();
  }

  await syncCachedAccountBalances(userId, [input.accountId]).catch(
    () => undefined,
  );
  return { ...result, replay: false };
}

export async function deleteSplit(userId: string, splitId: string) {
  const deleted = await SharedExpenseModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(splitId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Shared expense not found", "SPLIT_NOT_FOUND");
  }

  return { deletedId: splitId };
}
