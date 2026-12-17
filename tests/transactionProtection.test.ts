import { Types } from "mongoose";
import * as transactionService from "../src/services/transaction.service";
import { TransactionModel } from "../src/models";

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

describe("System Ledger Transaction Protection (Backend)", () => {
  const userId = new Types.ObjectId().toString();
  const txId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(["opening_balance", "adjustment", "reversal"] as const)(
    "blocks editing %s transactions with 403 SYSTEM_LEDGER_READONLY",
    async (ledgerType) => {
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: txId,
          userId,
          type: ledgerType,
        }),
      });

      await expect(
        transactionService.updateTransaction(userId, txId, { amount: 999 }),
      ).rejects.toMatchObject({
        statusCode: 403,
        errorCode: "SYSTEM_LEDGER_READONLY",
      });

      expect(TransactionModel.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it.each(["opening_balance", "adjustment", "reversal"] as const)(
    "blocks deleting %s transactions with 403 SYSTEM_LEDGER_READONLY",
    async (ledgerType) => {
      (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: txId,
          userId,
          type: ledgerType,
        }),
      });

      await expect(
        transactionService.deleteTransaction(userId, txId),
      ).rejects.toMatchObject({
        statusCode: 403,
        errorCode: "SYSTEM_LEDGER_READONLY",
      });

      expect(TransactionModel.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it("allows editing and deleting normal income and expense transactions", async () => {
    const accId = new Types.ObjectId();
    const catId = new Types.ObjectId();

    (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: txId,
        userId,
        type: "income",
        accountId: accId,
        categoryId: catId,
      }),
    });
    (TransactionModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: txId,
        userId,
        type: "income",
        amount: 12000,
        amountPaise: 1200000,
        accountId: accId,
      }),
    });

    const updated = await transactionService.updateTransaction(userId, txId, {
      amount: 12000,
    });
    expect(updated.transaction.amount).toBe(12000);

    (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: txId,
        userId,
        type: "expense",
        accountId: accId,
      }),
    });
    (TransactionModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: txId,
        userId,
        type: "expense",
        accountId: accId,
      }),
    });

    await expect(
      transactionService.deleteTransaction(userId, txId),
    ).resolves.toBeUndefined();
    expect(TransactionModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
