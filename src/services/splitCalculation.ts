import { ApiError } from "../utils/ApiError";
import { fromPaise, toPaise } from "./accountBalance.service";
import type { GroupSplitMethod } from "../models";

export interface SplitAllocationInput {
  userId: string;
  amount?: number;
  percentage?: number;
  shares?: number;
}

export interface ComputedAllocation {
  userId: string;
  amountPaise: number;
  amount: number;
  percentage?: number;
  shares?: number;
}

export interface ParticipantNetBalance {
  userId: string;
  netBalancePaise: number;
}

export interface SuggestedSettlementTransfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  amount: number;
}

/**
 * Deterministic integer-paise allocation using largest-remainder (Hamilton) method
 * so allocations always sum to exact `totalPaise` without floating-point drift.
 */
function distributeByWeights(
  totalPaise: number,
  items: Array<{ userId: string; weight: number; percentage?: number; shares?: number }>,
): ComputedAllocation[] {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new ApiError(
      400,
      "Total split weight must be greater than 0",
      "INVALID_SPLIT_WEIGHTS",
    );
  }

  // Scale weights to integer micro-units for exact remainder ordering
  const SCALE = 10000;
  const scaled = items.map((item, idx) => ({
    ...item,
    idx,
    scaledWeight: Math.round(item.weight * SCALE),
  }));
  const totalScaledWeight = scaled.reduce((s, x) => s + x.scaledWeight, 0);

  const floors = scaled.map((item) => {
    const exactNum = BigInt(totalPaise) * BigInt(item.scaledWeight);
    const denom = BigInt(totalScaledWeight);
    const base = Number(exactNum / denom);
    const rem = Number(exactNum % denom);
    return { item, base, rem };
  });

  const allocatedSum = floors.reduce((s, f) => s + f.base, 0);
  let remainderPaise = totalPaise - allocatedSum;

  const byRemainder = [...floors].sort((a, b) => {
    if (b.rem !== a.rem) return b.rem - a.rem;
    return a.item.userId.localeCompare(b.item.userId);
  });

  const extra = new Map<number, number>();
  for (let i = 0; i < byRemainder.length && remainderPaise > 0; i++) {
    extra.set(byRemainder[i].item.idx, 1);
    remainderPaise -= 1;
  }

  return floors.map(({ item, base }) => {
    const paise = base + (extra.get(item.idx) ?? 0);
    return {
      userId: item.userId,
      amountPaise: paise,
      amount: fromPaise(paise),
      percentage: item.percentage,
      shares: item.shares,
    };
  });
}

export function calculateSplitAllocations(
  totalAmount: number,
  splitMethod: GroupSplitMethod,
  entries: SplitAllocationInput[],
): { totalPaise: number; allocations: ComputedAllocation[] } {
  const totalPaise = toPaise(totalAmount);
  if (totalPaise <= 0) {
    throw new ApiError(
      400,
      "Expense amount must be greater than 0",
      "INVALID_EXPENSE_AMOUNT",
    );
  }

  if (!entries.length) {
    throw new ApiError(
      400,
      "At least one participant allocation is required",
      "EMPTY_SPLIT_ALLOCATIONS",
    );
  }

  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.userId)) {
      throw new ApiError(
        400,
        `Duplicate participant in split allocations: ${entry.userId}`,
        "DUPLICATE_SPLIT_PARTICIPANT",
      );
    }
    seen.add(entry.userId);
  }

  if (splitMethod === "equal") {
    const sorted = [...entries].sort((a, b) => a.userId.localeCompare(b.userId));
    const n = sorted.length;
    const base = Math.floor(totalPaise / n);
    const remainder = totalPaise % n;
    const allocMap = new Map<string, number>();
    sorted.forEach((entry, index) => {
      allocMap.set(entry.userId, base + (index < remainder ? 1 : 0));
    });
    return {
      totalPaise,
      allocations: entries.map((entry) => {
        const paise = allocMap.get(entry.userId) ?? 0;
        return {
          userId: entry.userId,
          amountPaise: paise,
          amount: fromPaise(paise),
        };
      }),
    };
  }

  if (splitMethod === "exact") {
    const allocations: ComputedAllocation[] = entries.map((entry) => {
      if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount) || entry.amount < 0) {
        throw new ApiError(
          400,
          "Exact split requires non-negative amount for every participant",
          "INVALID_EXACT_AMOUNT",
        );
      }
      const paise = toPaise(entry.amount);
      return {
        userId: entry.userId,
        amountPaise: paise,
        amount: fromPaise(paise),
      };
    });
    const sumPaise = allocations.reduce((s, a) => s + a.amountPaise, 0);
    if (sumPaise !== totalPaise) {
      throw new ApiError(
        400,
        `Exact split sum (${fromPaise(sumPaise)}) must equal expense amount (${fromPaise(totalPaise)})`,
        "SPLIT_AMOUNT_MISMATCH",
      );
    }
    return { totalPaise, allocations };
  }

  if (splitMethod === "percentage") {
    let pctSumBps = 0;
    const weighted = entries.map((entry) => {
      if (
        typeof entry.percentage !== "number" ||
        !Number.isFinite(entry.percentage) ||
        entry.percentage < 0 ||
        entry.percentage > 100
      ) {
        throw new ApiError(
          400,
          "Percentage split requires percentage between 0 and 100 for every participant",
          "INVALID_SPLIT_PERCENTAGE",
        );
      }
      pctSumBps += Math.round(entry.percentage * 100);
      return {
        userId: entry.userId,
        weight: entry.percentage,
        percentage: entry.percentage,
      };
    });

    if (pctSumBps !== 10000) {
      throw new ApiError(
        400,
        `Percentage allocations must sum to 100% (received ${(pctSumBps / 100).toFixed(2)}%)`,
        "SPLIT_PERCENTAGE_MISMATCH",
      );
    }
    return {
      totalPaise,
      allocations: distributeByWeights(totalPaise, weighted),
    };
  }

  // splitMethod === "shares"
  const weighted = entries.map((entry) => {
    if (
      typeof entry.shares !== "number" ||
      !Number.isFinite(entry.shares) ||
      entry.shares <= 0
    ) {
      throw new ApiError(
        400,
        "Share-based split requires positive shares (> 0) for every participant",
        "INVALID_SPLIT_SHARES",
      );
    }
    return {
      userId: entry.userId,
      weight: entry.shares,
      shares: entry.shares,
    };
  });

  return {
    totalPaise,
    allocations: distributeByWeights(totalPaise, weighted),
  };
}

/**
 * Greedy minimum-transfer debt simplification in integer paise.
 * Preserves every participant's net balance without modifying expense history.
 */
export function simplifyGroupBalances(
  balances: ParticipantNetBalance[],
): SuggestedSettlementTransfer[] {
  const debtors = balances
    .filter((b) => b.netBalancePaise < 0)
    .map((b) => ({ userId: b.userId, remainingPaise: -b.netBalancePaise }))
    .sort((a, b) => b.remainingPaise - a.remainingPaise || a.userId.localeCompare(b.userId));

  const creditors = balances
    .filter((b) => b.netBalancePaise > 0)
    .map((b) => ({ userId: b.userId, remainingPaise: b.netBalancePaise }))
    .sort((a, b) => b.remainingPaise - a.remainingPaise || a.userId.localeCompare(b.userId));

  const transfers: SuggestedSettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const transferPaise = Math.min(debtor.remainingPaise, creditor.remainingPaise);

    if (transferPaise > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amountPaise: transferPaise,
        amount: fromPaise(transferPaise),
      });
    }

    debtor.remainingPaise -= transferPaise;
    creditor.remainingPaise -= transferPaise;

    if (debtor.remainingPaise === 0) i += 1;
    if (creditor.remainingPaise === 0) j += 1;
  }

  return transfers;
}
