import crypto from "crypto";
import mongoose, { ClientSession } from "mongoose";
import {
  AuditLogModel,
  FinancialAccountModel,
  LiabilityModel,
  TransactionCategoryModel,
  TransactionModel,
  UserStreakModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import {
  computeAccountsSummary,
  fromPaise,
  getAccountBalanceSnapshot,
  toPaise,
} from "./accountBalance.service";
import { toDateKey } from "./streak.service";
import type { CreateTransferInput } from "../validators/transfer.validator";

function computeTransferRequestHash(input: {
  fromAccountId: string;
  toAccountId: string;
  amountPaise: number;
  note?: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        fromAccountId: input.fromAccountId,
        toAccountId: input.toAccountId,
        amountPaise: input.amountPaise,
        note: input.note?.trim() || "",
      }),
    )
    .digest("hex");
}

async function resolveTransferCategoryId(userId: string): Promise<string> {
  const existing = await TransactionCategoryModel.findOne({
    $or: [{ userId: null }, { userId }],
    kind: { $in: ["transfer", "all"] },
  })
    .sort({ userId: 1 })
    .exec();

  if (existing) return existing._id.toString();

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

function isReplicaSetUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Transaction numbers are only allowed on a replica set") ||
    msg.includes("sessions are not supported")
  );
}

export async function executeTransfer(
  userId: string,
  idempotencyKey: string,
  input: CreateTransferInput,
) {
  if (
    !idempotencyKey ||
    idempotencyKey.trim().length === 0 ||
    idempotencyKey.trim().length > 64
  ) {
    throw new ApiError(
      400,
      "Idempotency-Key header is required.",
      "VALIDATION_ERROR",
    );
  }
  const cleanKey = idempotencyKey.trim();

  if (input.fromAccountId === input.toAccountId) {
    throw new ApiError(
      400,
      "Source and destination accounts must be different",
      "SAME_ACCOUNT",
    );
  }

  const amountPaise = toPaise(input.amount);
  const amount = fromPaise(amountPaise);
  const requestHash = computeTransferRequestHash({
    fromAccountId: input.fromAccountId,
    toAccountId: input.toAccountId,
    amountPaise,
    note: input.note,
  });

  const existingTx = await TransactionModel.findOne({
    userId,
    idempotencyKey: cleanKey,
    deletedAt: null,
  }).exec();
  if (existingTx) {
    if (existingTx.requestHash && existingTx.requestHash !== requestHash) {
      throw new ApiError(
        409,
        "Idempotency-Key already used with a different transfer payload",
        "IDEMPOTENCY_KEY_REUSED",
      );
    }
    const summary = await computeAccountsSummary(userId);
    const fromView = summary.accounts.find(
      (a) => a._id === input.fromAccountId,
    );
    const toAsset = summary.accounts.find((a) => a._id === input.toAccountId);
    const toLiab = summary.liabilities.find((l) => l._id === input.toAccountId);
    return {
      replay: true,
      transfer: existingTx,
      accounts: [
        { id: input.fromAccountId, balance: fromView?.balance ?? 0 },
        {
          id: input.toAccountId,
          balance: toAsset?.balance ?? toLiab?.balance ?? 0,
        },
      ],
      summary: {
        totalBalance: summary.totalBalance,
        totalBalancePaise: summary.totalBalancePaise,
      },
    };
  }

  const [fromAccount, toAssetAccount, toLiability] = await Promise.all([
    FinancialAccountModel.findOne({
      _id: input.fromAccountId,
      userId,
      deletedAt: null,
    }).exec(),
    FinancialAccountModel.findOne({
      _id: input.toAccountId,
      userId,
      deletedAt: null,
    }).exec(),
    LiabilityModel.findOne({
      _id: input.toAccountId,
      userId,
      deletedAt: null,
    }).exec(),
  ]);

  if (!fromAccount) {
    throw ApiError.notFound("Source account not found", "ACCOUNT_NOT_FOUND");
  }
  if (fromAccount.isArchived) {
    throw new ApiError(400, "Source account is archived", "ACCOUNT_ARCHIVED");
  }

  if (!toAssetAccount && !toLiability) {
    throw ApiError.notFound(
      "Destination account not found",
      "ACCOUNT_NOT_FOUND",
    );
  }
  if (toAssetAccount && toAssetAccount.isArchived) {
    throw new ApiError(
      400,
      "Destination account is archived",
      "ACCOUNT_ARCHIVED",
    );
  }

  if (toAssetAccount && fromAccount.currency !== toAssetAccount.currency) {
    throw new ApiError(
      400,
      `Cross-currency transfer (${fromAccount.currency} -> ${toAssetAccount.currency}) is not supported without a conversion rate`,
      "CURRENCY_MISMATCH",
    );
  }

  if (toLiability) {
    if (toLiability.status === "closed" || toLiability.status === "paid_off") {
      throw new ApiError(
        400,
        "Liability is already paid off or closed",
        "LIABILITY_CLOSED",
      );
    }
    const outstandingPaise =
      Number.isInteger(toLiability.outstandingPaise) &&
      toLiability.outstandingPaise > 0
        ? toLiability.outstandingPaise
        : toPaise(toLiability.balance);
    if (amountPaise > outstandingPaise) {
      throw new ApiError(
        400,
        "Payment amount cannot exceed outstanding liability balance",
        "OVERPAYMENT",
      );
    }
  }

  const [fromSnapshot, toSnapshot] = await Promise.all([
    getAccountBalanceSnapshot(userId, fromAccount._id.toString()),
    toAssetAccount
      ? getAccountBalanceSnapshot(userId, toAssetAccount._id.toString())
      : Promise.resolve(null),
  ]);

  const fromLedgerPaise = fromSnapshot?.ledgerBalancePaise ?? 0;
  const fromAvailablePaise = fromSnapshot?.availableBalancePaise ?? 0;
  if (amountPaise > fromAvailablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in source account",
      "INSUFFICIENT_BALANCE",
    );
  }
  const nextFromBalance = fromPaise(fromLedgerPaise - amountPaise);
  const nextToBalance = toSnapshot
    ? fromPaise(
        (toSnapshot.ledgerBalancePaise ?? toSnapshot.currentBalancePaise) +
          amountPaise,
      )
    : undefined;

  const categoryId = await resolveTransferCategoryId(userId);
  const txType = toLiability ? "liability_payment" : "transfer";
  const txName = toLiability
    ? `Card payment: ${toLiability.name}`
    : `Transfer: ${fromAccount.name} → ${toAssetAccount?.name ?? "Account"}`;

  const runAtomicSteps = async (session?: ClientSession) => {
    const opt = session ? { session } : {};

    const debited = await FinancialAccountModel.findOneAndUpdate(
      {
        _id: fromAccount._id,
        userId,
        deletedAt: null,
        isArchived: false,
        version: fromAccount.version,
      },
      {
        $set: { balance: nextFromBalance },
        $inc: { version: 1 },
      },
      { new: true, ...opt },
    ).exec();

    if (!debited) {
      const latest = await getAccountBalanceSnapshot(
        userId,
        fromAccount._id.toString(),
      );
      const latestAvail = latest
        ? (latest.availableBalancePaise ?? latest.currentBalancePaise)
        : 0;
      if (!latest || amountPaise > latestAvail) {
        throw new ApiError(
          400,
          "Insufficient available balance in source account",
          "INSUFFICIENT_BALANCE",
        );
      }
      throw new ApiError(
        409,
        "Account was modified concurrently, please retry",
        "CONCURRENT_MODIFICATION",
      );
    }

    let creditedBalance = 0;
    try {
      if (toAssetAccount) {
        const credited = await FinancialAccountModel.findOneAndUpdate(
          {
            _id: toAssetAccount._id,
            userId,
            deletedAt: null,
            isArchived: false,
          },
          {
            ...(nextToBalance !== undefined
              ? { $set: { balance: nextToBalance } }
              : {}),
            $inc: { version: 1 },
          },
          { new: true, ...opt },
        ).exec();
        if (!credited) {
          throw ApiError.notFound(
            "Destination account not found",
            "ACCOUNT_NOT_FOUND",
          );
        }
        creditedBalance = credited.balance;
      } else if (toLiability) {
        const updatedLiab = await LiabilityModel.findOneAndUpdate(
          {
            _id: toLiability._id,
            userId,
            deletedAt: null,
            status: { $nin: ["closed", "paid_off"] },
            balance: { $gte: amount },
          },
          { $inc: { outstandingPaise: -amountPaise, balance: -amount } },
          { new: true, ...opt },
        ).exec();
        if (!updatedLiab) {
          throw new ApiError(
            400,
            "Payment amount cannot exceed outstanding liability balance",
            "OVERPAYMENT",
          );
        }
        if (updatedLiab.outstandingPaise === 0 && updatedLiab.status !== "paid_off") {
          await LiabilityModel.updateOne(
            { _id: toLiability._id, userId },
            { $set: { status: "paid_off", balance: 0 } },
            opt,
          ).exec();
        }
        creditedBalance = updatedLiab.balance;
      }

      const [createdTx] = await TransactionModel.create(
        [
          {
            userId,
            accountId: fromAccount._id,
            fromAccountId: fromAccount._id,
            toAccountId: toAssetAccount?._id ?? toLiability?._id ?? null,
            categoryId,
            type: txType,
            status: "posted",
            relatedEntityType: toLiability ? "liability" : "account",
            relatedEntityId: toAssetAccount?._id ?? toLiability?._id ?? null,
            amountPaise,
            amount,
            currency: fromAccount.currency,
            name: txName,
            occurredAt: input.date ?? new Date(),
            note: input.note?.trim() || null,
            idempotencyKey: cleanKey,
            requestHash,
          },
        ],
        opt,
      );

      await AuditLogModel.create(
        [
          {
            userId,
            action:
              txType === "liability_payment"
                ? "LIABILITY_PAYMENT_CREATED"
                : "TRANSFER_CREATED",
            resourceType: "transfer",
            resourceId: createdTx._id.toString(),
          },
        ],
        opt,
      );

      return {
        transfer: createdTx,
        debitedBalance: debited.balance,
        creditedBalance,
      };
    } catch (err) {
      if (!session) {
        await FinancialAccountModel.updateOne(
          { _id: fromAccount._id, userId, deletedAt: null },
          {
            $set: { balance: fromPaise(fromLedgerPaise) },
            $inc: { version: 1 },
          },
        ).exec();
      }
      throw err;
    }
  };

  let execution: {
    transfer: InstanceType<typeof TransactionModel>;
    debitedBalance: number;
    creditedBalance: number;
  };

  try {
    const session = await mongoose.startSession();
    try {
      let txResult: typeof execution | undefined;
      await session.withTransaction(async () => {
        txResult = await runAtomicSteps(session);
      });
      if (!txResult) {
        throw new ApiError(
          500,
          "Transfer transaction failed",
          "INTERNAL_SERVER_ERROR",
        );
      }
      execution = txResult;
    } catch (sessionErr) {
      if (isReplicaSetUnsupportedError(sessionErr)) {
        execution = await runAtomicSteps(undefined);
      } else {
        throw sessionErr;
      }
    } finally {
      await session.endSession();
    }
  } catch (err) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      const winner = await TransactionModel.findOne({
        userId,
        idempotencyKey: cleanKey,
        deletedAt: null,
      }).exec();
      if (winner) {
        if (winner.requestHash && winner.requestHash !== requestHash) {
          throw new ApiError(
            409,
            "Idempotency-Key already used with a different transfer payload",
            "IDEMPOTENCY_KEY_REUSED",
          );
        }
        const summary = await computeAccountsSummary(userId);
        return {
          replay: true,
          transfer: winner,
          accounts: [
            {
              id: input.fromAccountId,
              balance:
                summary.accounts.find((a) => a._id === input.fromAccountId)
                  ?.balance ?? 0,
            },
            {
              id: input.toAccountId,
              balance:
                summary.accounts.find((a) => a._id === input.toAccountId)
                  ?.balance ?? 0,
            },
          ],
          summary: {
            totalBalance: summary.totalBalance,
            totalBalancePaise: summary.totalBalancePaise,
          },
        };
      }
    }
    throw err;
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

  const summary = await computeAccountsSummary(userId);
  return {
    replay: false,
    transfer: execution.transfer,
    accounts: [
      { id: input.fromAccountId, balance: execution.debitedBalance },
      { id: input.toAccountId, balance: execution.creditedBalance },
    ],
    summary: {
      totalBalance: summary.totalBalance,
      totalBalancePaise: summary.totalBalancePaise,
    },
  };
}
