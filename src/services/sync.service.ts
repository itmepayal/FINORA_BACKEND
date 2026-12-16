import { Types } from "mongoose";
import {
  BillModel,
  BudgetModel,
  CloudSyncStateModel,
  FinancialAccountModel,
  FinancialGoalModel,
  InvestmentRecordModel,
  LiabilityModel,
  SharedExpenseModel,
  TransactionCategoryModel,
  TransactionModel,
  WealthAssetModel,
} from "../models";
import {
  SyncCheckpointBody,
  SyncPullQuery,
  SyncStatusQuery,
} from "../validators/sync.validator";

export async function getSyncStatus(userId: string, query: SyncStatusQuery) {
  const userObjId = new Types.ObjectId(userId);

  const [
    devices,
    accountsCount,
    transactionsCount,
    budgetsCount,
    goalsCount,
    billsCount,
    splitsCount,
    investmentsCount,
    assetsCount,
    liabilitiesCount,
  ] = await Promise.all([
    CloudSyncStateModel.find({ userId: userObjId })
      .sort({ lastSyncedAt: -1, updatedAt: -1 })
      .lean()
      .exec(),
    FinancialAccountModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    TransactionModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    BudgetModel.countDocuments({ userId: userObjId, deletedAt: null }).exec(),
    FinancialGoalModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    BillModel.countDocuments({ userId: userObjId, deletedAt: null }).exec(),
    SharedExpenseModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    InvestmentRecordModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    WealthAssetModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
    LiabilityModel.countDocuments({
      userId: userObjId,
      deletedAt: null,
    }).exec(),
  ]);

  const currentDevice = query.deviceId
    ? devices.find((d) => d.deviceId === query.deviceId) ?? null
    : devices[0] ?? null;

  return {
    currentDevice,
    devices,
    counts: {
      accounts: accountsCount,
      transactions: transactionsCount,
      budgets: budgetsCount,
      goals: goalsCount,
      bills: billsCount,
      splits: splitsCount,
      investments: investmentsCount,
      assets: assetsCount,
      liabilities: liabilitiesCount,
    },
    serverTime: new Date().toISOString(),
  };
}

export async function pullSyncDelta(userId: string, query: SyncPullQuery) {
  const userObjId = new Types.ObjectId(userId);
  const limit = Math.min(500, Math.max(1, Number(query.limit) || 200));
  const sinceDate = query.since ? new Date(query.since) : null;

  const updatedFilter = sinceDate ? { updatedAt: { $gte: sinceDate } } : {};

  const [
    accounts,
    categories,
    transactions,
    budgets,
    goals,
    bills,
    splits,
    investments,
    assets,
    liabilities,
  ] = await Promise.all([
    FinancialAccountModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    TransactionCategoryModel.find({
      $or: [{ userId: null }, { userId: userObjId }],
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    TransactionModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    BudgetModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    FinancialGoalModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    BillModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    SharedExpenseModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    InvestmentRecordModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    WealthAssetModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    LiabilityModel.find({
      userId: userObjId,
      deletedAt: null,
      ...updatedFilter,
    })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
  ]);

  const syncedAt = new Date();
  const syncState = await CloudSyncStateModel.findOneAndUpdate(
    { userId: userObjId, deviceId: query.deviceId },
    { $set: { lastSyncedAt: syncedAt } },
    { new: true, upsert: true },
  )
    .lean()
    .exec();

  return {
    syncState,
    since: sinceDate ? sinceDate.toISOString() : null,
    syncedAt: syncedAt.toISOString(),
    data: {
      accounts,
      categories,
      transactions,
      budgets,
      goals,
      bills,
      splits,
      investments,
      assets,
      liabilities,
    },
  };
}

export async function recordSyncCheckpoint(
  userId: string,
  body: SyncCheckpointBody,
) {
  const syncedAt = body.syncedAt ? new Date(body.syncedAt) : new Date();
  const syncState = await CloudSyncStateModel.findOneAndUpdate(
    {
      userId: new Types.ObjectId(userId),
      deviceId: body.deviceId,
    },
    { $set: { lastSyncedAt: syncedAt } },
    { new: true, upsert: true },
  )
    .lean()
    .exec();

  return { syncState };
}

export async function exportUserBackup(userId: string) {
  const delta = await pullSyncDelta(userId, {
    deviceId: "backup-export",
    limit: 500,
  });

  return {
    exportedAt: delta.syncedAt,
    version: 1,
    snapshot: delta.data,
  };
}
