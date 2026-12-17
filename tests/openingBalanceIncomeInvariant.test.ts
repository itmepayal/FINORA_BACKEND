import { Types } from "mongoose";
import { computeAccountsSummary } from "../src/services/accountBalance.service";
import { getTransactionSummary } from "../src/services/transaction.service";
import {
  FinancialAccountModel,
  FinancialGoalModel,
  LiabilityModel,
  TransactionModel,
} from "../src/models";

jest.mock("../src/models", () => ({
  FinancialAccountModel: {
    find: jest.fn(),
  },
  FinancialGoalModel: {
    find: jest.fn(),
  },
  LiabilityModel: {
    find: jest.fn(),
  },
  TransactionCategoryModel: {
    find: jest.fn(),
  },
  TransactionModel: {
    aggregate: jest.fn(),
  },
  UserStreakModel: {},
}));

describe("Opening Balance + Add Income Accounting Invariants", () => {
  const userId = new Types.ObjectId().toString();
  const acc1Id = new Types.ObjectId();
  const acc2Id = new Types.ObjectId();

  function mockAccountDocs(accounts: Array<{ _id: Types.ObjectId; name: string; openingBalancePaise: number }>) {
    (FinancialAccountModel.find as jest.Mock).mockReturnValueOnce({
      sort: jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce(
            accounts.map((a) => ({
              _id: a._id,
              userId: new Types.ObjectId(userId),
              name: a.name,
              kind: "savings",
              openingBalancePaise: a.openingBalancePaise,
              openingBalance: a.openingBalancePaise / 100,
              balance: a.openingBalancePaise / 100,
              currency: "INR",
              isPrimary: true,
              isArchived: false,
            })),
          ),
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
    (FinancialGoalModel.find as jest.Mock).mockReturnValueOnce({
      select: jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockReturnValueOnce({
          exec: jest.fn().mockResolvedValueOnce([]),
        }),
      }),
    });
  }

  it("maintains exact balance across Opening ₹10k -> +₹5k -> +₹2k -> edit ₹5k->₹3k -> delete ₹2k (= ₹13k) and isolates second account", async () => {
    // Final state after: Opening ₹10,000, Income1 edited to ₹3,000, Income2 deleted, Acc2 +₹4,000
    mockAccountDocs([
      { _id: acc1Id, name: "Bank 1", openingBalancePaise: 1000000 },
      { _id: acc2Id, name: "Bank 2", openingBalancePaise: 0 },
    ]);

    (TransactionModel.aggregate as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce([
        { _id: { accountId: acc1Id, fromAccountId: null, toAccountId: null, type: "opening_balance" }, totalPaise: 1000000, count: 1 },
        { _id: { accountId: acc1Id, fromAccountId: null, toAccountId: null, type: "income" }, totalPaise: 300000, count: 1 },
        { _id: { accountId: acc2Id, fromAccountId: null, toAccountId: null, type: "income" }, totalPaise: 400000, count: 1 },
      ]),
    });

    const summary = await computeAccountsSummary(userId, false);
    expect(summary.accounts[0].openingBalance).toBe(10000);
    expect(summary.accounts[0].balance).toBe(13000);
    expect(summary.accounts[1].openingBalance).toBe(0);
    expect(summary.accounts[1].balance).toBe(4000);
    expect(summary.totalBalance).toBe(17000);
    expect(summary.totalBalancePaise).toBe(1700000);
  });

  it("excludes opening_balance from getTransactionSummary totalIncome", async () => {
    (TransactionModel.aggregate as jest.Mock)
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce([
          { _id: "opening_balance", totalPaise: 1000000, count: 1 },
          { _id: "income", totalPaise: 500000, count: 1 },
        ]),
      })
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce([]),
      });

    const txSummary = await getTransactionSummary(userId);
    expect(txSummary.totalIncome).toBe(5000);
    expect(txSummary.totalIncomePaise).toBe(500000);
    expect(txSummary.totalExpense).toBe(0);
    expect(txSummary.netCashflow).toBe(5000);
  });
});
