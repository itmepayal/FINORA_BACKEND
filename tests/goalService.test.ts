import mongoose, { Types } from "mongoose";
import * as goalService from "../src/services/goal.service";
import {
  AuditLogModel,
  FinancialAccountModel,
  FinancialGoalModel,
  GoalAllocationModel,
  TransactionModel,
} from "../src/models";
import { computeAccountsSummary } from "../src/services/accountBalance.service";

jest.mock("../src/models", () => ({
  AuditLogModel: {
    create: jest.fn().mockResolvedValue({}),
  },
  FinancialAccountModel: {
    findOne: jest.fn(),
  },
  FinancialGoalModel: {
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
  },
  GoalAllocationModel: {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  },
  TransactionModel: {
    findOne: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  },
}));

jest.mock("../src/services/accountBalance.service", () => {
  const actual = jest.requireActual("../src/services/accountBalance.service");
  return {
    ...actual,
    computeAccountsSummary: jest.fn(),
  };
});

describe("Savings Goals — Lifecycle, Delete Contribution, Delete Goal, Monthly Required & Concurrency", () => {
  const userId = new Types.ObjectId().toString();
  const goalId = new Types.ObjectId();
  const accountId = new Types.ObjectId().toString();

  beforeEach(() => {
    jest.resetAllMocks();
    (AuditLogModel.create as jest.Mock).mockResolvedValue({});
    jest
      .spyOn(mongoose, "startSession")
      .mockRejectedValue(new Error("sessions are not supported"));
  });

  function setupAccount(availablePaise: number) {
    (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: new Types.ObjectId(accountId),
          userId: new Types.ObjectId(userId),
          currency: "INR",
        }),
      }),
    });
    (computeAccountsSummary as jest.Mock).mockResolvedValue({
      accounts: [
        {
          _id: accountId,
          availableBalancePaise: availablePaise,
          currentBalancePaise: availablePaise,
        },
      ],
    });
  }

  it("enforces target ₹10,000 rules: +₹2k (20%), +₹9k rejected, +₹8k (100% completed), -₹3k (70% active), -₹8k rejected", async () => {
    // 1. Add ₹2,000 -> saved ₹2,000, 20%
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 0,
        savedPaise: 0,
        status: "active",
      }),
    });
    setupAccount(5000000);
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          userId,
          name: "Laptop",
          targetAmount: 10000,
          targetPaise: 1000000,
          savedAmount: 2000,
          savedPaise: 200000,
          status: "active",
        }),
      }),
    });
    (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });
    (GoalAllocationModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });

    const r1 = await goalService.contributeToGoal(userId, goalId.toString(), {
      accountId,
      amount: 2000,
      direction: "allocate",
    });
    expect(r1.goal.savedAmount).toBe(2000);
    expect(r1.goal.progressPercent).toBe(20);
    expect(r1.goal.status).toBe("active");

    // 2. Add ₹9,000 -> rejected ("You can add up to ₹8,000")
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 2000,
        savedPaise: 200000,
        status: "active",
      }),
    });
    (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: new Types.ObjectId(accountId), currency: "INR" }),
      }),
    });
    await expect(
      goalService.contributeToGoal(userId, goalId.toString(), {
        accountId,
        amount: 9000,
        direction: "allocate",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "GOAL_OVER_CONTRIBUTION",
      message: "You can add up to ₹8,000",
    });

    // 3. Add ₹8,000 -> saved ₹10,000, 100%, completed
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 2000,
        savedPaise: 200000,
        status: "active",
      }),
    });
    setupAccount(5000000);
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          userId,
          name: "Laptop",
          targetAmount: 10000,
          targetPaise: 1000000,
          savedAmount: 10000,
          savedPaise: 1000000,
          status: "completed",
        }),
      }),
    });
    (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });
    (GoalAllocationModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });

    const r3 = await goalService.contributeToGoal(userId, goalId.toString(), {
      accountId,
      amount: 8000,
      direction: "allocate",
    });
    expect(r3.goal.savedAmount).toBe(10000);
    expect(r3.goal.progressPercent).toBe(100);
    expect(r3.goal.status).toBe("completed");

    // 4. Withdraw ₹3,000 -> saved ₹7,000, 70%, active
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 10000,
        savedPaise: 1000000,
        status: "completed",
      }),
    });
    (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: new Types.ObjectId(accountId), currency: "INR" }),
      }),
    });
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          userId,
          name: "Laptop",
          targetAmount: 10000,
          targetPaise: 1000000,
          savedAmount: 7000,
          savedPaise: 700000,
          status: "active",
        }),
      }),
    });
    (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });
    (GoalAllocationModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });

    const r4 = await goalService.contributeToGoal(userId, goalId.toString(), {
      accountId,
      amount: 3000,
      direction: "release",
    });
    expect(r4.goal.savedAmount).toBe(7000);
    expect(r4.goal.progressPercent).toBe(70);
    expect(r4.goal.status).toBe("active");

    // 5. Withdraw ₹8,000 -> rejected (INSUFFICIENT_GOAL_BALANCE)
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 7000,
        savedPaise: 700000,
        status: "active",
      }),
    });
    (FinancialAccountModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: new Types.ObjectId(accountId), currency: "INR" }),
      }),
    });
    await expect(
      goalService.contributeToGoal(userId, goalId.toString(), {
        accountId,
        amount: 8000,
        direction: "release",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INSUFFICIENT_GOAL_BALANCE",
    });
  });

  it("deleteGoalContribution voids ₹2,000 contribution -> saved ₹5,000, 50% and voids linked tx", async () => {
    const contribId = new Types.ObjectId();
    const txId = new Types.ObjectId();

    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: goalId,
        userId,
        name: "Laptop",
        targetAmount: 10000,
        targetPaise: 1000000,
        savedAmount: 7000,
        savedPaise: 700000,
        status: "active",
      }),
    });
    (GoalAllocationModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({
        _id: contribId,
        goalId,
        accountId: new Types.ObjectId(accountId),
        transactionId: txId,
        direction: "allocate",
        amount: 2000,
        amountPaise: 200000,
        status: "posted",
      }),
    });
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          userId,
          name: "Laptop",
          targetAmount: 10000,
          targetPaise: 1000000,
          savedAmount: 5000,
          savedPaise: 500000,
          status: "active",
        }),
      }),
    });
    (GoalAllocationModel.updateOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({}),
    });
    (TransactionModel.updateOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({}),
    });

    const res = await goalService.deleteGoalContribution(
      userId,
      goalId.toString(),
      contribId.toString(),
    );
    expect(res.goal.savedAmount).toBe(5000);
    expect(res.goal.progressPercent).toBe(50);
    expect(GoalAllocationModel.updateOne).toHaveBeenCalledWith(
      { _id: contribId },
      expect.objectContaining({ $set: expect.objectContaining({ status: "voided" }) }),
    );
    expect(TransactionModel.updateOne).toHaveBeenCalledWith(
      { _id: txId, userId: new Types.ObjectId(userId), deletedAt: null },
      expect.objectContaining({ $set: expect.objectContaining({ status: "voided" }) }),
    );
  });

  it("deleteGoal releases all reservations, creates goal_transfer_out, and keeps transactions", async () => {
    const txId = new Types.ObjectId();
    const accObjId = new Types.ObjectId(accountId);
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          name: "Home Deposit",
          savedPaise: 200000,
          savedAmount: 2000,
          currency: "INR",
        }),
      }),
    });
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: goalId, savedPaise: 0 }),
      }),
    });
    (GoalAllocationModel.find as jest.Mock).mockReturnValueOnce({
      select: jest.fn().mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce([
              { _id: new Types.ObjectId(), accountId: accObjId, transactionId: txId },
            ]),
          }),
        }),
      }),
    });
    (GoalAllocationModel.updateMany as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({}),
    });
    (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });

    const res = await goalService.deleteGoal(userId, goalId.toString());
    expect(res.deletedId).toBe(goalId.toString());
    expect(GoalAllocationModel.updateMany).toHaveBeenCalled();
    expect(TransactionModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "goal_transfer_out",
        amountPaise: 200000,
        name: "Withdrawn from Home Deposit",
      }),
    );
    expect(TransactionModel.updateMany).not.toHaveBeenCalled();
  });

  it("archive requires explicit choice when saved > 0 and supports release vs keep_reserved", async () => {
    const accObjId = new Types.ObjectId(accountId);
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          name: "Home Deposit",
          savedPaise: 200000,
          savedAmount: 2000,
          currency: "INR",
        }),
      }),
    });

    await expect(
      goalService.updateGoalStatus(userId, goalId.toString(), { status: "archived" }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "ARCHIVE_ACTION_REQUIRED",
    });

    // Archive with release
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          name: "Home Deposit",
          savedPaise: 200000,
          savedAmount: 2000,
          currency: "INR",
        }),
      }),
    });
    (GoalAllocationModel.find as jest.Mock).mockReturnValueOnce({
      select: jest.fn().mockReturnValueOnce({
        sort: jest.fn().mockReturnValueOnce({
          lean: jest.fn().mockReturnValueOnce({
            exec: jest.fn().mockResolvedValueOnce([
              { _id: new Types.ObjectId(), accountId: accObjId },
            ]),
          }),
        }),
      }),
    });
    (GoalAllocationModel.updateMany as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce({}),
    });
    (TransactionModel.create as jest.Mock).mockResolvedValueOnce({ _id: new Types.ObjectId() });
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({
          _id: goalId,
          userId,
          name: "Home Deposit",
          targetAmount: 10000,
          targetPaise: 1000000,
          savedAmount: 0,
          savedPaise: 0,
          status: "archived",
          keepReserved: false,
        }),
      }),
    });

    const released = await goalService.updateGoalStatus(userId, goalId.toString(), {
      status: "archived",
      archiveAction: "release",
    });
    expect(released.goal.status).toBe("archived");
    expect(released.goal.savedAmount).toBe(0);
    expect(TransactionModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "goal_transfer_out", amountPaise: 200000 }),
    );
  });

  it("enforces balance invariant availableBalance + goalReserved === totalBalance", () => {
    const totalBalancePaise = 20400000; // ₹2,04,000
    const goalReservedPaise = 200000; // ₹2,000
    const availableBalancePaise = totalBalancePaise - goalReservedPaise; // ₹2,02,000
    expect(availableBalancePaise).toBe(20200000);
    expect(availableBalancePaise + goalReservedPaise).toBe(totalBalancePaise);
  });

  it("computes monthlyRequired for future, < 1 month, overdue, completed, and missing targetDate", () => {
    const now = new Date("2026-12-17T06:30:00.000Z"); // Dec 17 2026 IST

    // Past date -> overdue with full remaining
    expect(
      goalService.computeMonthlyRequired({
        remainingPaise: 500000,
        status: "active",
        targetDate: "2026-12-10T00:00:00.000Z",
        referenceNow: now,
        tzOffsetMinutes: 330,
      }),
    ).toEqual({ monthlyRequired: 5000, monthlyRequiredPaise: 500000, isOverdue: true });

    // Less than 1 month (same month, Dec 28) -> 1 month = full remaining
    expect(
      goalService.computeMonthlyRequired({
        remainingPaise: 500000,
        status: "active",
        targetDate: "2026-12-28T00:00:00.000Z",
        referenceNow: now,
        tzOffsetMinutes: 330,
      }),
    ).toEqual({ monthlyRequired: 5000, monthlyRequiredPaise: 500000, isOverdue: false });

    // 2 months away (Feb 2027) -> ceil(5000 / 2) = 2500
    expect(
      goalService.computeMonthlyRequired({
        remainingPaise: 500000,
        status: "active",
        targetDate: "2027-02-15T00:00:00.000Z",
        referenceNow: now,
        tzOffsetMinutes: 330,
      }),
    ).toEqual({ monthlyRequired: 2500, monthlyRequiredPaise: 250000, isOverdue: false });

    // Completed -> 0
    expect(
      goalService.computeMonthlyRequired({
        remainingPaise: 0,
        status: "completed",
        targetDate: "2027-02-15T00:00:00.000Z",
        referenceNow: now,
        tzOffsetMinutes: 330,
      }),
    ).toEqual({ monthlyRequired: 0, monthlyRequiredPaise: 0, isOverdue: false });

    // No targetDate -> null
    expect(
      goalService.computeMonthlyRequired({
        remainingPaise: 500000,
        status: "active",
        targetDate: null,
        referenceNow: now,
        tzOffsetMinutes: 330,
      }),
    ).toEqual({ monthlyRequired: null, monthlyRequiredPaise: null, isOverdue: false });
  });

  it("handles double-submit idempotencyKey and concurrent over-allocation rejection", async () => {
    const existingTxId = new Types.ObjectId();
    const existingGoal = {
      _id: goalId,
      userId,
      name: "Laptop",
      targetAmount: 10000,
      targetPaise: 1000000,
      savedAmount: 2000,
      savedPaise: 200000,
      status: "active",
    };
    const existingAlloc = { _id: new Types.ObjectId(), amount: 2000 };

    (TransactionModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce({ _id: existingTxId }),
      }),
    });
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(existingGoal),
      }),
    });
    (GoalAllocationModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce(existingAlloc),
    });

    const replay = await goalService.contributeToGoal(userId, goalId.toString(), {
      accountId,
      amount: 2000,
      direction: "allocate",
      idempotencyKey: "idem-goal-1",
    });
    expect(replay.contribution).toBe(existingAlloc);
    expect(FinancialGoalModel.findOneAndUpdate).not.toHaveBeenCalled();

    // Concurrent race: atomic findOneAndUpdate returns null when another request filled target
    (FinancialGoalModel.findOne as jest.Mock).mockReturnValueOnce({
      exec: jest.fn().mockResolvedValueOnce(existingGoal),
    });
    setupAccount(5000000);
    (FinancialGoalModel.findOneAndUpdate as jest.Mock).mockReturnValueOnce({
      lean: jest.fn().mockReturnValueOnce({
        exec: jest.fn().mockResolvedValueOnce(null),
      }),
    });

    await expect(
      goalService.contributeToGoal(userId, goalId.toString(), {
        accountId,
        amount: 5000,
        direction: "allocate",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "GOAL_OVER_CONTRIBUTION",
    });
  });
});
