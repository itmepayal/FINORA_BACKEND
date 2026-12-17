import { Types } from "mongoose";
import {
  createAccountSchema,
  updateAccountSchema,
} from "../src/validators/account.validator";
import * as accountService from "../src/services/account.service";
import { FinancialAccountModel, TransactionModel } from "../src/models";

jest.mock("../src/models", () => ({
  FinancialAccountModel: {
    create: jest.fn(),
    updateMany: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    deleteOne: jest.fn(),
  },
  TransactionModel: {
    create: jest.fn(),
    findOne: jest.fn(),
    aggregate: jest.fn(),
  },
  TransactionCategoryModel: {},
  UserStreakModel: {},
  FinancialGoalModel: {
    find: jest.fn(),
    aggregate: jest.fn(),
  },
  LiabilityModel: {
    find: jest.fn(),
  },
}));

jest.mock("../src/services/accountBalance.service", () => {
  const actual = jest.requireActual("../src/services/accountBalance.service");
  return {
    ...actual,
    getAccountBalanceSnapshot: jest.fn(),
  };
});

import {
  computeAccountsSummary,
  getAccountBalanceSnapshot,
} from "../src/services/accountBalance.service";
import { FinancialGoalModel, LiabilityModel } from "../src/models";

describe("Account Opening Balance Validation & Ledger Integration", () => {
  const userId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Zod Validator (createAccountSchema & updateAccountSchema)", () => {
    it("accepts 0, integer, and 2-decimal openingBalance", () => {
      expect(
        createAccountSchema.safeParse({ name: "Cash", kind: "cash", openingBalance: 0 }).success,
      ).toBe(true);
      expect(
        createAccountSchema.safeParse({ name: "HDFC", kind: "savings", openingBalance: 25000 }).success,
      ).toBe(true);
      expect(
        createAccountSchema.safeParse({ name: "Wallet", kind: "wallet", openingBalance: 123.45 }).success,
      ).toBe(true);
    });

    it("rejects negative openingBalance and excessive decimal precision", () => {
      expect(
        createAccountSchema.safeParse({ name: "HDFC", openingBalance: -500 }).success,
      ).toBe(false);
      expect(
        createAccountSchema.safeParse({ name: "HDFC", openingBalance: 100.123 }).success,
      ).toBe(false);
      expect(
        createAccountSchema.safeParse({ name: "HDFC", openingBalance: "abc" }).success,
      ).toBe(false);
    });

    it("validates updateAccountSchema balance precision and optional reason", () => {
      expect(
        updateAccountSchema.safeParse({
          balance: 1500.5,
          reason: "Bank statement reconciliation",
        }).success,
      ).toBe(true);
      expect(
        updateAccountSchema.safeParse({ balance: 1500.555 }).success,
      ).toBe(false);
    });
  });

  describe("Account Service (createAccount & updateAccount)", () => {
    it("creates account with ₹25,000 opening balance and exactly one opening_balance ledger entry", async () => {
      const accId = new Types.ObjectId();
      const createdAt = new Date();
      (FinancialAccountModel.create as jest.Mock).mockResolvedValueOnce({
        _id: accId,
        userId,
        name: "HDFC Savings",
        kind: "savings",
        openingBalancePaise: 2500000,
        openingBalance: 25000,
        balance: 25000,
        currency: "INR",
        isPrimary: true,
        icon: "landmark",
        createdAt,
      });
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(null),
      });
      (TransactionModel.create as jest.Mock).mockResolvedValueOnce({});

      const result = await accountService.createAccount(userId, {
        name: "HDFC Savings",
        kind: "savings",
        openingBalance: 25000,
        currency: "INR",
        isPrimary: false,
        icon: "landmark",
      });

      expect(result.account.openingBalancePaise).toBe(2500000);
      expect(result.account.balance).toBe(25000);
      expect(TransactionModel.create).toHaveBeenCalledTimes(1);
      expect(TransactionModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: accId,
          type: "opening_balance",
          amountPaise: 2500000,
          amount: 25000,
          status: "posted",
        }),
      );
    });

    it("creates account with ₹0 opening balance without creating an opening_balance transaction", async () => {
      const accId = new Types.ObjectId();
      (FinancialAccountModel.create as jest.Mock).mockResolvedValueOnce({
        _id: accId,
        userId,
        name: "Zero Wallet",
        kind: "wallet",
        openingBalancePaise: 0,
        openingBalance: 0,
        balance: 0,
        currency: "INR",
        isPrimary: false,
        icon: "wallet",
      });

      const result = await accountService.createAccount(userId, {
        name: "Zero Wallet",
        kind: "wallet",
        openingBalance: 0,
        currency: "INR",
        isPrimary: false,
        icon: "wallet",
      });

      expect(result.account.openingBalancePaise).toBe(0);
      expect(result.account.balance).toBe(0);
      expect(TransactionModel.create).not.toHaveBeenCalled();
    });

    it("creates a ledger adjustment entry with reason when reconciling balance", async () => {
      const accId = new Types.ObjectId();
      const existing = {
        _id: accId,
        userId,
        name: "HDFC Savings",
        currency: "INR",
        isPrimary: true,
      };
      (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(existing),
      });
      (getAccountBalanceSnapshot as jest.Mock).mockResolvedValueOnce({
        ledgerBalancePaise: 2500000,
      });
      (TransactionModel.create as jest.Mock).mockResolvedValueOnce({});
      (FinancialAccountModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ ...existing, balance: 26500 }),
      });

      await accountService.updateAccount(userId, accId.toString(), {
        balance: 26500,
        reason: "Interest credited",
      });

      expect(TransactionModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: accId,
          toAccountId: accId,
          fromAccountId: null,
          type: "adjustment",
          amountPaise: 150000,
          amount: 1500,
          note: "Interest credited · Adjusted from 25000 to 26500",
        }),
      );
    });
  });

  describe("Ledger Summary Calculation (Opening Balance + Income - Expense & Transfers)", () => {
    it("computes ₹55,000 for ₹50,000 opening + ₹10,000 income - ₹5,000 expense without double counting", async () => {
      const acc1Id = new Types.ObjectId();
      const acc2Id = new Types.ObjectId();

      (FinancialAccountModel as unknown as { find: jest.Mock }).find = jest.fn().mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce([
              {
                _id: acc1Id,
                userId: new Types.ObjectId(userId),
                name: "HDFC Savings",
                kind: "savings",
                openingBalancePaise: 5000000,
                openingBalance: 50000,
                balance: 55000,
                currency: "INR",
                isPrimary: true,
                isArchived: false,
              },
              {
                _id: acc2Id,
                userId: new Types.ObjectId(userId),
                name: "Wallet",
                kind: "wallet",
                openingBalancePaise: 0,
                openingBalance: 0,
                balance: 2000,
                currency: "INR",
                isPrimary: false,
                isArchived: false,
              },
            ]),
          }),
        }),
      });

      (TransactionModel.aggregate as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce([
          { _id: { accountId: acc1Id, fromAccountId: null, toAccountId: null, type: "opening_balance" }, totalPaise: 5000000, count: 1 },
          { _id: { accountId: acc1Id, fromAccountId: null, toAccountId: null, type: "income" }, totalPaise: 1000000, count: 1 },
          { _id: { accountId: acc1Id, fromAccountId: acc1Id, toAccountId: null, type: "expense" }, totalPaise: 500000, count: 1 },
          { _id: { accountId: acc1Id, fromAccountId: acc1Id, toAccountId: acc2Id, type: "transfer" }, totalPaise: 200000, count: 1 },
        ]),
      });

      (FinancialGoalModel.find as jest.Mock).mockReturnValueOnce({
        select: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce([]),
          }),
        }),
      });
      (LiabilityModel.find as jest.Mock).mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce([]),
          }),
        }),
      });

      const summary = await computeAccountsSummary(userId, false);
      expect(summary.accounts[0].openingBalancePaise).toBe(5000000);
      expect(summary.accounts[0].balance).toBe(53000); // 55000 - 2000 transferred to Wallet
      expect(summary.accounts[1].balance).toBe(2000);  // +2000 received from HDFC
      expect(summary.totalBalance).toBe(55000);        // Combined total unaffected by transfer
      expect(summary.totalBalancePaise).toBe(5500000);
    });
  });
});
