import { Types } from "mongoose";
import logger from "../config/logger.config";
import {
  AppNotificationModel,
  NotificationDeviceModel,
  NotificationOutboxModel,
  UserPreferencesModel,
} from "../models";
import {
  resolveCategoryTtlSeconds,
  sendPushToDevices,
} from "./fcm.service";

export type NotificationCategory =
  | "transaction"
  | "transfer"
  | "budget"
  | "goal"
  | "bill"
  | "security"
  | "verification"
  | "general";

export interface DispatchNotificationInput {
  userId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  route?: string;
  data?: Record<string, string>;
  idempotencyKey?: string;
  critical?: boolean;
}

export async function dispatchNotification(input: DispatchNotificationInput) {
  const userObjId = new Types.ObjectId(input.userId);

  // Deduplicate if idempotencyKey already exists in outbox
  if (input.idempotencyKey) {
    const existingOutbox = await NotificationOutboxModel.findOne({
      userId: userObjId,
      idempotencyKey: input.idempotencyKey,
    })
      .lean()
      .exec();
    if (existingOutbox) {
      return { deduplicated: true, outboxId: String(existingOutbox._id) };
    }
  }

  // Respect user notification preferences (except security-critical events)
  if (!input.critical) {
    const prefs = await UserPreferencesModel.findOne({ userId: userObjId })
      .select("notifications")
      .lean()
      .exec();
    if (prefs && prefs.notifications === false) {
      return { skippedByPreference: true };
    }
  }

  // Persist in-app notification
  const notification = await AppNotificationModel.create({
    userId: userObjId,
    title: input.title,
    body: input.body,
    route: input.route ?? "/screens/notifications",
  });

  const payloadData: Record<string, string> = {
    ...(input.data ?? {}),
    category: input.category,
    route: input.route ?? "/screens/notifications",
    notificationId: String(notification._id),
  };

  const ttlSeconds = resolveCategoryTtlSeconds(input.category);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  let outbox;
  try {
    outbox = await NotificationOutboxModel.create({
      userId: userObjId,
      notificationId: notification._id,
      idempotencyKey: input.idempotencyKey ?? null,
      category: input.category,
      title: input.title,
      body: input.body,
      data: payloadData,
      status: "pending",
      attempts: 0,
      maxAttempts: 5,
      nextAttemptAt: new Date(),
      expiresAt,
    });
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      return { deduplicated: true };
    }
    throw err;
  }

  const devices = await NotificationDeviceModel.find({
    userId: userObjId,
    isActive: true,
  })
    .select("pushToken provider")
    .lean()
    .exec();

  if (devices.length === 0) {
    await NotificationOutboxModel.updateOne(
      { _id: outbox._id },
      { $set: { status: "sent", sentAt: new Date(), attempts: 1 } },
    ).exec();
    return {
      notificationId: String(notification._id),
      outboxId: String(outbox._id),
      sentCount: 0,
      noActiveDevices: true,
    };
  }

  const pushRes = await sendPushToDevices(devices, {
    title: input.title,
    body: input.body,
    data: payloadData,
    channelId:
      input.category === "security" || input.category === "verification"
        ? "finora_security"
        : "finora_default",
    ttlSeconds,
    collapseKey:
      input.category === "bill" ? "finora_bill_reminder" : undefined,
  });

  if (pushRes.sentCount > 0 || pushRes.failedCount === 0) {
    await NotificationOutboxModel.updateOne(
      { _id: outbox._id },
      {
        $set: {
          status: "sent",
          sentAt: new Date(),
          attempts: 1,
          lastError: pushRes.errors[0] ?? null,
        },
      },
    ).exec();
  } else {
    const backoffMs = 30 * 1000;
    await NotificationOutboxModel.updateOne(
      { _id: outbox._id },
      {
        $set: {
          status: "failed",
          attempts: 1,
          nextAttemptAt: new Date(Date.now() + backoffMs),
          lastError: pushRes.errors[0] ?? "Push delivery failed",
        },
      },
    ).exec();
    logger.warn("Notification push queued for retry", {
      outboxId: String(outbox._id),
      error: pushRes.errors[0],
    });
  }

  return {
    notificationId: String(notification._id),
    outboxId: String(outbox._id),
    sentCount: pushRes.sentCount,
    failedCount: pushRes.failedCount,
  };
}
