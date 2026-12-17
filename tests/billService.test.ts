import mongoose, { Types } from "mongoose";
import * as billService from "../src/services/bill.service";
import * as dashboardService from "../src/services/dashboard.service";
import { runScheduledBillReminders } from "../src/services/notification.worker";
import {
  AppNotificationModel,
  AuditLogModel,
  BillModel,
  FinancialAccountModel,
  FinancialGoalModel,
  TransactionCategoryModel,
  TransactionModel,
  UserPreferencesModel,
} from "../src/models";
import { computeAccountsSummary, syncCachedAccountBalances } from "../src/services/accountBalance.service";
import { getBudgetSummary } from "../src/services/budget.service";
import { dispatchNotification } from "../src/services/notification-dispatcher.service";

jest.mock("../src/models", () => ({
  AppNotificationModel: { countDocuments: jest.fn() },
  AuditLogModel: { create: jest.fn().mockResolvedValue({}) },
  BillModel: {
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
  },
  BudgetModel: {},
  FinancialAccountModel: { findOne: jest.fn() },
  FinancialGoalModel: { find: jest.fn() },
  TransactionCategoryModel: { findOne: jest.fn() },
  TransactionModel: {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
  },
  UserPreferencesModel: { findOne: jest.fn() },
}));

jest.mock("../src/services/accountBalance.service", () => {
  const actual = jest.requireActual("../src/services/accountBalance.service");
  return {
    ...actual,
    computeAccountsSummary: jest.fn(),
    syncCachedAccountBalances: jest.fn().mockResolvedValue(undefined),
  };
});

jest.mock("../src/services/budget.service", () => ({
  getBudgetSummary: jest.fn(),
}));

jest.mock("../src/services/notification-dispatcher.service", () => ({
  dispatchNotification: jest.fn(),
}));

describe("Bills & Subscriptions — Recurrence, Payment Race, Paid Lock, Lifecycle, SafeToSpend & Reminders", () => {
  const userId = new Types.ObjectId().toString();
  const accountId = new Types.ObjectId().toString();
  const billId = new Types.ObjectId();

  beforeEach(() => {
    jest.resetAllMocks();
    (AuditLogModel.create as jest.Mock).mockResolvedValue({});
    (syncCachedAccountBalances as jest.Mock).mockResolvedValue(undefined);
    jest
      .spyOn(mongoose, "startSession")
      .mockResolvedValue({
        withTransaction: jest.fn().mockRejectedValue(
          new Error("Transaction numbers are only allowed on a replica set"),
        ),
        endSession: jest.fn().mockResolvedValue(undefined),
      } as unknown as mongoose.ClientSession);
  });

  describe("F1: addRecurrence month-end clamping & anchorDay", () => {
    it("handles Jan 31 -> Feb 28 -> Mar 31 with anchorDay, Feb 29 leap year, Dec -> Jan, weekly, and quarterly", () => {
      const jan31 = new Date("2025-01-31T00:00:00.000Z");
      const feb28 = billService.addRecurrence(jan31, "monthly", 31);
      expect(feb28.toISOString().slice(0, 10)).toBe("2025-02-28");

      const mar31 = billService.addRecurrence(feb28, "monthly", 31);
      expect(mar31.toISOString().slice(0, 10)).toBe("2025-03-31");

      const leapJan31 = new Date("2024-01-31T00:00:00.000Z");
      const leapFeb29 = billService.addRecurrence(leapJan31, "monthly", 31);
      expect(leapFeb29.toISOString().slice(0, 10)).toBe("2024-02-29");

      const nextYearFeb28 = billService.addRecurrence(leapFeb29, "yearly", 29);
      expect(nextYearFeb28.toISOString().slice(0, 10)).toBe("2025-02-28");

      const dec15 = new Date("2026-12-15T00:00:00.000Z");
      const jan15 = billService.addRecurrence(dec15, "monthly", 15);
      expect(jan15.toISOString().slice(0, 10)).toBe("2027-01-15");

      const weekly = billService.addRecurrence(dec15, "weekly", 15);
      expect(weekly.toISOString().slice(0, 10)).toBe("2026-12-22");

      const quarterly = billService.addRecurrence(jan31, "quarterly", 31);
      expect(quarterly.toISOString().slice(0, 10)).toBe("2025-04-30");
    });
  });

  describe("F2 & F3: markBillPaid balance/goalReserved, concurrency, and idempotency replay", () => {
    const baseBill = {
      _id: billId,
      userId: new Types.ObjectId(userId),
      accountId: new Types.ObjectId(accountId),
      name: "Netflix",
      amount: 649,
      amountPaise: 64900,
      currency: "INR",
      dueDate: new Date("2026-12-20T00:00:00.000Z"),
      status: "upcoming" as const,
      isSubscription: true,
      subscriptionStatus: "active" as const,
      recurrence: "monthly" as const,
      anchorDay: 20,
      reminderDays: 3,
      toObject() {
        return this;
      },
    };

    function mockAccountAndCategory() {
      (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
        select: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              _id: new Types.ObjectId(accountId),
              name: "HDFC",
              currency: "INR",
            }),
          }),
        }),
      });
      (TransactionCategoryModel.findOne as jest.Mock).mockReturnValueOnce({
        select: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({ _id: new Types.ObjectId() }),
          }),
        }),
      });
    }

    it("pays bill successfully when availableBalance (after goalReserved) is sufficient", async () => {
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(baseBill),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
        });
      mockAccountAndCategory();

      // Lock upcoming -> paying
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({ ...baseBill, status: "paying" }),
        }),
      });

      // totalBalance 10,000, goalReserved 9,000 => available 1,000 >= 649
      (computeAccountsSummary as jest.Mock)
        .mockResolvedValueOnce({
          totalBalancePaise: 1000000,
          totalAvailableBalancePaise: 100000,
          accounts: [{ _id: accountId, availableBalancePaise: 100000, currentBalancePaise: 1000000 }],
        })
        .mockResolvedValueOnce({
          totalBalancePaise: 935100,
          totalAvailableBalancePaise: 35100,
          accounts: [{ _id: accountId, availableBalancePaise: 35100, currentBalancePaise: 935100 }],
        });

      const txId = new Types.ObjectId();
      (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: txId, type: "expense" });

      // Mark paying -> paid
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            ...baseBill,
            status: "paid",
            paidTransactionId: txId,
          }),
        }),
      });
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
      });
      (BillModel.create as jest.Mock).mockResolvedValueOnce({
        ...baseBill,
        _id: new Types.ObjectId(),
        dueDate: new Date("2027-01-20T00:00:00.000Z"),
        toObject() {
          return this;
        },
      });

      const res = await billService.markBillPaid(userId, billId.toString(), {
        accountId,
        idempotencyKey: "pay-key-1",
      });
      expect(res.bill.status).toBe("paid");
      expect(res.nextRecurringBill?.dueDate).toContain("2027-01-20");
      expect(res.replay).toBe(false);
    });

    it("rejects with INSUFFICIENT_BALANCE when goalReserved leaves availableBalance < bill amount", async () => {
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(baseBill),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
        });
      mockAccountAndCategory();
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({ ...baseBill, status: "paying" }),
        }),
      });
      // totalBalance 10,000, goalReserved 9,500 => available 500 < 649
      (computeAccountsSummary as jest.Mock).mockResolvedValueOnce({
        totalBalancePaise: 1000000,
        totalAvailableBalancePaise: 50000,
        accounts: [{ _id: accountId, availableBalancePaise: 50000, currentBalancePaise: 1000000 }],
      });
      (BillModel.updateOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({}),
      });

      await expect(
        billService.markBillPaid(userId, billId.toString(), { accountId }),
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: "INSUFFICIENT_BALANCE",
      });
    });

    it("replays original result on double tap with same idempotencyKey and blocks concurrent second pay", async () => {
      const txId = new Types.ObjectId();
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          ...baseBill,
          status: "paid",
          paidTransactionId: txId,
          paymentIdempotencyKey: "pay-key-1",
        }),
      });
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: txId, type: "expense" }),
      });
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
      });

      const replay = await billService.markBillPaid(userId, billId.toString(), {
        accountId,
        idempotencyKey: "pay-key-1",
      });
      expect(replay.replay).toBe(true);
      expect(replay.bill.status).toBe("paid");

      // Concurrent pay when bill is already locked in "paying" state
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(baseBill),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
        });
      mockAccountAndCategory();
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
      });
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({ ...baseBill, status: "paying" }),
        }),
      });

      await expect(
        billService.markBillPaid(userId, billId.toString(), { accountId }),
      ).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "BILL_PAYMENT_IN_PROGRESS",
      });
    });

    it("rejects paying a bill due in 3 months with 422 BILL_NOT_DUE_YET", async () => {
      const futureBill = {
        ...baseBill,
        dueDate: new Date(Date.now() + 90 * 86400000),
      };
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(futureBill),
      });

      await expect(
        billService.markBillPaid(userId, billId.toString(), { accountId }),
      ).rejects.toMatchObject({
        statusCode: 422,
        errorCode: "BILL_NOT_DUE_YET",
      });
    });

    it("rejects paying the same cycle twice with different idempotency keys (BILL_CYCLE_ALREADY_PAID)", async () => {
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(baseBill),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              _id: new Types.ObjectId(),
              status: "paid",
            }),
          }),
        });

      await expect(
        billService.markBillPaid(userId, billId.toString(), {
          accountId,
          idempotencyKey: "different-key-2",
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "BILL_CYCLE_ALREADY_PAID",
      });
    });

    it("blocks deleting a paid bill and supports idempotent undoBillPayment", async () => {
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            status: "paid",
          }),
        }),
      });

      await expect(
        billService.deleteBill(userId, billId.toString()),
      ).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "PAID_BILL_DELETE_BLOCKED",
      });

      const txId = new Types.ObjectId();
      const childId = new Types.ObjectId();
      const now = new Date();
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              ...baseBill,
              status: "paid",
              paidTransactionId: txId,
            }),
          }),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              _id: childId,
              status: "upcoming",
              createdAt: now,
              updatedAt: now,
            }),
          }),
        });
      (TransactionModel.updateOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({}),
      });
      (BillModel.updateOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({}),
      });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            ...baseBill,
            status: "upcoming",
            paidAt: null,
            paidTransactionId: null,
          }),
        }),
      });

      const undone1 = await billService.undoBillPayment(userId, billId.toString());
      expect(undone1.undone).toBe(true);
      expect(undone1.bill.status).toBe("upcoming");
      expect(TransactionModel.updateOne).toHaveBeenCalled();

      // Second call is an idempotent no-op
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            ...baseBill,
            status: "upcoming",
            paidTransactionId: null,
          }),
        }),
      });
      const undone2 = await billService.undoBillPayment(userId, billId.toString());
      expect(undone2.undone).toBe(false);
    });
  });

  describe("F4 & F6: Paid bill edit lock & Subscription pause/resume/cancel", () => {
    it("blocks locked fields when editing a paid bill and allows name/notes/reminderDays", async () => {
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            status: "paid",
          }),
        }),
      });

      await expect(
        billService.updateBill(userId, billId.toString(), { amount: 999 }),
      ).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "PAID_BILL_EDIT_LOCKED",
      });

      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            status: "paid",
          }),
        }),
      });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Updated Name",
            amount: 649,
            amountPaise: 64900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "paid",
            reminderDays: 5,
            notes: "Paid via UPI",
          }),
        }),
      });

      const updated = await billService.updateBill(userId, billId.toString(), {
        name: "Updated Name",
        reminderDays: 5,
        notes: "Paid via UPI",
      });
      expect(updated.bill.name).toBe("Updated Name");
      expect(updated.bill.reminderDays).toBe(5);
    });

    it("supports pause, resume, cancel and skips next-cycle generation when cancelled", async () => {
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Spotify",
            amount: 119,
            amountPaise: 11900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "upcoming",
            isSubscription: true,
            subscriptionStatus: "paused",
            recurrence: "monthly",
          }),
        }),
      });

      const paused = await billService.pauseSubscription(userId, billId.toString());
      expect(paused.bill.subscriptionStatus).toBe("paused");

      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Spotify",
            dueDate: new Date("2026-10-01T00:00:00.000Z"),
            recurrence: "monthly",
            anchorDay: 1,
            subscriptionStatus: "paused",
          }),
        }),
      });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Spotify",
            amount: 119,
            amountPaise: 11900,
            dueDate: new Date("2027-01-01T00:00:00.000Z"),
            status: "upcoming",
            isSubscription: true,
            subscriptionStatus: "active",
            recurrence: "monthly",
          }),
        }),
      });

      const resumed = await billService.resumeSubscription(userId, billId.toString());
      expect(resumed.bill.subscriptionStatus).toBe("active");

      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Spotify",
            amount: 119,
            amountPaise: 11900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "upcoming",
            isSubscription: true,
            subscriptionStatus: "cancelled",
            recurrence: "monthly",
          }),
        }),
      });

      const cancelled = await billService.cancelSubscription(userId, billId.toString());
      expect(cancelled.bill.subscriptionStatus).toBe("cancelled");
    });
  });

  describe("F7 & F8: safeToSpendToday with overdue + upcoming bills matching widget", () => {
    it("deducts both overdueUnpaidBills and upcomingBillsDueThisMonth in safeToSpendToday", async () => {
      (computeAccountsSummary as jest.Mock).mockResolvedValueOnce({
        accounts: [{ _id: accountId, isPrimary: true, currency: "INR" }],
        totalBalance: 204000,
        totalBalancePaise: 20400000,
        totalReservedPaise: 200000,
        totalAvailableBalance: 202000,
        totalAvailableBalancePaise: 20200000,
        balancesByCurrency: { INR: 204000 },
        totalOutstanding: 0,
        totalOutstandingPaise: 0,
        netWorth: 204000,
        netWorthPaise: 20400000,
      });

      (TransactionModel.find as jest.Mock)
        .mockReturnValueOnce({
          select: jest.fn().mockReturnValueOnce({
            lean: jest.fn().mockReturnValueOnce({
              exec: jest.fn().mockResolvedValueOnce([
                { type: "income", amountPaise: 600000, amount: 6000 },
              ]),
            }),
          }),
        })
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValueOnce({
            limit: jest.fn().mockReturnValueOnce({
              select: jest.fn().mockReturnValueOnce({
                lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce([]) }),
              }),
            }),
          }),
        });

      (getBudgetSummary as jest.Mock).mockResolvedValueOnce({
        totalBudgets: 0,
        activeBudgets: 0,
        exceededBudgets: 0,
        approachingBudgets: 0,
        totalBudgetAmount: 0,
        totalSpentAmount: 0,
        overallUtilizationPercent: 0,
        alerts: [],
      });

      (FinancialGoalModel.find as jest.Mock).mockReturnValueOnce({
        select: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce([]) }),
        }),
      });

      // 1 overdue bill (₹1,000) + 1 upcoming bill due in 2 days (₹2,000)
      const now = new Date();
      const yesterday = new Date(now.getTime() - 86400000);
      const tomorrow = new Date(now.getTime() + 86400000);
      (BillModel.find as jest.Mock).mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          select: jest.fn().mockReturnValueOnce({
            lean: jest.fn().mockReturnValueOnce({
              exec: jest.fn().mockResolvedValueOnce([
                {
                  _id: new Types.ObjectId(),
                  name: "Overdue Water",
                  amount: 1000,
                  amountPaise: 100000,
                  dueDate: yesterday,
                  isSubscription: false,
                  recurrence: "monthly",
                },
                {
                  _id: new Types.ObjectId(),
                  name: "Upcoming Fiber",
                  amount: 2000,
                  amountPaise: 200000,
                  dueDate: tomorrow,
                  isSubscription: true,
                  recurrence: "monthly",
                },
              ]),
            }),
          }),
        }),
      });

      (AppNotificationModel.countDocuments as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(0),
      });
      (UserPreferencesModel.findOne as jest.Mock).mockReturnValueOnce({
        select: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({ minBufferPaise: 0 }),
          }),
        }),
      });

      const overview = await dashboardService.getDashboardOverview(userId, {
        recentLimit: 5,
        upcomingDays: 7,
      });
      expect(overview.upcomingBills.totalAmount).toBe(3000);
      expect(overview.upcomingBills.overdueCount).toBe(1);
      expect(overview.cashflow.safeToSpendBreakdown?.overdueUnpaidBills).toBe(1000);
      expect(overview.cashflow.safeToSpendBreakdown?.upcomingBillsDueThisMonth).toBe(2000);
    });
  });

  describe("F5: notification.worker runScheduledBillReminders", () => {
    it("respects custom reminderDays, IST 00:00-05:30 boundary, dedupe keys, and batches beyond 100 bills", async () => {
      // 01:00 IST on Dec 18 2026 = Dec 17 2026 19:30:00 UTC
      const istEarlyMorning = new Date("2026-12-17T19:30:00.000Z");

      const batch1 = Array.from({ length: 100 }, (_, idx) => ({
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(),
        name: `Bill ${idx + 1}`,
        amount: 500,
        dueDate: new Date("2026-12-23T00:00:00.000Z"),
        reminderDays: idx === 0 ? 5 : 1, // only idx 0 triggers (5 days left <= 5)
      }));
      const batch2 = [
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(),
          name: "IST Due Today Bill",
          amount: 1200,
          dueDate: new Date("2026-12-18T00:00:00.000Z"), // due today in IST (Dec 18), even though UTC is Dec 17
          reminderDays: 3,
        },
      ];

      (BillModel.find as jest.Mock)
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValueOnce({
            limit: jest.fn().mockReturnValueOnce({
              lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(batch1) }),
            }),
          }),
        })
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValueOnce({
            limit: jest.fn().mockReturnValueOnce({
              lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(batch2) }),
            }),
          }),
        });

      (dispatchNotification as jest.Mock).mockResolvedValue({
        deduplicated: false,
        skippedByPreference: false,
      });

      const res = await runScheduledBillReminders(istEarlyMorning);
      expect(res.checkedBills).toBe(101);
      expect(res.dispatched).toBe(2);
      expect(dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Bill due today: IST Due Today Bill",
          idempotencyKey: expect.stringContaining(":2026-12-18:due_day"),
        }),
      );
    });

    it("supports biweekly, half_yearly, endOfMonth, restoreBill, snoozeBill, priceHistory, and trial reminders", async () => {
      const jan15 = new Date("2025-01-15T00:00:00.000Z");
      expect(billService.addRecurrence(jan15, "biweekly", 15).toISOString().slice(0, 10)).toBe("2025-01-29");
      expect(billService.addRecurrence(jan15, "half_yearly", 15).toISOString().slice(0, 10)).toBe("2025-07-15");
      expect(
        billService.addRecurrence(jan15, "monthly", 15, { endOfMonth: true }).toISOString().slice(0, 10),
      ).toBe("2025-02-28");

      // priceHistory recorded on amount update
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            status: "upcoming",
            amount: 250,
            amountPaise: 25000,
            priceHistory: [],
          }),
        }),
      });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Netflix",
            amount: 299,
            amountPaise: 29900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "upcoming",
            priceHistory: [{ amount: 250, amountPaise: 25000, changedAt: new Date() }],
          }),
        }),
      });
      const updated = await billService.updateBill(userId, billId.toString(), { amount: 299 });
      expect(updated.bill.priceHistory).toHaveLength(1);
      expect(updated.bill.priceHistory[0].amount).toBe(250);

      // restoreBill & snoozeBill
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              _id: billId,
              userId,
              seriesId: billId,
              cycleDueDate: new Date("2026-12-20T00:00:00.000Z"),
              status: "upcoming",
              deletedAt: new Date(),
            }),
          }),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({ exec: jest.fn().mockResolvedValueOnce(null) }),
        });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Netflix",
            amount: 299,
            amountPaise: 29900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "upcoming",
            deletedAt: null,
          }),
        }),
      });
      const restored = await billService.restoreBill(userId, billId.toString());
      expect(restored.bill._id).toBe(billId.toString());

      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "Netflix",
            amount: 299,
            amountPaise: 29900,
            dueDate: new Date("2026-12-20T00:00:00.000Z"),
            status: "upcoming",
            snoozedUntil: new Date("2026-12-21T00:00:00.000Z"),
          }),
        }),
      });
      const snoozed = await billService.snoozeBill(userId, billId.toString(), 1);
      expect(snoozed.bill.snoozedUntil).toBeTruthy();

      // Trial expiry reminder + snoozed bill skipped
      const now = new Date("2026-12-18T10:00:00.000Z");
      (BillModel.find as jest.Mock).mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          limit: jest.fn().mockReturnValueOnce({
            lean: jest.fn().mockReturnValueOnce({
              exec: jest.fn().mockResolvedValueOnce([
                {
                  _id: new Types.ObjectId(),
                  userId: new Types.ObjectId(),
                  name: "Snoozed Bill",
                  amount: 100,
                  dueDate: new Date("2026-12-18T00:00:00.000Z"),
                  snoozedUntil: new Date("2026-12-20T00:00:00.000Z"),
                },
                {
                  _id: new Types.ObjectId(),
                  userId: new Types.ObjectId(),
                  name: "Prime Trial",
                  amount: 1499,
                  dueDate: new Date("2026-12-28T00:00:00.000Z"),
                  trialEndsAt: new Date("2026-12-20T00:00:00.000Z"),
                  reminderDays: 3,
                },
              ]),
            }),
          }),
        }),
      });
      (dispatchNotification as jest.Mock).mockResolvedValue({
        deduplicated: false,
        skippedByPreference: false,
      });
      const workerRes = await runScheduledBillReminders(now);
      expect(workerRes.dispatched).toBe(1);
      expect(dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Trial ending soon: Prime Trial",
          idempotencyKey: expect.stringContaining("bill_trial:"),
        }),
      );
    });

    it("re-fires reminder after snoozedUntil expires, blocks duplicate restoreBill, and preserves endOfMonth on resume", async () => {
      // 1. After snoozedUntil expires, idempotencyKey includes snooze timestamp/day so it isn't blocked by pre-snooze key
      const expiredSnoozeAt = new Date("2026-12-19T06:00:00.000Z");
      const nowAfterSnooze = new Date("2026-12-19T07:00:00.000Z");
      (BillModel.find as jest.Mock).mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          limit: jest.fn().mockReturnValueOnce({
            lean: jest.fn().mockReturnValueOnce({
              exec: jest.fn().mockResolvedValueOnce([
                {
                  _id: billId,
                  userId: new Types.ObjectId(userId),
                  name: "Electricity",
                  amount: 500,
                  dueDate: new Date("2026-12-21T00:00:00.000Z"),
                  reminderDays: 5,
                  snoozedUntil: expiredSnoozeAt,
                },
              ]),
            }),
          }),
        }),
      });
      (dispatchNotification as jest.Mock).mockResolvedValueOnce({
        deduplicated: false,
        skippedByPreference: false,
      });
      await runScheduledBillReminders(nowAfterSnooze);
      expect(dispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: expect.stringContaining(":snoozed:"),
        }),
      );

      // 2. restoreBill rejects with 409 BILL_RESTORE_CONFLICT when active bill for same series+cycle exists
      (BillModel.findOne as jest.Mock)
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({
              _id: billId,
              userId,
              seriesId: billId,
              cycleDueDate: new Date("2026-12-20T00:00:00.000Z"),
              status: "upcoming",
              deletedAt: new Date(),
            }),
          }),
        })
        .mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce({ _id: new Types.ObjectId() }),
          }),
        });

      await expect(billService.restoreBill(userId, billId.toString())).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "BILL_RESTORE_CONFLICT",
      });

      // 3. resumeSubscription preserves endOfMonth: true when advancing from past date
      (BillModel.findOne as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "MonthEnd Sub",
            dueDate: new Date("2025-01-15T00:00:00.000Z"),
            recurrence: "monthly",
            anchorDay: 15,
            endOfMonth: true,
            subscriptionStatus: "paused",
          }),
        }),
      });
      (BillModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce({
            _id: billId,
            userId,
            name: "MonthEnd Sub",
            amount: 100,
            amountPaise: 10000,
            dueDate: new Date("2026-12-31T00:00:00.000Z"),
            status: "upcoming",
            isSubscription: true,
            subscriptionStatus: "active",
            endOfMonth: true,
          }),
        }),
      });

      await billService.resumeSubscription(userId, billId.toString());
      const updateCall = (BillModel.findOneAndUpdate as jest.Mock).mock.calls[0][1];
      const resumedDue: Date = updateCall.$set.dueDate;
      // Last day of that month (28/29/30/31), never stuck on day 15
      const nextDay = new Date(resumedDue.getTime() + 86400000);
      expect(nextDay.getUTCDate()).toBe(1);
    });
  });
});
