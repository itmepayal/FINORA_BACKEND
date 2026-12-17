import { Types } from "mongoose";
import {
  getBudgetSummary,
  resolveBudgetWindow,
  resolveEffectiveScope,
} from "../src/services/budget.service";
import {
  AppNotificationModel,
  BudgetModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../src/models";

jest.mock("../src/models", () => ({
  AppNotificationModel: {
    create: jest.fn().mockResolvedValue({}),
  },
  AuditLogModel: {
    create: jest.fn().mockResolvedValue({}),
  },
  BudgetModel: {
    find: jest.fn(),
    updateOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({}) }),
  },
  TransactionCategoryModel: {
    find: jest.fn(),
  },
  TransactionModel: {
    find: jest.fn(),
  },
}));

describe("Budget Service — Scoped Budgets, Legacy Compatibility, Overlap & IST Boundaries", () => {
  const userId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mockBudgetFind(rawBudgets: unknown[]) {
    (BudgetModel.find as jest.Mock).mockReturnValueOnce({
      sort: jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(rawBudgets),
        }),
      }),
    });
  }

  function mockCategoryFind(cats: unknown[]) {
    (TransactionCategoryModel.find as jest.Mock).mockReturnValueOnce({
      select: jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(cats),
        }),
      }),
    });
  }

  function mockTxFind(txs: unknown[]) {
    (TransactionModel.find as jest.Mock).mockReturnValueOnce({
      select: jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(txs),
        }),
      }),
    });
  }

  describe("resolveEffectiveScope (Legacy Cases)", () => {
    it("treats legacy budget with categoryId set and no scopeType as scopeType 'categories'", () => {
      const catId = new Types.ObjectId().toString();
      expect(resolveEffectiveScope({ categoryId: catId })).toEqual({
        scopeType: "categories",
        categoryIds: [catId],
        needsScopeSelection: false,
      });
    });

    it("treats legacy budget with categoryId null and no scopeType as counting all expenses with needsScopeSelection=true", () => {
      expect(resolveEffectiveScope({ categoryId: null })).toEqual({
        scopeType: "all",
        categoryIds: [],
        needsScopeSelection: true,
      });
    });
  });

  describe("resolveBudgetWindow (Local Timezone / IST, Weekly & Custom)", () => {
    it("handles 1st day 00:00 IST and last day 23:59 IST accurately", () => {
      // Dec 1 2026 00:00:00 IST == Nov 30 2026 18:30:00 UTC
      const startIst = new Date("2026-11-30T18:30:00.000Z");
      // Dec 31 2026 23:59:59 IST == Dec 31 2026 18:29:59 UTC
      const endIst = new Date("2026-12-31T18:29:59.000Z");

      const win1 = resolveBudgetWindow({ period: "monthly" }, undefined, startIst, 330);
      const win2 = resolveBudgetWindow({ period: "monthly" }, undefined, endIst, 330);
      expect(win1.windowKey).toBe("2026-12");
      expect(win2.windowKey).toBe("2026-12");
      expect(win1.start.toISOString()).toBe("2026-11-30T18:30:00.000Z");
      expect(win1.end.toISOString()).toBe("2026-12-31T18:29:59.999Z");
    });

    it("computes Monday-to-Sunday weekly window and inclusive custom window", () => {
      // Dec 17 2026 (Thursday) 12:00 IST
      const thursday = new Date("2026-12-17T06:30:00.000Z");
      const weekly = resolveBudgetWindow({ period: "weekly" }, undefined, thursday, 330);
      expect(weekly.windowKey).toBe("weekly:2026-12-14");
      expect(weekly.start.toISOString()).toBe("2026-12-13T18:30:00.000Z"); // Mon Dec 14 00:00 IST
      expect(weekly.end.toISOString()).toBe("2026-12-20T18:29:59.999Z");   // Sun Dec 20 23:59:59.999 IST

      const customStart = new Date("2026-12-05T00:00:00.000Z");
      const customEnd = new Date("2026-12-20T23:59:59.999Z");
      const custom = resolveBudgetWindow({ period: "custom", startDate: customStart, endDate: customEnd });
      expect(custom.windowKey).toBe("custom:2026-12-05:2026-12-20");
    });
  });

  describe("₹18,000 Food Budget & All Expenses Scope Scenarios", () => {
    const foodId = new Types.ObjectId();
    const transportId = new Types.ObjectId();

    it("Food ₹500 + Train ₹1,500 on ₹18,000 Food budget -> spent ₹500, remaining ₹17,500, ~3%", async () => {
      mockBudgetFind([
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(userId),
          scopeType: "categories",
          categoryId: foodId,
          categoryIds: [foodId],
          name: "Monthly Groceries",
          limitAmount: 18000,
          limitPaise: 1800000,
          period: "monthly",
          alertThresholdPercent: 80,
          alertThresholds: [50, 75, 90, 100],
          notifiedWindowKey: "2026-12",
          notifiedThresholds: [],
          isActive: true,
        },
      ]);
      mockCategoryFind([
        { _id: foodId, name: "Food", icon: "utensils", kind: "expense" },
      ]);
      mockTxFind([
        { _id: new Types.ObjectId(), type: "expense", categoryId: foodId, amountPaise: 50000, amount: 500, occurredAt: new Date("2026-12-10T10:00:00.000Z") },
        { _id: new Types.ObjectId(), type: "expense", categoryId: transportId, amountPaise: 150000, amount: 1500, occurredAt: new Date("2026-12-11T10:00:00.000Z") },
        // Last month's Food expense (outside 2026-12 window)
        { _id: new Types.ObjectId(), type: "expense", categoryId: foodId, amountPaise: 400000, amount: 4000, occurredAt: new Date("2026-11-25T10:00:00.000Z") },
      ]);

      const summary = await getBudgetSummary(userId, { month: "2026-12", tzOffsetMinutes: 330 });
      expect(TransactionModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          type: { $in: ["expense", "refund"] },
          status: { $nin: ["pending", "voided"] },
          deletedAt: null,
        }),
      );
      expect(summary.totalSpentAmount).toBe(500);
      expect(summary.totalRemainingAmount).toBe(17500);
      expect(Math.round(summary.overallUtilizationPercent)).toBe(3);

      // Delete the Food expense -> spent ₹0
      mockBudgetFind([
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(userId),
          scopeType: "categories",
          categoryId: foodId,
          categoryIds: [foodId],
          name: "Monthly Groceries",
          limitAmount: 18000,
          limitPaise: 1800000,
          period: "monthly",
          isActive: true,
        },
      ]);
      mockCategoryFind([{ _id: foodId, name: "Food", icon: "utensils", kind: "expense" }]);
      mockTxFind([
        { _id: new Types.ObjectId(), type: "expense", categoryId: transportId, amountPaise: 150000, amount: 1500, occurredAt: new Date("2026-12-11T10:00:00.000Z") },
      ]);
      const afterDelete = await getBudgetSummary(userId, { month: "2026-12", tzOffsetMinutes: 330 });
      expect(afterDelete.totalSpentAmount).toBe(0);
      expect(afterDelete.totalRemainingAmount).toBe(18000);
    });

    it("All expenses scope counts Food ₹500 + Train ₹1,500 -> spent ₹2,000", async () => {
      mockBudgetFind([
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(userId),
          scopeType: "all",
          categoryId: null,
          categoryIds: [],
          name: "All Expenses",
          limitAmount: 18000,
          limitPaise: 1800000,
          period: "monthly",
          isActive: true,
        },
      ]);
      mockTxFind([
        { _id: new Types.ObjectId(), type: "expense", categoryId: foodId, amountPaise: 50000, amount: 500, occurredAt: new Date("2026-12-10T10:00:00.000Z") },
        { _id: new Types.ObjectId(), type: "expense", categoryId: transportId, amountPaise: 150000, amount: 1500, occurredAt: new Date("2026-12-11T10:00:00.000Z") },
      ]);

      const summary = await getBudgetSummary(userId, { month: "2026-12", tzOffsetMinutes: 330 });
      expect(summary.totalSpentAmount).toBe(2000);
      expect(summary.totalRemainingAmount).toBe(16000);
    });

    it("handles overlapping category budgets without double-counting transactions in summary and handles over-budget", async () => {
      const sharedTxId = new Types.ObjectId();
      mockBudgetFind([
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(userId),
          scopeType: "categories",
          categoryId: foodId,
          categoryIds: [foodId],
          name: "Food Only",
          limitAmount: 400,
          limitPaise: 40000,
          period: "monthly",
          isActive: true,
        },
        {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(userId),
          scopeType: "categories",
          categoryId: null,
          categoryIds: [foodId, transportId],
          name: "Living",
          limitAmount: 1000,
          limitPaise: 100000,
          period: "monthly",
          isActive: true,
        },
      ]);
      mockCategoryFind([
        { _id: foodId, name: "Food", icon: "utensils", kind: "expense" },
        { _id: transportId, name: "Transport", icon: "car", kind: "expense" },
      ]);
      mockTxFind([
        { _id: sharedTxId, type: "expense", categoryId: foodId, amountPaise: 50000, amount: 500, occurredAt: new Date("2026-12-10T10:00:00.000Z") },
      ]);

      const summary = await getBudgetSummary(userId, { month: "2026-12", tzOffsetMinutes: 330 });
      // Food Only budget is over budget (500 > 400)
      const foodBudget = summary.budgets.find((b) => b.name === "Food Only");
      expect(foodBudget?.overspentAmount).toBe(100);
      expect(foodBudget?.alertStatus).toBe("exceeded");
      // Summary deduplicates sharedTxId -> spent is ₹500, not ₹1,000!
      expect(summary.totalBudgetAmount).toBe(1400);
      expect(summary.totalSpentAmount).toBe(500);
      expect(AppNotificationModel.create).not.toHaveBeenCalled();
    });
  });
});
