import {
  BillModel,
  NotificationDeviceModel,
  NotificationOutboxModel,
} from "../models";
import logger from "../config/logger.config";
import {
  resolveCategoryTtlSeconds,
  sendPushToDevices,
} from "./fcm.service";
import { dispatchNotification } from "./notification-dispatcher.service";

export async function processPendingOutbox(batchSize = 25) {
  const now = new Date();
  const pendingItems = await NotificationOutboxModel.find({
    status: { $in: ["pending", "failed"] },
    nextAttemptAt: { $lte: now },
  })
    .sort({ nextAttemptAt: 1 })
    .limit(batchSize)
    .exec();

  let sent = 0;
  let retried = 0;
  let dead = 0;

  for (const item of pendingItems) {
    if (item.expiresAt && item.expiresAt.getTime() <= now.getTime()) {
      await NotificationOutboxModel.updateOne(
        { _id: item._id },
        {
          $set: {
            status: "expired",
            lastError: "Notification expired before delivery",
          },
        },
      ).exec();
      continue;
    }

    const devices = await NotificationDeviceModel.find({
      userId: item.userId,
      isActive: true,
    })
      .select("pushToken provider")
      .lean()
      .exec();

    if (devices.length === 0) {
      await NotificationOutboxModel.updateOne(
        { _id: item._id },
        { $set: { status: "sent", sentAt: new Date(), attempts: item.attempts + 1 } },
      ).exec();
      sent += 1;
      continue;
    }

    const res = await sendPushToDevices(devices, {
      title: item.title,
      body: item.body,
      data: (item.data as Record<string, string>) ?? {},
      channelId:
        item.category === "security" || item.category === "verification"
          ? "finora_security"
          : "finora_default",
      ttlSeconds: resolveCategoryTtlSeconds(item.category),
      collapseKey:
        item.category === "bill" ? "finora_bill_reminder" : undefined,
    });

    const nextAttempts = item.attempts + 1;
    if (res.sentCount > 0 || res.failedCount === 0) {
      await NotificationOutboxModel.updateOne(
        { _id: item._id },
        {
          $set: {
            status: "sent",
            sentAt: new Date(),
            attempts: nextAttempts,
            lastError: res.errors[0] ?? null,
          },
        },
      ).exec();
      sent += 1;
    } else if (nextAttempts >= item.maxAttempts) {
      await NotificationOutboxModel.updateOne(
        { _id: item._id },
        {
          $set: {
            status: "dead",
            attempts: nextAttempts,
            lastError: res.errors[0] ?? "Max retry attempts exceeded",
          },
        },
      ).exec();
      dead += 1;
    } else {
      const backoffMs = Math.min(3600_000, 30_000 * Math.pow(2, nextAttempts));
      await NotificationOutboxModel.updateOne(
        { _id: item._id },
        {
          $set: {
            status: "failed",
            attempts: nextAttempts,
            nextAttemptAt: new Date(Date.now() + backoffMs),
            lastError: res.errors[0] ?? "Delivery failed",
          },
        },
      ).exec();
      retried += 1;
    }
  }

  return { processed: pendingItems.length, sent, retried, dead };
}

export async function runScheduledBillReminders() {
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const upcomingCutoff = new Date(now);
  upcomingCutoff.setUTCDate(upcomingCutoff.getUTCDate() + 3);

  const bills = await BillModel.find({
    status: "upcoming",
    deletedAt: null,
    dueDate: { $lte: upcomingCutoff },
  })
    .limit(100)
    .lean()
    .exec();

  let dispatched = 0;
  for (const bill of bills) {
    const dueKey = new Date(bill.dueDate).toISOString().slice(0, 10);
    const isOverdue = dueKey < dayKey;
    const isDueToday = dueKey === dayKey;

    try {
      const res = await dispatchNotification({
        userId: String(bill.userId),
        category: "bill",
        title: isOverdue
          ? `Overdue bill: ${bill.name}`
          : isDueToday
            ? `Bill due today: ${bill.name}`
            : `Upcoming bill: ${bill.name}`,
        body: `₹${bill.amount.toLocaleString("en-IN")} ${isOverdue ? "was due" : "is due"} on ${dueKey}.`,
        route: "/screens/bills",
        data: { billId: String(bill._id) },
        idempotencyKey: `bill_reminder:${String(bill._id)}:${dayKey}`,
      });
      if (!res.deduplicated && !res.skippedByPreference) {
        dispatched += 1;
      }
    } catch (err) {
      logger.warn("Bill reminder dispatch error", {
        billId: String(bill._id),
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  return { checkedBills: bills.length, dispatched };
}

let outboxTimer: NodeJS.Timeout | null = null;
let billReminderTimer: NodeJS.Timeout | null = null;
let outboxRunning = false;
let billsRunning = false;

export function startNotificationWorker(): void {
  if (outboxTimer || billReminderTimer) return;

  outboxTimer = setInterval(() => {
    if (outboxRunning) return;
    outboxRunning = true;
    void processPendingOutbox()
      .catch((err) => {
        logger.warn("Outbox worker cycle error", {
          error: err instanceof Error ? err.message : "Unknown error",
        });
      })
      .finally(() => {
        outboxRunning = false;
      });
  }, 60 * 1000);
  outboxTimer.unref();

  billReminderTimer = setInterval(() => {
    if (billsRunning) return;
    billsRunning = true;
    void runScheduledBillReminders()
      .catch((err) => {
        logger.warn("Bill reminder worker cycle error", {
          error: err instanceof Error ? err.message : "Unknown error",
        });
      })
      .finally(() => {
        billsRunning = false;
      });
  }, 6 * 60 * 60 * 1000);
  billReminderTimer.unref();

  logger.info("Notification background worker started");
}

export function stopNotificationWorker(): void {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (billReminderTimer) {
    clearInterval(billReminderTimer);
    billReminderTimer = null;
  }
}
