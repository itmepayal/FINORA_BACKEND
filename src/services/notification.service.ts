import { Types } from "mongoose";
import {
  AppNotificationModel,
  NotificationDeviceModel,
  UserPreferencesModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { buildPaginationMeta } from "../utils/pagination";
import { dispatchNotification } from "./notification-dispatcher.service";
import {
  ListNotificationsQuery,
  RegisterDeviceInput,
  TestNotificationInput,
  UpdateNotificationPreferencesInput,
} from "../validators/notification.validator";

export async function listNotifications(
  userId: string,
  query: ListNotificationsQuery,
) {
  const userObjId = new Types.ObjectId(userId);
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { userId: userObjId };
  if (query.unreadOnly) {
    filter.readAt = null;
  }

  const [items, total, unreadCount] = await Promise.all([
    AppNotificationModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    AppNotificationModel.countDocuments(filter).exec(),
    AppNotificationModel.countDocuments({ userId: userObjId, readAt: null }).exec(),
  ]);

  return {
    items,
    unreadCount,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getNotificationById(
  userId: string,
  notificationId: string,
) {
  const notification = await AppNotificationModel.findOne({
    _id: new Types.ObjectId(notificationId),
    userId: new Types.ObjectId(userId),
  })
    .lean()
    .exec();

  if (!notification) {
    throw ApiError.notFound("Notification not found", "NOTIFICATION_NOT_FOUND");
  }

  return { notification };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
) {
  const existing = await AppNotificationModel.findOne({
    _id: new Types.ObjectId(notificationId),
    userId: new Types.ObjectId(userId),
  }).exec();

  if (!existing) {
    throw ApiError.notFound("Notification not found", "NOTIFICATION_NOT_FOUND");
  }

  if (existing.readAt) {
    return { notification: existing.toObject() };
  }

  const updated = await AppNotificationModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(notificationId),
      userId: new Types.ObjectId(userId),
    },
    { $set: { readAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  return { notification: updated };
}

export async function markAllNotificationsRead(userId: string) {
  const result = await AppNotificationModel.updateMany(
    { userId: new Types.ObjectId(userId), readAt: null },
    { $set: { readAt: new Date() } },
  ).exec();

  return { modifiedCount: result.modifiedCount ?? 0 };
}

export async function deleteNotification(
  userId: string,
  notificationId: string,
) {
  const deleted = await AppNotificationModel.findOneAndDelete({
    _id: new Types.ObjectId(notificationId),
    userId: new Types.ObjectId(userId),
  })
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Notification not found", "NOTIFICATION_NOT_FOUND");
  }

  return { deletedId: notificationId };
}

export async function getNotificationPreferences(userId: string) {
  const prefs = await UserPreferencesModel.findOne({
    userId: new Types.ObjectId(userId),
  })
    .select("notifications")
    .lean()
    .exec();

  return {
    notifications: prefs?.notifications ?? false,
  };
}

export async function updateNotificationPreferences(
  userId: string,
  input: UpdateNotificationPreferencesInput,
) {
  const updated = await UserPreferencesModel.findOneAndUpdate(
    { userId: new Types.ObjectId(userId) },
    { $set: { notifications: input.notifications } },
    { new: true, upsert: true },
  )
    .select("notifications")
    .lean()
    .exec();

  return {
    notifications: updated?.notifications ?? input.notifications,
  };
}

export async function getUnreadNotificationCount(userId: string) {
  const unreadCount = await AppNotificationModel.countDocuments({
    userId: new Types.ObjectId(userId),
    readAt: null,
  }).exec();

  return { unreadCount };
}

export async function registerNotificationDevice(
  userId: string,
  input: RegisterDeviceInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const device = await NotificationDeviceModel.findOneAndUpdate(
    { userId: userObjId, deviceId: input.deviceId },
    {
      $set: {
        pushToken: input.pushToken,
        provider: input.provider,
        platform: input.platform,
        appVersion: input.appVersion ?? null,
        isActive: true,
        lastActiveAt: new Date(),
      },
    },
    { new: true, upsert: true },
  )
    .select("deviceId provider platform appVersion isActive lastActiveAt createdAt updatedAt")
    .lean()
    .exec();

  return { device };
}

export async function listNotificationDevices(userId: string) {
  const devices = await NotificationDeviceModel.find({
    userId: new Types.ObjectId(userId),
    isActive: true,
  })
    .sort({ lastActiveAt: -1 })
    .select("deviceId provider platform appVersion isActive lastActiveAt createdAt")
    .lean()
    .exec();

  return { devices };
}

export async function removeNotificationDevice(
  userId: string,
  deviceId: string,
) {
  const updated = await NotificationDeviceModel.findOneAndUpdate(
    { userId: new Types.ObjectId(userId), deviceId },
    { $set: { isActive: false } },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Registered device not found", "DEVICE_NOT_FOUND");
  }

  return { removedDeviceId: deviceId };
}

export async function sendTestNotification(
  userId: string,
  input: TestNotificationInput,
) {
  return dispatchNotification({
    userId,
    category: "general",
    title: input.title,
    body: input.body,
    route: input.route,
    critical: true,
  });
}
