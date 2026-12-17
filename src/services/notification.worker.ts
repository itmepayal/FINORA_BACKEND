import {
  BillModel,
  NotificationDeviceModel,
  NotificationOutboxModel,
} from "../models";
import logger from "../config/logger.config";
import { daysUntilDueIst, toIstDateKey } from "../utils/istDate";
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

const MAX_OVERDUE_REMINDER_DAYS = 7;

export async function runScheduledBillReminders(now: Date = new Date()) {
  const todayKey = toIstDateKey(now);
  const batchSize = 100;
  let lastId: unknown = null;
  let checkedBills = 0;
  let dispatched = 0;

  while (true) {
    const query: Record<string, unknown> = {
      status: "upcoming",
      deletedAt: null,
      subscriptionStatus: { $nin: ["paused", "cancelled"] },
    };
    if (lastId) {
      query._id = { $gt: lastId };
    }

    const bills = await BillModel.find(query)
      .sort({ _id: 1 })
      .limit(batchSize)
      .lean()
      .exec();

    if (bills.length === 0) break;
    lastId = bills[bills.length - 1]._id;
    checkedBills += bills.length;

    for (const bill of bills) {
      if (bill.snoozedUntil && new Date(bill.snoozedUntil).getTime() > now.getTime()) {
        continue;
      }

      if (bill.trialEndsAt) {
        const trialDate = new Date(bill.trialEndsAt);
        const trialKey = trialDate.toISOString().slice(0, 10);
        const daysToTrialEnd = daysUntilDueIst(trialDate, now);
        const trialReminderDays =
          typeof bill.reminderDays === "number" && bill.reminderDays >= 0
            ? bill.reminderDays
            : 3;
        if (daysToTrialEnd >= 0 && daysToTrialEnd <= trialReminderDays) {
          try {
            const trialRes = await dispatchNotification({
              userId: String(bill.userId),
              category: "bill",
              title: `Trial ending soon: ${bill.name}`,
              body: `Your free trial ends on ${trialKey} (₹${bill.amount.toLocaleString("en-IN")}).`,
              route: "/screens/bills",
              data: { billId: String(bill._id) },
              idempotencyKey: `bill_trial:${String(bill._id)}:${trialKey}`,
            });
            if (!trialRes.deduplicated && !trialRes.skippedByPreference) {
              dispatched += 1;
            }
          } catch (err) {
            logger.warn("Bill trial reminder dispatch error", {
              billId: String(bill._id),
              error: err instanceof Error ? err.message : "Unknown error",
            });
          }
        }
      }

      const due = new Date(bill.dueDate);
      const dueKey = due.toISOString().slice(0, 10);
      const daysUntilDue = daysUntilDueIst(due, now);
      const reminderDays =
        typeof bill.reminderDays === "number" && bill.reminderDays >= 0
          ? bill.reminderDays
          : 3;

      let reminderType: "upcoming" | "due_day" | "overdue" | null = null;
      if (daysUntilDue < 0) {
        if (Math.abs(daysUntilDue) <= MAX_OVERDUE_REMINDER_DAYS) {
          reminderType = "overdue";
        }
      } else if (daysUntilDue === 0) {
        reminderType = "due_day";
      } else if (daysUntilDue <= reminderDays) {
        reminderType = "upcoming";
      }

      if (!reminderType) continue;

      const snoozeSuffix = bill.snoozedUntil
        ? `:snoozed:${new Date(bill.snoozedUntil).toISOString().slice(0, 10)}`
        : "";
      const idempotencyKey =
        reminderType === "overdue"
          ? `bill_reminder:${String(bill._id)}:${dueKey}:overdue:${todayKey}`
          : `bill_reminder:${String(bill._id)}:${dueKey}:${reminderType}${snoozeSuffix}`;

      try {
        const res = await dispatchNotification({
          userId: String(bill.userId),
          category: "bill",
          title:
            reminderType === "overdue"
              ? `Overdue bill: ${bill.name}`
              : reminderType === "due_day"
                ? `Bill due today: ${bill.name}`
                : `Upcoming bill: ${bill.name}`,
          body: `₹${bill.amount.toLocaleString("en-IN")} ${reminderType === "overdue" ? "was due" : "is due"} on ${dueKey}.`,
          route: "/screens/bills",
          data: { billId: String(bill._id) },
          idempotencyKey,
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

    if (bills.length < batchSize) break;
  }

  return { checkedBills, dispatched };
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
  }, 60 * 60 * 1000);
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
