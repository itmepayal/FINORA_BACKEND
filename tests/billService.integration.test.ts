import mongoose, { Types } from "mongoose";
import os from "os";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import * as billService from "../src/services/bill.service";
import { runScheduledBillReminders } from "../src/services/notification.worker";
import {
  AppNotificationModel,
  BillModel,
  FinancialAccountModel,
  FinancialGoalModel,
  GoalAllocationModel,
  NotificationOutboxModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../src/models";

describe("Bills & Subscriptions — Replica Set Integration Tests", () => {
  let replSet: MongoMemoryReplSet;
  const userId = new Types.ObjectId().toString();
  const otherUserId = new Types.ObjectId().toString();
  let accountId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    const uri = replSet.getUri();
    await mongoose.connect(uri, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runtimeAdapters: { os },
    } as Record<string, unknown>);
    await Promise.all([
      BillModel.syncIndexes(),
      TransactionModel.syncIndexes(),
      NotificationOutboxModel.syncIndexes(),
    ]);
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      BillModel.deleteMany({}),
      FinancialAccountModel.deleteMany({}),
      FinancialGoalModel.deleteMany({}),
      GoalAllocationModel.deleteMany({}),
      TransactionCategoryModel.deleteMany({}),
      TransactionModel.deleteMany({}),
      NotificationOutboxModel.deleteMany({}),
      AppNotificationModel.deleteMany({}),
    ]);

    const acc = await FinancialAccountModel.create({
      userId: new Types.ObjectId(userId),
      name: "HDFC Savings",
      type: "bank",
      kind: "savings",
      currency: "INR",
      openingBalance: 10000,
      openingBalancePaise: 1000000,
      balance: 10000,
      isPrimary: true,
    });
    accountId = String(acc._id);

    await TransactionCategoryModel.create({
      userId: new Types.ObjectId(userId),
      name: "Bills",
      kind: "expense",
      icon: "receipt",
    });
  });

  describe("markBillPaid with replica set transactions", () => {
    it("rolls back cleanly and never leaves bill in 'paying' when goalReserved causes INSUFFICIENT_BALANCE", async () => {
      const goal = await FinancialGoalModel.create({
        userId: new Types.ObjectId(userId),
        name: "Emergency Fund",
        targetAmount: 20000,
        targetPaise: 2000000,
        savedAmount: 9500,
        savedPaise: 950000,
        status: "active",
      });
      await GoalAllocationModel.create({
        userId: new Types.ObjectId(userId),
        goalId: goal._id,
        accountId: new Types.ObjectId(accountId),
        direction: "allocate",
        amount: 9500,
        amountPaise: 950000,
        status: "posted",
      });

      const { bill } = await billService.createBill(userId, {
        name: "Internet Fiber",
        amount: 999,
        currency: "INR",
        dueDate: new Date().toISOString().slice(0, 10),
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 3,
        accountId,
      });

      await expect(
        billService.markBillPaid(userId, bill._id, {
          accountId,
          idempotencyKey: "pay-insufficient-1",
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: "INSUFFICIENT_BALANCE" });

      const fresh = await BillModel.findById(bill._id).lean().exec();
      expect(fresh?.status).toBe("upcoming");
      expect(fresh?.paidTransactionId).toBeNull();
      const txCount = await TransactionModel.countDocuments({ billId: bill._id });
      expect(txCount).toBe(0);
    });

    it("handles concurrent markBillPaid calls atomically (one succeeds, one rejects with 409) and supports idempotency replay", async () => {
      const { bill } = await billService.createBill(userId, {
        name: "Netflix",
        amount: 649,
        currency: "INR",
        dueDate: new Date().toISOString().slice(0, 10),
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 3,
        accountId,
      });

      const [r1, r2] = await Promise.allSettled([
        billService.markBillPaid(userId, bill._id, {
          accountId,
          idempotencyKey: "race-key-1",
        }),
        billService.markBillPaid(userId, bill._id, {
          accountId,
          idempotencyKey: "race-key-2",
        }),
      ]);

      const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
      const rejected = [r1, r2].filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const txCount = await TransactionModel.countDocuments({
        billId: bill._id,
        deletedAt: null,
      });
      expect(txCount).toBe(1);

      const successKey =
        r1.status === "fulfilled" ? "race-key-1" : "race-key-2";
      const replay = await billService.markBillPaid(userId, bill._id, {
        accountId,
        idempotencyKey: successKey,
      });
      expect(replay.replay).toBe(true);
    });

    it("enforces maxOccurrences without off-by-one and reverses cleanly on undoBillPayment", async () => {
      const { bill: b1 } = await billService.createBill(userId, {
        name: "Course EMI",
        amount: 500,
        currency: "INR",
        dueDate: new Date().toISOString().slice(0, 10),
        recurrence: "weekly",
        maxOccurrences: 2,
        isSubscription: false,
        reminderDays: 3,
        accountId,
      });

      const pay1 = await billService.markBillPaid(userId, b1._id, {
        accountId,
        idempotencyKey: "occ-1",
      });
      expect(pay1.nextRecurringBill).not.toBeNull();
      expect(pay1.nextRecurringBill?.occurrenceCount).toBe(2);

      // Undo payment on b1 -> removes b2, reverts b1 to upcoming with occurrenceCount 1
      const undo = await billService.undoBillPayment(userId, b1._id);
      expect(undo.undone).toBe(true);
      expect(undo.bill.status).toBe("upcoming");
      expect(undo.bill.occurrenceCount).toBe(1);

      const remainingNext = await BillModel.findById(pay1.nextRecurringBill!._id)
        .lean()
        .exec();
      expect(remainingNext?.deletedAt).not.toBeNull();

      // Re-pay b1 -> creates b2 again; move b2 dueDate to today and pay b2 -> no b3 created
      const repay1 = await billService.markBillPaid(userId, b1._id, {
        accountId,
        idempotencyKey: "occ-1-repay",
      });
      expect(repay1.nextRecurringBill).not.toBeNull();
      await BillModel.updateOne(
        { _id: repay1.nextRecurringBill!._id },
        { $set: { dueDate: new Date() } },
      ).exec();

      const pay2 = await billService.markBillPaid(
        userId,
        repay1.nextRecurringBill!._id,
        {
          accountId,
          idempotencyKey: "occ-2",
        },
      );
      expect(pay2.nextRecurringBill).toBeNull();
    });
  });

  describe("restoreBill", () => {
    it("enforces user ownership and blocks duplicate seriesId + cycleDueDate even under concurrency", async () => {
      const { bill } = await billService.createBill(userId, {
        name: "Spotify",
        amount: 119,
        currency: "INR",
        dueDate: "2026-12-20",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 3,
        accountId,
      });

      await billService.deleteBill(userId, bill._id);

      await expect(
        billService.restoreBill(otherUserId, bill._id),
      ).rejects.toMatchObject({ statusCode: 404, code: "BILL_NOT_FOUND" });

      // Create a second bill in the same series & cycleDueDate
      const dup = await BillModel.create({
        userId: new Types.ObjectId(userId),
        accountId: new Types.ObjectId(accountId),
        seriesId: new Types.ObjectId(bill.seriesId!),
        cycleDueDate: new Date(bill.cycleDueDate!),
        name: "Spotify",
        amount: 119,
        amountPaise: 11900,
        currency: "INR",
        dueDate: new Date("2026-12-20T00:00:00.000Z"),
        status: "upcoming",
        isSubscription: true,
        subscriptionStatus: "active",
        recurrence: "monthly",
        reminderDays: 3,
      });

      await expect(
        billService.restoreBill(userId, bill._id),
      ).rejects.toMatchObject({ statusCode: 409, code: "BILL_RESTORE_CONFLICT" });

      // Remove dup and test concurrent restoreBill calls on two deleted docs with same seriesId+cycleDueDate
      await BillModel.deleteOne({ _id: dup._id }).exec();
      const deletedSibling = await BillModel.create({
        userId: new Types.ObjectId(userId),
        accountId: new Types.ObjectId(accountId),
        seriesId: new Types.ObjectId(bill.seriesId!),
        cycleDueDate: new Date(bill.cycleDueDate!),
        name: "Spotify Sibling",
        amount: 119,
        amountPaise: 11900,
        currency: "INR",
        dueDate: new Date("2026-12-20T00:00:00.000Z"),
        status: "paid",
        isSubscription: true,
        subscriptionStatus: "active",
        recurrence: "monthly",
        reminderDays: 3,
        deletedAt: new Date(),
      });

      const [res1, res2] = await Promise.allSettled([
        billService.restoreBill(userId, bill._id),
        billService.restoreBill(userId, String(deletedSibling._id)),
      ]);
      const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
      const rejected = [res1, res2].filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        statusCode: 409,
        code: "BILL_RESTORE_CONFLICT",
      });
    });

    it("lists soft-deleted bills via getDeletedBills scoped by userId and removes from trash after restore", async () => {
      const { bill: userBill } = await billService.createBill(userId, {
        name: "iCloud+",
        amount: 219,
        currency: "INR",
        dueDate: "2026-12-22",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 3,
        vendor: "Apple",
        accountId,
      });
      await billService.deleteBill(userId, userBill._id);

      const otherTrash = await billService.getDeletedBills(otherUserId);
      expect(otherTrash.items).toHaveLength(0);

      const trashBefore = await billService.getDeletedBills(userId);
      expect(trashBefore.items).toHaveLength(1);
      expect(trashBefore.items[0]._id).toBe(userBill._id);
      expect(trashBefore.items[0].deletedAt).toBeTruthy();

      await billService.restoreBill(userId, userBill._id);

      const trashAfter = await billService.getDeletedBills(userId);
      expect(trashAfter.items).toHaveLength(0);
    });
  });

  describe("Notification outbox dedupe, snooze, and trial reminders", () => {
    it("deduplicates reminders, re-fires after snooze expires, and skips deleted/paused/cancelled/expired trials", async () => {
      const due = new Date("2026-12-20T00:00:00.000Z");
      const { bill: activeBill } = await billService.createBill(userId, {
        name: "Gym",
        amount: 1500,
        currency: "INR",
        dueDate: "2026-12-20",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 3,
        trialEndsAt: "2026-12-19",
        accountId,
      });

      // Expired trial, paused, cancelled, deleted should NOT dispatch trial reminders
      const paused = await billService.createBill(userId, {
        name: "Paused Trial",
        amount: 500,
        currency: "INR",
        dueDate: "2026-12-25",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 5,
        trialEndsAt: "2026-12-19",
        accountId,
      });
      await billService.pauseSubscription(userId, paused.bill._id);

      const cancelled = await billService.createBill(userId, {
        name: "Cancelled Trial",
        amount: 500,
        currency: "INR",
        dueDate: "2026-12-25",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 5,
        trialEndsAt: "2026-12-19",
        accountId,
      });
      await billService.cancelSubscription(userId, cancelled.bill._id, "Too pricey");

      await billService.createBill(userId, {
        name: "Expired Trial",
        amount: 500,
        currency: "INR",
        dueDate: "2026-12-25",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 5,
        trialEndsAt: "2026-12-15",
        accountId,
      });

      const deleted = await billService.createBill(userId, {
        name: "Deleted Trial",
        amount: 500,
        currency: "INR",
        dueDate: "2026-12-25",
        recurrence: "monthly",
        isSubscription: true,
        reminderDays: 5,
        trialEndsAt: "2026-12-19",
        accountId,
      });
      await billService.deleteBill(userId, deleted.bill._id);

      const now1 = new Date("2026-12-18T06:00:00.000Z");
      const firstRun = await runScheduledBillReminders(now1);
      // Only activeBill should dispatch: 1 trial + 1 upcoming = 2
      expect(firstRun.dispatched).toBe(2);

      // Second run at same time should deduplicate completely
      const secondRun = await runScheduledBillReminders(now1);
      expect(secondRun.dispatched).toBe(0);

      // Snooze activeBill for 1 day from now1 (set snoozedUntil explicitly relative to now1)
      const snoozeUntil = new Date(now1.getTime() + 86400000);
      await BillModel.updateOne(
        { _id: activeBill._id },
        { $set: { snoozedUntil: snoozeUntil } },
      ).exec();

      // Before snooze expires: 0 dispatched
      const duringSnooze = await runScheduledBillReminders(
        new Date(snoozeUntil.getTime() - 60000),
      );
      expect(duringSnooze.dispatched).toBe(0);

      // After snooze expires: re-fires upcoming reminder!
      const afterSnooze = await runScheduledBillReminders(
        new Date(snoozeUntil.getTime() + 60000),
      );
      expect(afterSnooze.dispatched).toBe(1);
      expect(due.getUTCDate()).toBe(20);
    });
  });
});
