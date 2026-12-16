import mongoose, { ClientSession, Types } from "mongoose";
import {
  FinancialAccountModel,
  FinancialGoalModel,
  InvestmentRecordModel,
  LiabilityModel,
  TransactionModel,
  WealthAssetModel,
} from "../models";
import * as accountService from "./account.service";
import {
  fromPaise,
  getAccountBalanceSnapshot,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";
import { ApiError } from "../utils/ApiError";
import {
  CreateLiabilityInput,
  CreateWealthItemInput,
  DisposeAssetInput,
  RepayLiabilityInput,
  SellInvestmentInput,
  UpdateLiabilityInput,
  UpdateWealthItemInput,
} from "../validators/wealth.validator";

const toMicroUnits = (qty: number): number => Math.round(qty * 1_000_000);
const fromMicroUnits = (units: number): number => Math.round(units) / 1_000_000;

function isReplicaSetUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("Transaction numbers are only allowed on a replica set") ||
    msg.includes("Sessions are not supported")
  );
}

export async function getWealthSummary(userId: string) {
  const userObjId = new Types.ObjectId(userId);

  const [accountsSummary, investments, assets, liabilities, goals] =
    await Promise.all([
      accountService.listAccounts(userId),
      InvestmentRecordModel.find({ userId: userObjId, deletedAt: null })
        .sort({ valuedAt: -1, createdAt: -1 })
        .lean()
        .exec(),
      WealthAssetModel.find({ userId: userObjId, deletedAt: null })
        .sort({ valuedAt: -1, createdAt: -1 })
        .lean()
        .exec(),
      LiabilityModel.find({ userId: userObjId, deletedAt: null })
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
      FinancialGoalModel.find({
        userId: userObjId,
        deletedAt: null,
        status: { $ne: "archived" },
      })
        .select("savedPaise")
        .lean()
        .exec(),
    ]);

  const activeInvestments = investments.filter(
    (i) => (i as { status?: string }).status !== "sold",
  );
  const activeAssets = assets.filter(
    (a) => (a as { status?: string }).status !== "disposed",
  );

  const cashPaise = toPaise(accountsSummary.totalBalance || 0);
  const investmentsPaise = activeInvestments.reduce(
    (sum, item) =>
      sum +
      (typeof item.currentValuePaise === "number" && item.currentValuePaise > 0
        ? item.currentValuePaise
        : toPaise(item.value)),
    0,
  );
  const investmentsCostBasisPaise = activeInvestments.reduce(
    (sum, item) =>
      sum +
      (typeof item.costBasisPaise === "number" && item.costBasisPaise > 0
        ? item.costBasisPaise
        : toPaise(item.value)),
    0,
  );
  const investmentsUnrealizedGainPaise =
    investmentsPaise - investmentsCostBasisPaise;
  const investmentsRealizedGainPaise = investments.reduce(
    (sum, item) => sum + (item.realizedGainPaise || 0),
    0,
  );
  const assetsPaise = activeAssets.reduce(
    (sum, item) =>
      sum +
      (typeof item.currentValuePaise === "number" && item.currentValuePaise > 0
        ? item.currentValuePaise
        : toPaise(item.value)),
    0,
  );
  const goalsSavedPaise = goals.reduce(
    (sum, item) => sum + (item.savedPaise || 0),
    0,
  );
  const activeLiabilities = liabilities.filter(
    (item) => (item as { status?: string }).status !== "closed",
  );
  const liabilitiesPaise = activeLiabilities.reduce(
    (sum, item) =>
      sum +
      (typeof item.outstandingPaise === "number" && item.outstandingPaise > 0
        ? item.outstandingPaise
        : toPaise(item.balance)),
    0,
  );

  const totalAssetsPaise = cashPaise + investmentsPaise + assetsPaise;
  const netWorthPaise = totalAssetsPaise - liabilitiesPaise;

  const pct = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

  return {
    totals: {
      cashPaise,
      cash: fromPaise(cashPaise),
      investmentsPaise,
      investments: fromPaise(investmentsPaise),
      investmentsCostBasisPaise,
      investmentsCostBasis: fromPaise(investmentsCostBasisPaise),
      investmentsUnrealizedGainPaise,
      investmentsUnrealizedGain: fromPaise(investmentsUnrealizedGainPaise),
      investmentsRealizedGainPaise,
      investmentsRealizedGain: fromPaise(investmentsRealizedGainPaise),
      assetsPaise,
      assets: fromPaise(assetsPaise),
      goalsSavedPaise,
      goalsSaved: fromPaise(goalsSavedPaise),
      totalAssetsPaise,
      totalAssets: fromPaise(totalAssetsPaise),
      liabilitiesPaise,
      liabilities: fromPaise(liabilitiesPaise),
      netWorthPaise,
      netWorth: fromPaise(netWorthPaise),
    },
    allocation: {
      cashPct: pct(cashPaise, totalAssetsPaise),
      investmentsPct: pct(investmentsPaise, totalAssetsPaise),
      assetsPct: pct(assetsPaise, totalAssetsPaise),
      goalsPct: pct(goalsSavedPaise, totalAssetsPaise),
    },
    investments,
    assets,
    liabilities,
  };
}

export async function listInvestments(userId: string) {
  const investments = await InvestmentRecordModel.find({
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .sort({ valuedAt: -1, createdAt: -1 })
    .lean()
    .exec();

  const totalPaise = investments
    .filter((i) => (i as { status?: string }).status !== "sold")
    .reduce(
      (sum, i) =>
        sum +
        (typeof i.currentValuePaise === "number" && i.currentValuePaise > 0
          ? i.currentValuePaise
          : toPaise(i.value)),
      0,
    );
  return {
    investments,
    totalPaise,
    total: fromPaise(totalPaise),
  };
}

export async function createInvestment(
  userId: string,
  input: CreateWealthItemInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const currency = (input.currency || "INR").toUpperCase();
  const valuePaise = toPaise(input.value);
  const costBasisPaise =
    input.costBasis !== undefined ? toPaise(input.costBasis) : valuePaise;
  const quantity = input.quantity ?? 1;
  const valuedAt = input.valuedAt ? new Date(input.valuedAt) : new Date();
  const purchasedAt = input.purchasedAt
    ? new Date(input.purchasedAt)
    : valuedAt;

  if (input.idempotencyKey) {
    const existing = await InvestmentRecordModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existing) {
      return { investment: existing, replay: true };
    }
  }

  if (!input.accountId) {
    const investment = await InvestmentRecordModel.create({
      userId: userObjId,
      name: input.name,
      assetType: input.assetType,
      value: fromPaise(valuePaise),
      currentValuePaise: valuePaise,
      costBasisPaise,
      quantity,
      currency,
      status: "active",
      valuedAt,
      purchasedAt,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    return { investment, replay: false };
  }

  if (costBasisPaise <= 0) {
    throw new ApiError(
      400,
      "Investment purchase amount must be greater than 0 when accountId is provided",
      "VALIDATION_ERROR",
    );
  }

  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const accCurrency = (account.currency || "INR").toUpperCase();
  if (accCurrency !== currency) {
    throw new ApiError(
      400,
      `Investment currency (${currency}) does not match account currency (${accCurrency})`,
      "CURRENCY_MISMATCH",
    );
  }

  const snapshot = await getAccountBalanceSnapshot(userId, input.accountId);
  const availablePaise =
    snapshot?.availableBalancePaise ?? snapshot?.currentBalancePaise ?? 0;
  if (costBasisPaise > availablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in selected account",
      "INSUFFICIENT_BALANCE",
    );
  }

  const runAtomicPurchase = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let createdInvId: Types.ObjectId | null = null;
    let createdTxId: Types.ObjectId | null = null;

    try {
      const invPayload = {
        userId: userObjId,
        accountId: account._id,
        name: input.name,
        assetType: input.assetType,
        value: fromPaise(valuePaise),
        currentValuePaise: valuePaise,
        costBasisPaise,
        quantity,
        currency,
        status: "active" as const,
        valuedAt,
        purchasedAt,
        ...(input.idempotencyKey
          ? { idempotencyKey: input.idempotencyKey }
          : {}),
      };
      const invRaw = session
        ? await InvestmentRecordModel.create([invPayload], opt)
        : await InvestmentRecordModel.create(invPayload);
      const inv = Array.isArray(invRaw) ? invRaw[0] : invRaw;
      createdInvId = inv._id as Types.ObjectId;

      const txPayload = {
        userId: userObjId,
        accountId: account._id,
        type: "investment_purchase" as const,
        status: "posted" as const,
        amountPaise: costBasisPaise,
        amount: fromPaise(costBasisPaise),
        currency,
        name: `Investment purchase: ${input.name}`,
        occurredAt: purchasedAt,
        relatedEntityType: "investment" as const,
        relatedEntityId: inv._id,
        ...(input.idempotencyKey
          ? { idempotencyKey: input.idempotencyKey }
          : {}),
      };
      const txRaw = session
        ? await TransactionModel.create([txPayload], opt)
        : await TransactionModel.create(txPayload);
      const tx = Array.isArray(txRaw) ? txRaw[0] : txRaw;
      createdTxId = tx._id as Types.ObjectId;

      const updatedInv = await InvestmentRecordModel.findOneAndUpdate(
        { _id: inv._id, userId: userObjId },
        { $set: { purchaseTransactionId: tx._id } },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      return { investment: updatedInv ?? inv, transaction: tx };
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
        if (createdInvId) {
          await InvestmentRecordModel.updateOne(
            { _id: createdInvId, userId: userObjId },
            { $set: { deletedAt: new Date() } },
          )
            .exec()
            .catch(() => undefined);
        }
      }
      throw err;
    }
  };

  let result: { investment: unknown; transaction: unknown };
  const session = await mongoose.startSession();
  try {
    let txRes: typeof result | undefined;
    await session.withTransaction(async () => {
      txRes = await runAtomicPurchase(session);
    });
    if (!txRes) {
      throw new ApiError(
        500,
        "Investment purchase failed",
        "INTERNAL_SERVER_ERROR",
      );
    }
    result = txRes;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicPurchase(undefined);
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

export async function sellInvestment(
  userId: string,
  id: string,
  input: SellInvestmentInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const holding = await InvestmentRecordModel.findOne({
    _id: new Types.ObjectId(id),
    userId: userObjId,
    deletedAt: null,
  }).exec();

  if (!holding) {
    throw ApiError.notFound(
      "Investment record not found",
      "INVESTMENT_NOT_FOUND",
    );
  }

  if (input.idempotencyKey) {
    const existingTx = await TransactionModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
      relatedEntityType: "investment",
      relatedEntityId: holding._id,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existingTx) {
      return {
        investment: holding.toObject ? holding.toObject() : holding,
        transaction: existingTx,
        replay: true,
      };
    }
  }

  if (holding.status === "sold") {
    throw new ApiError(
      409,
      "Investment has already been sold",
      "INVESTMENT_ALREADY_SOLD",
    );
  }

  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const holdingCurrency = (holding.currency || "INR").toUpperCase();
  const accCurrency = (account.currency || "INR").toUpperCase();
  if (holdingCurrency !== accCurrency) {
    throw new ApiError(
      400,
      `Investment currency (${holdingCurrency}) does not match account currency (${accCurrency})`,
      "CURRENCY_MISMATCH",
    );
  }

  const holdingQty =
    typeof holding.quantity === "number" && holding.quantity > 0
      ? holding.quantity
      : 1;
  const sellQty = input.quantity ?? holdingQty;
  const holdingUnits = toMicroUnits(holdingQty);
  const sellUnits = toMicroUnits(sellQty);
  if (sellUnits <= 0 || sellUnits > holdingUnits) {
    throw new ApiError(
      400,
      "Sell quantity exceeds available holding quantity",
      "INSUFFICIENT_HOLDING",
    );
  }

  const proceedsPaise = toPaise(input.proceeds);
  const holdingCostPaise =
    typeof holding.costBasisPaise === "number" && holding.costBasisPaise > 0
      ? holding.costBasisPaise
      : toPaise(holding.value);
  const holdingValPaise =
    typeof holding.currentValuePaise === "number" &&
    holding.currentValuePaise > 0
      ? holding.currentValuePaise
      : toPaise(holding.value);

  const isFullSale = sellUnits === holdingUnits;
  const disposedCostPaise = isFullSale
    ? holdingCostPaise
    : Math.round((holdingCostPaise * sellUnits) / holdingUnits);
  const realizedGainPaise = proceedsPaise - disposedCostPaise;
  const remainingCostPaise = isFullSale
    ? 0
    : holdingCostPaise - disposedCostPaise;
  const remainingValPaise = isFullSale
    ? 0
    : Math.max(
        0,
        holdingValPaise -
          Math.round((holdingValPaise * sellUnits) / holdingUnits),
      );
  const remainingQty = isFullSale
    ? 0
    : fromMicroUnits(holdingUnits - sellUnits);
  const soldAt = input.soldAt ? new Date(input.soldAt) : new Date();

  const runAtomicSale = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let createdTxId: Types.ObjectId | null = null;

    try {
      let tx: unknown = null;
      if (proceedsPaise > 0) {
        const txPayload = {
          userId: userObjId,
          accountId: account._id,
          type: "investment_sale" as const,
          status: "posted" as const,
          amountPaise: proceedsPaise,
          amount: fromPaise(proceedsPaise),
          currency: holdingCurrency,
          name: `Investment sale: ${holding.name}`,
          occurredAt: soldAt,
          note:
            input.note ??
            `Proceeds: ${fromPaise(proceedsPaise)}, Cost basis: ${fromPaise(disposedCostPaise)}, Realized gain/loss: ${fromPaise(realizedGainPaise)}`,
          relatedEntityType: "investment" as const,
          relatedEntityId: holding._id,
          ...(input.idempotencyKey
            ? { idempotencyKey: input.idempotencyKey }
            : {}),
        };
        const txRaw = session
          ? await TransactionModel.create([txPayload], opt)
          : await TransactionModel.create(txPayload);
        const created = Array.isArray(txRaw) ? txRaw[0] : txRaw;
        createdTxId = created._id as Types.ObjectId;
        tx = created;
      }

      const updatedHolding = await InvestmentRecordModel.findOneAndUpdate(
        {
          _id: holding._id,
          userId: userObjId,
          deletedAt: null,
          status: { $ne: "sold" },
        },
        {
          $set: {
            status: isFullSale ? "sold" : "active",
            quantity: remainingQty,
            costBasisPaise: remainingCostPaise,
            currentValuePaise: remainingValPaise,
            value: fromPaise(remainingValPaise),
            valuedAt: soldAt,
            ...(isFullSale ? { soldAt } : {}),
            ...(createdTxId ? { saleTransactionId: createdTxId } : {}),
          },
          $inc: { realizedGainPaise },
        },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      if (!updatedHolding) {
        throw new ApiError(
          409,
          "Investment has already been sold",
          "INVESTMENT_ALREADY_SOLD",
        );
      }

      return {
        investment: updatedHolding,
        transaction: tx,
        disposedCostBasisPaise: disposedCostPaise,
        disposedCostBasis: fromPaise(disposedCostPaise),
        proceedsPaise,
        proceeds: fromPaise(proceedsPaise),
        realizedGainPaise,
        realizedGain: fromPaise(realizedGainPaise),
      };
    } catch (err) {
      if (!session && createdTxId) {
        await TransactionModel.updateOne(
          { _id: createdTxId, userId: userObjId },
          { $set: { status: "voided", deletedAt: new Date() } },
        )
          .exec()
          .catch(() => undefined);
      }
      throw err;
    }
  };

  let result: {
    investment: unknown;
    transaction: unknown;
    disposedCostBasisPaise: number;
    disposedCostBasis: number;
    proceedsPaise: number;
    proceeds: number;
    realizedGainPaise: number;
    realizedGain: number;
  };
  const session = await mongoose.startSession();
  try {
    let txRes: typeof result | undefined;
    await session.withTransaction(async () => {
      txRes = await runAtomicSale(session);
    });
    if (!txRes) {
      throw new ApiError(
        500,
        "Investment sale failed",
        "INTERNAL_SERVER_ERROR",
      );
    }
    result = txRes;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicSale(undefined);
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

export async function updateInvestment(
  userId: string,
  id: string,
  input: UpdateWealthItemInput,
) {
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.assetType !== undefined) patch.assetType = input.assetType;
  if (input.value !== undefined) {
    const nextValPaise = toPaise(input.value);
    patch.currentValuePaise = nextValPaise;
    patch.value = fromPaise(nextValPaise);
  }
  if (input.valuedAt !== undefined) patch.valuedAt = new Date(input.valuedAt);

  const investment = await InvestmentRecordModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: patch },
    { new: true },
  )
    .lean()
    .exec();

  if (!investment) {
    throw ApiError.notFound(
      "Investment record not found",
      "INVESTMENT_NOT_FOUND",
    );
  }
  return { investment };
}

export async function deleteInvestment(userId: string, id: string) {
  const deleted = await InvestmentRecordModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound(
      "Investment record not found",
      "INVESTMENT_NOT_FOUND",
    );
  }
  return { deletedId: id };
}

export async function listAssets(userId: string) {
  const assets = await WealthAssetModel.find({
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .sort({ valuedAt: -1, createdAt: -1 })
    .lean()
    .exec();

  const totalPaise = assets
    .filter((a) => (a as { status?: string }).status !== "disposed")
    .reduce(
      (sum, a) =>
        sum +
        (typeof a.currentValuePaise === "number" && a.currentValuePaise > 0
          ? a.currentValuePaise
          : toPaise(a.value)),
      0,
    );
  return {
    assets,
    totalPaise,
    total: fromPaise(totalPaise),
  };
}

export async function createAsset(
  userId: string,
  input: CreateWealthItemInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const currency = (input.currency || "INR").toUpperCase();
  const valuePaise = toPaise(input.value);
  const costBasisPaise =
    input.costBasis !== undefined ? toPaise(input.costBasis) : valuePaise;
  const valuedAt = input.valuedAt ? new Date(input.valuedAt) : new Date();

  if (input.idempotencyKey) {
    const existing = await WealthAssetModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existing) {
      return { asset: existing, replay: true };
    }
  }

  if (!input.accountId) {
    const asset = await WealthAssetModel.create({
      userId: userObjId,
      name: input.name,
      assetType: input.assetType,
      value: fromPaise(valuePaise),
      currentValuePaise: valuePaise,
      costBasisPaise,
      currency,
      status: "active",
      valuedAt,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    return { asset, replay: false };
  }

  if (costBasisPaise <= 0) {
    throw new ApiError(
      400,
      "Asset purchase amount must be greater than 0 when accountId is provided",
      "VALIDATION_ERROR",
    );
  }

  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const accCurrency = (account.currency || "INR").toUpperCase();
  if (accCurrency !== currency) {
    throw new ApiError(
      400,
      `Asset currency (${currency}) does not match account currency (${accCurrency})`,
      "CURRENCY_MISMATCH",
    );
  }

  const snapshot = await getAccountBalanceSnapshot(userId, input.accountId);
  const availablePaise =
    snapshot?.availableBalancePaise ?? snapshot?.currentBalancePaise ?? 0;
  if (costBasisPaise > availablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in selected account",
      "INSUFFICIENT_BALANCE",
    );
  }

  const asset = await WealthAssetModel.create({
    userId: userObjId,
    accountId: account._id,
    name: input.name,
    assetType: input.assetType,
    value: fromPaise(valuePaise),
    currentValuePaise: valuePaise,
    costBasisPaise,
    currency,
    status: "active",
    valuedAt,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });

  try {
    const tx = await TransactionModel.create({
      userId: userObjId,
      accountId: account._id,
      type: "expense",
      status: "posted",
      amountPaise: costBasisPaise,
      amount: fromPaise(costBasisPaise),
      currency,
      name: `Asset purchase: ${input.name}`,
      occurredAt: input.purchasedAt ? new Date(input.purchasedAt) : valuedAt,
      relatedEntityType: "asset",
      relatedEntityId: asset._id,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });

    const updated = await WealthAssetModel.findOneAndUpdate(
      { _id: asset._id, userId: userObjId },
      { $set: { purchaseTransactionId: tx._id } },
      { new: true },
    )
      .lean()
      .exec();
    await syncCachedAccountBalances(userId, [input.accountId]).catch(
      () => undefined,
    );
    return { asset: updated ?? asset, transaction: tx, replay: false };
  } catch (err) {
    await WealthAssetModel.updateOne(
      { _id: asset._id, userId: userObjId },
      { $set: { deletedAt: new Date() } },
    )
      .exec()
      .catch(() => undefined);
    throw err;
  }
}

export async function disposeAsset(
  userId: string,
  id: string,
  input: DisposeAssetInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const asset = await WealthAssetModel.findOne({
    _id: new Types.ObjectId(id),
    userId: userObjId,
    deletedAt: null,
  }).exec();

  if (!asset) {
    throw ApiError.notFound("Wealth asset not found", "ASSET_NOT_FOUND");
  }
  if (asset.status === "disposed") {
    throw new ApiError(
      409,
      "Asset has already been disposed",
      "ASSET_ALREADY_DISPOSED",
    );
  }

  const proceedsPaise = toPaise(input.proceeds ?? 0);
  const costBasisPaise =
    typeof asset.costBasisPaise === "number" && asset.costBasisPaise > 0
      ? asset.costBasisPaise
      : toPaise(asset.value);
  const realizedGainPaise = proceedsPaise - costBasisPaise;
  const disposedAt = input.disposedAt ? new Date(input.disposedAt) : new Date();

  let tx: unknown = null;
  if (input.accountId && proceedsPaise > 0) {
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
    const assetCur = (asset.currency || "INR").toUpperCase();
    const accCur = (account.currency || "INR").toUpperCase();
    if (assetCur !== accCur) {
      throw new ApiError(
        400,
        `Asset currency (${assetCur}) does not match account currency (${accCur})`,
        "CURRENCY_MISMATCH",
      );
    }

    tx = await TransactionModel.create({
      userId: userObjId,
      accountId: account._id,
      type: "refund",
      status: "posted",
      amountPaise: proceedsPaise,
      amount: fromPaise(proceedsPaise),
      currency: assetCur,
      name: `Asset disposal: ${asset.name}`,
      occurredAt: disposedAt,
      note: input.note ?? null,
      relatedEntityType: "asset",
      relatedEntityId: asset._id,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    await syncCachedAccountBalances(userId, [input.accountId]).catch(
      () => undefined,
    );
  }

  const updated = await WealthAssetModel.findOneAndUpdate(
    { _id: asset._id, userId: userObjId, deletedAt: null },
    {
      $set: {
        status: "disposed",
        value: 0,
        currentValuePaise: 0,
        disposedAt,
        realizedGainPaise,
        ...(tx && typeof tx === "object" && "_id" in tx
          ? { disposalTransactionId: (tx as { _id: Types.ObjectId })._id }
          : {}),
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  return {
    asset: updated,
    transaction: tx,
    proceedsPaise,
    proceeds: fromPaise(proceedsPaise),
    realizedGainPaise,
    realizedGain: fromPaise(realizedGainPaise),
  };
}

export async function updateAsset(
  userId: string,
  id: string,
  input: UpdateWealthItemInput,
) {
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.assetType !== undefined) patch.assetType = input.assetType;
  if (input.value !== undefined) {
    const nextValPaise = toPaise(input.value);
    patch.currentValuePaise = nextValPaise;
    patch.value = fromPaise(nextValPaise);
  }
  if (input.valuedAt !== undefined) patch.valuedAt = new Date(input.valuedAt);

  const asset = await WealthAssetModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: patch },
    { new: true },
  )
    .lean()
    .exec();

  if (!asset) {
    throw ApiError.notFound("Wealth asset not found", "ASSET_NOT_FOUND");
  }
  return { asset };
}

export async function deleteAsset(userId: string, id: string) {
  const deleted = await WealthAssetModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Wealth asset not found", "ASSET_NOT_FOUND");
  }
  return { deletedId: id };
}

export async function listLiabilities(userId: string) {
  const liabilities = await LiabilityModel.find({
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .sort({ createdAt: -1 })
    .lean()
    .exec();

  const totalPaise = liabilities
    .filter((l) => (l as { status?: string }).status !== "closed")
    .reduce(
      (sum, l) =>
        sum +
        (typeof l.outstandingPaise === "number" && l.outstandingPaise > 0
          ? l.outstandingPaise
          : toPaise(l.balance)),
      0,
    );
  return {
    liabilities,
    totalPaise,
    total: fromPaise(totalPaise),
  };
}

export async function createLiability(
  userId: string,
  input: CreateLiabilityInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const currency = (input.currency || "INR").toUpperCase();
  const outstandingPaise = toPaise(input.balance);
  const disbursedAt = input.disbursedAt
    ? new Date(input.disbursedAt)
    : new Date();

  if (input.idempotencyKey) {
    const existing = await LiabilityModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existing) {
      return { liability: existing, replay: true };
    }
  }

  if (input.linkedAccountId) {
    const account = await FinancialAccountModel.findOne({
      _id: new Types.ObjectId(input.linkedAccountId),
      userId: userObjId,
      deletedAt: null,
    })
      .select("_id")
      .lean()
      .exec();
    if (!account) {
      throw ApiError.notFound(
        "Linked account not found",
        "LINKED_ACCOUNT_NOT_FOUND",
      );
    }
  }

  if (!input.disburseToAccountId) {
    const liability = await LiabilityModel.create({
      userId: userObjId,
      type: input.type ?? "credit_card",
      status: outstandingPaise === 0 ? "paid_off" : "active",
      name: input.name,
      liabilityType: input.liabilityType,
      currency,
      originalPrincipalPaise: outstandingPaise,
      outstandingPaise,
      principalPaidPaise: 0,
      interestPaidPaise: 0,
      balance: fromPaise(outstandingPaise),
      emi: input.emi !== undefined ? fromPaise(toPaise(input.emi)) : null,
      minDuePaise: input.minDue !== undefined ? toPaise(input.minDue) : null,
      interestRatePct: input.interestRatePct ?? null,
      termMonths: input.termMonths ?? null,
      lender: input.lender ?? null,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      linkedAccountId: input.linkedAccountId
        ? new Types.ObjectId(input.linkedAccountId)
        : null,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });

    return { liability, replay: false };
  }

  if (outstandingPaise <= 0) {
    throw new ApiError(
      400,
      "Disbursed loan principal must be greater than 0",
      "VALIDATION_ERROR",
    );
  }

  const targetAccount = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.disburseToAccountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!targetAccount) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const accCur = (targetAccount.currency || "INR").toUpperCase();
  if (accCur !== currency) {
    throw new ApiError(
      400,
      `Loan currency (${currency}) does not match account currency (${accCur})`,
      "CURRENCY_MISMATCH",
    );
  }

  const runAtomicDisbursement = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let createdLiabId: Types.ObjectId | null = null;
    let createdTxId: Types.ObjectId | null = null;

    try {
      const liabPayload = {
        userId: userObjId,
        type: "loan" as const,
        status: "active" as const,
        name: input.name,
        liabilityType: input.liabilityType,
        currency,
        originalPrincipalPaise: outstandingPaise,
        outstandingPaise,
        principalPaidPaise: 0,
        interestPaidPaise: 0,
        balance: fromPaise(outstandingPaise),
        emi: input.emi !== undefined ? fromPaise(toPaise(input.emi)) : null,
        minDuePaise: input.minDue !== undefined ? toPaise(input.minDue) : null,
        interestRatePct: input.interestRatePct ?? null,
        termMonths: input.termMonths ?? null,
        lender: input.lender ?? null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        disbursedAt,
        linkedAccountId: targetAccount._id,
        ...(input.idempotencyKey
          ? { idempotencyKey: input.idempotencyKey }
          : {}),
      };
      const liabRaw = session
        ? await LiabilityModel.create([liabPayload], opt)
        : await LiabilityModel.create(liabPayload);
      const liab = Array.isArray(liabRaw) ? liabRaw[0] : liabRaw;
      createdLiabId = liab._id as Types.ObjectId;

      const txPayload = {
        userId: userObjId,
        accountId: targetAccount._id,
        type: "loan_disbursement" as const,
        status: "posted" as const,
        amountPaise: outstandingPaise,
        amount: fromPaise(outstandingPaise),
        currency,
        name: `Loan disbursement: ${input.name}`,
        occurredAt: disbursedAt,
        relatedEntityType: "liability" as const,
        relatedEntityId: liab._id,
        ...(input.idempotencyKey
          ? { idempotencyKey: input.idempotencyKey }
          : {}),
      };
      const txRaw = session
        ? await TransactionModel.create([txPayload], opt)
        : await TransactionModel.create(txPayload);
      const tx = Array.isArray(txRaw) ? txRaw[0] : txRaw;
      createdTxId = tx._id as Types.ObjectId;

      const updatedLiab = await LiabilityModel.findOneAndUpdate(
        { _id: liab._id, userId: userObjId },
        { $set: { disbursementTransactionId: tx._id } },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      return { liability: updatedLiab ?? liab, transaction: tx };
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
        if (createdLiabId) {
          await LiabilityModel.updateOne(
            { _id: createdLiabId, userId: userObjId },
            { $set: { deletedAt: new Date() } },
          )
            .exec()
            .catch(() => undefined);
        }
      }
      throw err;
    }
  };

  let result: { liability: unknown; transaction: unknown };
  const session = await mongoose.startSession();
  try {
    let txRes: typeof result | undefined;
    await session.withTransaction(async () => {
      txRes = await runAtomicDisbursement(session);
    });
    if (!txRes) {
      throw new ApiError(
        500,
        "Loan disbursement failed",
        "INTERNAL_SERVER_ERROR",
      );
    }
    result = txRes;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicDisbursement(undefined);
    } else {
      throw sessionErr;
    }
  } finally {
    await session.endSession();
  }

  await syncCachedAccountBalances(userId, [input.disburseToAccountId]).catch(
    () => undefined,
  );
  return { ...result, replay: false };
}

export async function repayLiability(
  userId: string,
  id: string,
  input: RepayLiabilityInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const liability = await LiabilityModel.findOne({
    _id: new Types.ObjectId(id),
    userId: userObjId,
    deletedAt: null,
  }).exec();

  if (!liability) {
    throw ApiError.notFound(
      "Liability record not found",
      "LIABILITY_NOT_FOUND",
    );
  }

  const effectiveKey = input.idempotencyKey?.trim() || null;
  if (effectiveKey) {
    const existingTxs = await TransactionModel.find({
      userId: userObjId,
      relatedEntityType: "liability",
      relatedEntityId: liability._id,
      idempotencyKey: {
        $in: [
          effectiveKey,
          `${effectiveKey}:principal`,
          `${effectiveKey}:interest`,
          `${effectiveKey}:fee`,
        ],
      },
      deletedAt: null,
    })
      .lean()
      .exec();
    if (existingTxs.length > 0) {
      return {
        liability: liability.toObject ? liability.toObject() : liability,
        transactions: existingTxs,
        replay: true,
      };
    }
  }

  if (liability.status === "closed" || liability.status === "paid_off") {
    throw new ApiError(
      400,
      "Liability is already paid off or closed",
      "LIABILITY_CLOSED",
    );
  }

  const principalPaise = toPaise(input.principal ?? 0);
  const interestPaise = toPaise(input.interest ?? 0);
  const feePaise = toPaise(input.fee ?? 0);
  const totalDebitPaise = principalPaise + interestPaise + feePaise;

  if (totalDebitPaise <= 0) {
    throw new ApiError(
      400,
      "Total repayment amount must be greater than 0",
      "VALIDATION_ERROR",
    );
  }

  const currentOutstandingPaise =
    typeof liability.outstandingPaise === "number" &&
    liability.outstandingPaise > 0
      ? liability.outstandingPaise
      : toPaise(liability.balance ?? 0);

  if (principalPaise > currentOutstandingPaise) {
    throw new ApiError(
      400,
      "Principal repayment cannot exceed outstanding liability balance",
      "OVERPAYMENT",
    );
  }

  const account = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(input.accountId),
    userId: userObjId,
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  const liabCurrency = (liability.currency || "INR").toUpperCase();
  const accCurrency = (account.currency || "INR").toUpperCase();
  if (liabCurrency !== accCurrency) {
    throw new ApiError(
      400,
      `Liability currency (${liabCurrency}) does not match account currency (${accCurrency})`,
      "CURRENCY_MISMATCH",
    );
  }

  const snapshot = await getAccountBalanceSnapshot(userId, input.accountId);
  const availablePaise =
    snapshot?.availableBalancePaise ?? snapshot?.currentBalancePaise ?? 0;
  if (totalDebitPaise > availablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in selected account",
      "INSUFFICIENT_BALANCE",
    );
  }

  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
  const nextOutstandingPaise = currentOutstandingPaise - principalPaise;
  const origPrincipal =
    typeof liability.originalPrincipalPaise === "number" &&
    liability.originalPrincipalPaise > 0
      ? liability.originalPrincipalPaise
      : currentOutstandingPaise;
  const nextStatus =
    nextOutstandingPaise === 0
      ? "paid_off"
      : nextOutstandingPaise < origPrincipal
        ? "partially_paid"
        : "active";

  const runAtomicRepayment = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    const createdTxIds: Types.ObjectId[] = [];
    let updatedLiabDoc: unknown = null;

    try {
      updatedLiabDoc = await LiabilityModel.findOneAndUpdate(
        {
          _id: liability._id,
          userId: userObjId,
          deletedAt: null,
          status: { $nin: ["closed", "paid_off"] },
          outstandingPaise: { $gte: principalPaise },
        },
        {
          $set: {
            status: nextStatus,
            balance: fromPaise(nextOutstandingPaise),
          },
          $inc: {
            outstandingPaise: -principalPaise,
            principalPaidPaise: principalPaise,
            interestPaidPaise: interestPaise,
          },
        },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      if (!updatedLiabDoc) {
        throw new ApiError(
          409,
          "Liability balance changed concurrently or exceeds outstanding principal",
          "CONCURRENT_MODIFICATION",
        );
      }

      const transactions: unknown[] = [];
      const createLedgerTx = async (
        type: "loan_principal" | "loan_interest" | "expense",
        amtPaise: number,
        label: string,
        keySuffix: string,
      ) => {
        const txPayload = {
          userId: userObjId,
          accountId: account._id,
          type,
          status: "posted" as const,
          amountPaise: amtPaise,
          amount: fromPaise(amtPaise),
          currency: liabCurrency,
          name: `${label}: ${liability.name}`,
          occurredAt: paidAt,
          note: input.note ?? null,
          relatedEntityType: "liability" as const,
          relatedEntityId: liability._id,
          ...(effectiveKey
            ? { idempotencyKey: `${effectiveKey}:${keySuffix}` }
            : {}),
        };
        const txRaw = session
          ? await TransactionModel.create([txPayload], opt)
          : await TransactionModel.create(txPayload);
        const tx = Array.isArray(txRaw) ? txRaw[0] : txRaw;
        createdTxIds.push(tx._id as Types.ObjectId);
        transactions.push(tx);
      };

      if (principalPaise > 0) {
        await createLedgerTx(
          "loan_principal",
          principalPaise,
          "Loan principal",
          "principal",
        );
      }
      if (interestPaise > 0) {
        await createLedgerTx(
          "loan_interest",
          interestPaise,
          "Loan interest",
          "interest",
        );
      }
      if (feePaise > 0) {
        await createLedgerTx("expense", feePaise, "Loan fee", "fee");
      }

      return {
        liability: updatedLiabDoc,
        transactions,
        principalPaise,
        interestPaise,
        feePaise,
        totalDebitPaise,
      };
    } catch (err) {
      if (!session) {
        if (createdTxIds.length > 0) {
          await TransactionModel.updateMany(
            { _id: { $in: createdTxIds }, userId: userObjId },
            { $set: { status: "voided", deletedAt: new Date() } },
          )
            .exec()
            .catch(() => undefined);
        }
        if (updatedLiabDoc) {
          await LiabilityModel.updateOne(
            { _id: liability._id, userId: userObjId },
            {
              $set: {
                status: liability.status,
                balance: fromPaise(currentOutstandingPaise),
                outstandingPaise: currentOutstandingPaise,
              },
              $inc: {
                principalPaidPaise: -principalPaise,
                interestPaidPaise: -interestPaise,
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

  let result: {
    liability: unknown;
    transactions: unknown[];
    principalPaise: number;
    interestPaise: number;
    feePaise: number;
    totalDebitPaise: number;
  };
  const session = await mongoose.startSession();
  try {
    let txRes: typeof result | undefined;
    await session.withTransaction(async () => {
      txRes = await runAtomicRepayment(session);
    });
    if (!txRes) {
      throw new ApiError(500, "Loan repayment failed", "INTERNAL_SERVER_ERROR");
    }
    result = txRes;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicRepayment(undefined);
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

export async function updateLiability(
  userId: string,
  id: string,
  input: UpdateLiabilityInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const patch: Record<string, unknown> = {};

  if (input.type !== undefined) patch.type = input.type;
  if (input.name !== undefined) patch.name = input.name;
  if (input.liabilityType !== undefined)
    patch.liabilityType = input.liabilityType;
  if (input.balance !== undefined) {
    const outstandingPaise = toPaise(input.balance);
    patch.outstandingPaise = outstandingPaise;
    patch.balance = fromPaise(outstandingPaise);
  }
  if (input.emi !== undefined) {
    patch.emi = input.emi === null ? null : fromPaise(toPaise(input.emi));
  }
  if (input.minDue !== undefined) {
    patch.minDuePaise = input.minDue === null ? null : toPaise(input.minDue);
  }
  if (input.dueDate !== undefined) {
    patch.dueDate = input.dueDate === null ? null : new Date(input.dueDate);
  }
  if (input.linkedAccountId !== undefined) {
    if (input.linkedAccountId === null) {
      patch.linkedAccountId = null;
    } else {
      const account = await FinancialAccountModel.findOne({
        _id: new Types.ObjectId(input.linkedAccountId),
        userId: userObjId,
        deletedAt: null,
      })
        .select("_id")
        .lean()
        .exec();
      if (!account) {
        throw ApiError.notFound(
          "Linked account not found",
          "LINKED_ACCOUNT_NOT_FOUND",
        );
      }
      patch.linkedAccountId = new Types.ObjectId(input.linkedAccountId);
    }
  }

  const liability = await LiabilityModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: userObjId,
      deletedAt: null,
    },
    { $set: patch },
    { new: true },
  )
    .lean()
    .exec();

  if (!liability) {
    throw ApiError.notFound(
      "Liability record not found",
      "LIABILITY_NOT_FOUND",
    );
  }
  return { liability };
}

export async function deleteLiability(userId: string, id: string) {
  const deleted = await LiabilityModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound(
      "Liability record not found",
      "LIABILITY_NOT_FOUND",
    );
  }
  return { deletedId: id };
}
