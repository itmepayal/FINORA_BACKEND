import { Types } from "mongoose";
import { AuditLogModel, UserPreferencesModel } from "../models";
import {
  ListAuditLogsQuery,
  UpdatePreferencesInput,
} from "../validators/settings.validator";

export async function getUserPreferences(userId: string) {
  const userObjId = new Types.ObjectId(userId);
  let preferences = await UserPreferencesModel.findOne({ userId: userObjId })
    .lean()
    .exec();

  if (!preferences) {
    preferences = await UserPreferencesModel.findOneAndUpdate(
      { userId: userObjId },
      { $setOnInsert: { userId: userObjId } },
      { new: true, upsert: true },
    )
      .lean()
      .exec();
  }

  return { preferences };
}

export async function updateUserPreferences(
  userId: string,
  input: UpdatePreferencesInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const patch: Record<string, unknown> = {};

  if (input.notifications !== undefined) patch.notifications = input.notifications;
  if (input.upiTracking !== undefined) patch.upiTracking = input.upiTracking;
  if (input.appLock !== undefined) patch.appLock = input.appLock;
  if (input.hideBalance !== undefined) patch.hideBalance = input.hideBalance;
  if (input.cloudBackup !== undefined) patch.cloudBackup = input.cloudBackup;
  if (input.currency !== undefined) patch.currency = input.currency;
  if (input.language !== undefined) patch.language = input.language;
  if (input.minBuffer !== undefined) {
    if (input.minBuffer === null) {
      patch.minBuffer = null;
      patch.minBufferPaise = null;
    } else {
      const paise = Math.round(input.minBuffer * 100);
      patch.minBufferPaise = paise;
      patch.minBuffer = Math.round(paise) / 100;
    }
  }

  const preferences = await UserPreferencesModel.findOneAndUpdate(
    { userId: userObjId },
    { $set: patch },
    { new: true, upsert: true },
  )
    .lean()
    .exec();

  return { preferences };
}

export async function listAuditLogs(userId: string, query: ListAuditLogsQuery) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
  };
  if (query.resourceType) {
    filter.resourceType = query.resourceType;
  }
  if (query.action) {
    filter.action = query.action;
  }

  const [items, total] = await Promise.all([
    AuditLogModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    AuditLogModel.countDocuments(filter).exec(),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    items,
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
