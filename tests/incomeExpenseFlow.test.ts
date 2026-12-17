import { Types } from "mongoose";
import {
  createTransactionSchema,
  updateTransactionSchema,
} from "../src/validators/transaction.validator";
import * as transactionService from "../src/services/transaction.service";
import {
  FinancialAccountModel,
  TransactionCategoryModel,
  TransactionModel,
  UserStreakModel,
} from "../src/models";

jest.mock("../src/models", () => ({
  FinancialAccountModel: {
    findOne: jest.fn(),
  },
  TransactionCategoryModel: {
    findOne: jest.fn(),
    find: jest.fn(),
  },
  TransactionModel: {
    findOne: jest.fn(),
    create: jest.fn(),
    findOneAndUpdate: jest.fn(),
  },
  UserStreakModel: {
    findOneAndUpdate: jest.fn(),
  },
}));

jest.mock("../src/services/accountBalance.service", () => {
  const actual = jest.requireActual("../src/services/accountBalance.service");
  return {
    ...actual,
    syncCachedAccountBalances: jest.fn().mockResolvedValue(undefined),
  };
});

import { syncCachedAccountBalances } from "../src/services/accountBalance.service";

describe("Complete Add Income & Add Expense Flow (Backend)", () => {
  const userId = new Types.ObjectId().toString();
  const accountId = new Types.ObjectId().toString();
  const salaryCatId = new Types.ObjectId().toString();
  const foodCatId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Zod Validation", () => {
    it("accepts valid 2-decimal amounts and rejects 0, negative, and >2 decimals", () => {
      const base = {
        accountId,
        categoryId: salaryCatId,
        type: "income" as const,
        name: "Salary",
      };
      expect(createTransactionSchema.safeParse({ ...base, amount: 10000 }).success).toBe(true);
      expect(createTransactionSchema.safeParse({ ...base, amount: 199.99 }).success).toBe(true);
      expect(createTransactionSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
      expect(createTransactionSchema.safeParse({ ...base, amount: -500 }).success).toBe(false);
      expect(createTransactionSchema.safeParse({ ...base, amount: 10.123 }).success).toBe(false);
      expect(updateTransactionSchema.safeParse({ amount: 10.123 }).success).toBe(false);
    });
  });

  describe("Create Income & Expense + Category Kind & Idempotency", () => {
    it("creates Income (₹10,000 Salary) with paise math and syncs account balance", async () => {
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(null),
      });
      (TransactionCategoryModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: salaryCatId,
          name: "Salary",
          kind: "income",
        }),
      });
      (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: accountId, userId }),
      });
      const createdDoc = {
        _id: new Types.ObjectId(),
        userId,
        accountId: new Types.ObjectId(accountId),
        categoryId: new Types.ObjectId(salaryCatId),
        type: "income",
        amountPaise: 1000000,
        amount: 10000,
        name: "Monthly salary",
      };
      (TransactionModel.create as jest.Mock).mockResolvedValueOnce(createdDoc);
      (UserStreakModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({}),
      });

      const res = await transactionService.createTransaction(userId, {
        accountId,
        categoryId: salaryCatId,
        type: "income",
        amount: 10000,
        currency: "INR",
        name: "Monthly salary",
        occurredAt: new Date(),
        idempotencyKey: "idem-inc-1",
      });

      expect(res.transaction.amountPaise).toBe(1000000);
      expect(syncCachedAccountBalances).toHaveBeenCalledWith(userId, [accountId]);
    });

    it("rejects mismatched category kind (e.g. Expense category on Income)", async () => {
      (TransactionCategoryModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: foodCatId,
          name: "Food",
          kind: "expense",
        }),
      });
      (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: accountId, userId }),
      });

      await expect(
        transactionService.createTransaction(userId, {
          accountId,
          categoryId: foodCatId,
          type: "income",
          amount: 500,
          currency: "INR",
          name: "Misclassified income",
          occurredAt: new Date(),
        }),
      ).rejects.toMatchObject({
        statusCode: 400,
      });

      expect(TransactionModel.create).not.toHaveBeenCalled();
    });

    it("returns existing transaction on duplicate idempotencyKey without double creating", async () => {
      const existingDoc = { _id: "tx-existing", amount: 2000, type: "expense" };
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(existingDoc),
      });

      const res = await transactionService.createTransaction(userId, {
        accountId,
        categoryId: foodCatId,
        type: "expense",
        amount: 2000,
        currency: "INR",
        name: "Grocery Shopping",
        occurredAt: new Date(),
        idempotencyKey: "idem-exp-1",
      });

      expect(res.transaction).toBe(existingDoc);
      expect(TransactionModel.create).not.toHaveBeenCalled();
    });
  });
});
