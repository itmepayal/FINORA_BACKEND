import mongoose, { ClientSession, Types } from "mongoose";
import {
  AuditLogModel,
  BillModel,
  FinancialAccountModel,
  IBill,
  NotificationOutboxModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import { buildUnpaidBillFilter } from "./billQueries";
import { ApiError } from "../utils/ApiError";
import { buildPaginationMeta, PaginationMeta } from "../utils/pagination";
import {
  computeAccountsSummary,
  fromPaise,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";
import {
  daysUntilDueIst,
  isOverdueIst,
  startOfIstTodayUtcCalendar,
} from "../utils/istDate";
import {
  CreateBillInput,
  ListBillsQuery,
  PayBillInput,
  UpcomingBillsQuery,
  UpdateBillInput,
} from "../validators/bill.validator";

export const EARLY_PAY_WINDOW_DAYS = 7;

export interface BillView {
  _id: string;
  userId: string;
  accountId: string | null;
  paidTransactionId: string | null;
  seriesId: string | null;
  cycleDueDate: string | null;
  name: string;
  amount: number;
  amountPaise: number;
  currency: string;
  dueDate: string;
  paidAt: string | null;
  status: IBill["status"];
  isOverdue: boolean;
  daysUntilDue: number;
  isSubscription: boolean;
  subscriptionStatus: IBill["subscriptionStatus"] | null;
  recurrence: IBill["recurrence"];
  intervalDays: number | null;
  intervalMonths: number | null;
  anchorDay: number | null;
  endOfMonth: boolean;
  maxOccurrences: number | null;
  occurrenceCount: number;
  endDate: string | null;
  pausedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  trialEndsAt: string | null;
  snoozedUntil: string | null;
  reminderDays: number;
  vendor: string | null;
  priority: "low" | "medium" | "high";
  tags: string[];
  priceHistory: Array<{ amount: number; amountPaise: number; changedAt: string }>;
  icon: string | null;
  category: string | null;
  notes: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function daysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function addRecurrence(
  dueDate: Date,
  recurrence: IBill["recurrence"],
  anchorDay?: number | null,
  custom?: {
    intervalDays?: number | null;
    intervalMonths?: number | null;
    endOfMonth?: boolean;
  },
): Date {
  const y = dueDate.getUTCFullYear();
  const m = dueDate.getUTCMonth();
  const d = dueDate.getUTCDate();
  const targetAnchor =
    custom?.endOfMonth
      ? 31
      : anchorDay && anchorDay >= 1 && anchorDay <= 31
        ? anchorDay
        : d;

  if (recurrence === "weekly" || recurrence === "biweekly") {
    const next = new Date(dueDate);
    next.setUTCDate(next.getUTCDate() + (recurrence === "biweekly" ? 14 : 7));
    return next;
  }

  if (
    recurrence === "monthly" ||
    recurrence === "quarterly" ||
    recurrence === "half_yearly"
  ) {
    const monthsToAdd =
      recurrence === "half_yearly" ? 6 : recurrence === "quarterly" ? 3 : 1;
    const totalMonths = m + monthsToAdd;
    const nextYear = y + Math.floor(totalMonths / 12);
    const nextMonth = totalMonths % 12;
    const clampedDay = Math.min(targetAnchor, daysInUtcMonth(nextYear, nextMonth));
    return new Date(
      Date.UTC(
        nextYear,
        nextMonth,
        clampedDay,
        dueDate.getUTCHours(),
        dueDate.getUTCMinutes(),
        dueDate.getUTCSeconds(),
        dueDate.getUTCMilliseconds(),
      ),
    );
  }

  if (recurrence === "yearly") {
    const nextYear = y + 1;
    const clampedDay = Math.min(targetAnchor, daysInUtcMonth(nextYear, m));
    return new Date(
      Date.UTC(
        nextYear,
        m,
        clampedDay,
        dueDate.getUTCHours(),
        dueDate.getUTCMinutes(),
        dueDate.getUTCSeconds(),
        dueDate.getUTCMilliseconds(),
      ),
    );
  }

  if (recurrence === "custom") {
    if (custom?.intervalMonths && custom.intervalMonths > 0) {
      const totalMonths = m + custom.intervalMonths;
      const nextYear = y + Math.floor(totalMonths / 12);
      const nextMonth = totalMonths % 12;
      const clampedDay = Math.min(targetAnchor, daysInUtcMonth(nextYear, nextMonth));
      return new Date(
        Date.UTC(
          nextYear,
          nextMonth,
          clampedDay,
          dueDate.getUTCHours(),
          dueDate.getUTCMinutes(),
          dueDate.getUTCSeconds(),
          dueDate.getUTCMilliseconds(),
        ),
      );
    }
    const days = custom?.intervalDays && custom.intervalDays > 0 ? custom.intervalDays : 30;
    const next = new Date(dueDate);
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  return new Date(dueDate);
}

function toBillView(doc: Record<string, unknown>): BillView {
  const amountPaise =
    typeof doc.amountPaise === "number" && doc.amountPaise > 0
      ? doc.amountPaise
      : toPaise(Number(doc.amount ?? 0));
  const dueDate = new Date(doc.dueDate as Date);
  const daysUntilDue = daysUntilDueIst(dueDate);
  const status = (doc.status as IBill["status"]) ?? "upcoming";
  const isOverdue = isOverdueIst(dueDate, status);

  return {
    _id: String(doc._id),
    userId: String(doc.userId),
    accountId: doc.accountId ? String(doc.accountId) : null,
    paidTransactionId: doc.paidTransactionId ? String(doc.paidTransactionId) : null,
    seriesId: doc.seriesId ? String(doc.seriesId) : String(doc._id),
    cycleDueDate: doc.cycleDueDate
      ? new Date(doc.cycleDueDate as Date).toISOString()
      : dueDate.toISOString(),
    name: String(doc.name ?? ""),
    amount: fromPaise(amountPaise),
    amountPaise,
    currency: String(doc.currency ?? "INR"),
    dueDate: dueDate.toISOString(),
    paidAt: doc.paidAt ? new Date(doc.paidAt as Date).toISOString() : null,
    status,
    isOverdue,
    daysUntilDue,
    isSubscription: Boolean(doc.isSubscription),
    subscriptionStatus: Boolean(doc.isSubscription)
      ? ((doc.subscriptionStatus as IBill["subscriptionStatus"]) ?? "active")
      : (doc.subscriptionStatus as IBill["subscriptionStatus"]) ?? null,
    recurrence: (doc.recurrence as IBill["recurrence"]) ?? "monthly",
    intervalDays: typeof doc.intervalDays === "number" ? doc.intervalDays : null,
    intervalMonths: typeof doc.intervalMonths === "number" ? doc.intervalMonths : null,
    anchorDay: typeof doc.anchorDay === "number" ? doc.anchorDay : null,
    endOfMonth: Boolean(doc.endOfMonth),
    maxOccurrences:
      typeof doc.maxOccurrences === "number" ? doc.maxOccurrences : null,
    occurrenceCount:
      typeof doc.occurrenceCount === "number" && doc.occurrenceCount >= 1
        ? doc.occurrenceCount
        : 1,
    endDate: doc.endDate ? new Date(doc.endDate as Date).toISOString() : null,
    pausedAt: doc.pausedAt ? new Date(doc.pausedAt as Date).toISOString() : null,
    cancelledAt: doc.cancelledAt ? new Date(doc.cancelledAt as Date).toISOString() : null,
    cancellationReason:
      typeof doc.cancellationReason === "string" ? doc.cancellationReason : null,
    trialEndsAt: doc.trialEndsAt
      ? new Date(doc.trialEndsAt as Date).toISOString()
      : null,
    snoozedUntil: doc.snoozedUntil
      ? new Date(doc.snoozedUntil as Date).toISOString()
      : null,
    reminderDays: Number(doc.reminderDays ?? 3),
    vendor: typeof doc.vendor === "string" ? doc.vendor : null,
    priority:
      doc.priority === "low" || doc.priority === "high" ? doc.priority : "medium",
    tags: Array.isArray(doc.tags) ? doc.tags.map(String) : [],
    priceHistory: Array.isArray(doc.priceHistory)
      ? doc.priceHistory.map((p: Record<string, unknown>) => ({
          amount: Number(p.amount ?? 0),
          amountPaise: Number(p.amountPaise ?? 0),
          changedAt: new Date((p.changedAt as Date) ?? Date.now()).toISOString(),
        }))
      : [],
    icon: typeof doc.icon === "string" ? doc.icon : null,
    category: typeof doc.category === "string" ? doc.category : null,
    notes: typeof doc.notes === "string" ? doc.notes : null,
    deletedAt: doc.deletedAt ? new Date(doc.deletedAt as Date).toISOString() : null,
    createdAt: new Date((doc.createdAt as Date) ?? Date.now()).toISOString(),
    updatedAt: new Date((doc.updatedAt as Date) ?? Date.now()).toISOString(),
  };
}

async function ensureAccountOwned(userId: string, accountId: string) {
  const acc = await FinancialAccountModel.findOne({
    _id: new Types.ObjectId(accountId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
    isArchived: false,
  })
    .select("_id name currency")
    .lean()
    .exec();

  if (!acc) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }
  return acc;
}

async function resolveBillsCategoryId(userId: string): Promise<Types.ObjectId> {
  const userObjId = new Types.ObjectId(userId);
  const cat = await TransactionCategoryModel.findOne({
    deletedAt: null,
    $or: [{ isSystem: true }, { userId: userObjId }],
    name: { $regex: /^bills$/i },
  })
    .select("_id")
    .lean()
    .exec();

  if (cat) return cat._id as Types.ObjectId;

  const fallback = await TransactionCategoryModel.findOne({
    deletedAt: null,
    $or: [{ isSystem: true }, { userId: userObjId }],
    kind: { $in: ["expense", "all"] },
  })
    .select("_id")
    .lean()
    .exec();

  if (!fallback) {
    throw ApiError.notFound(
      "No expense category found for bill payment",
      "CATEGORY_NOT_FOUND",
    );
  }
  return fallback._id as Types.ObjectId;
}

async function writeBillAudit(userId: string, action: string, billId: string) {
  await AuditLogModel.create({
    userId: new Types.ObjectId(userId),
    action,
    resourceType: "bill",
    resourceId: billId,
  }).catch(() => undefined);
}

async function cancelPendingBillReminders(userId: string, billId: string) {
  if (!NotificationOutboxModel || typeof NotificationOutboxModel.updateMany !== "function") {
    return;
  }
  await NotificationOutboxModel.updateMany(
    {
      userId: new Types.ObjectId(userId),
      category: "bill",
      status: "pending",
      "data.billId": billId,
    },
    {
      $set: {
        status: "cancelled",
        lastError: "Bill status changed",
      },
    },
  )
    .exec()
    .catch(() => undefined);
}

export async function createBill(userId: string, input: CreateBillInput) {
  if (input.accountId) {
    await ensureAccountOwned(userId, input.accountId);
  }

  const amountPaise = toPaise(input.amount);
  const due = new Date(input.dueDate);
  const billObjId = new Types.ObjectId();
  const cycleDue = new Date(
    Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()),
  );
  const created = await BillModel.create({
    _id: billObjId,
    userId: new Types.ObjectId(userId),
    accountId: input.accountId ? new Types.ObjectId(input.accountId) : null,
    seriesId: billObjId,
    cycleDueDate: cycleDue,
    name: input.name,
    amount: fromPaise(amountPaise),
    amountPaise,
    currency: input.currency,
    dueDate: due,
    status: "upcoming",
    isSubscription: input.isSubscription,
    subscriptionStatus: input.isSubscription ? "active" : null,
    recurrence: input.recurrence,
    intervalDays: input.intervalDays ?? null,
    intervalMonths: input.intervalMonths ?? null,
    anchorDay: due.getUTCDate(),
    endOfMonth: Boolean(input.endOfMonth),
    maxOccurrences: input.maxOccurrences ?? null,
    occurrenceCount: 1,
    endDate: input.endDate ? new Date(input.endDate) : null,
    trialEndsAt: input.trialEndsAt ? new Date(input.trialEndsAt) : null,
    reminderDays: input.reminderDays,
    vendor: input.vendor ?? null,
    priority: input.priority ?? "medium",
    tags: input.tags ?? [],
    icon: input.icon ?? null,
    category: input.category ?? null,
    notes: input.notes ?? null,
  });

  await writeBillAudit(userId, "BILL_CREATED", String(created._id));
  return {
    bill: toBillView(created.toObject() as unknown as Record<string, unknown>),
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function listBills(userId: string, query: ListBillsQuery) {
  const userObjId = new Types.ObjectId(userId);
  const todayStart = startOfIstTodayUtcCalendar();
  const baseFilter: Record<string, unknown> = {
    userId: userObjId,
    deletedAt: null,
  };
  const filter: Record<string, unknown> = { ...baseFilter };

  if (query.status) filter.status = query.status;
  if (query.recurrence) filter.recurrence = query.recurrence;
  if (typeof query.isSubscription === "boolean") {
    filter.isSubscription = query.isSubscription;
  }
  if (query.subscriptionStatus) {
    filter.subscriptionStatus = query.subscriptionStatus;
  }
  if (query.overdue === true) {
    filter.status = "upcoming";
    filter.dueDate = { $lt: todayStart };
  } else if (query.overdue === false) {
    filter.$or = [{ status: "paid" }, { dueDate: { $gte: todayStart } }];
  }
  if (query.search) {
    filter.name = { $regex: escapeRegex(query.search), $options: "i" };
  }

  const dir = query.sortOrder === "desc" ? -1 : 1;
  const sortField =
    query.sortBy === "amount"
      ? "amountPaise"
      : query.sortBy === "createdAt"
        ? "createdAt"
        : "dueDate";
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const skip = (page - 1) * limit;

  const [rawBills, total, summaryAgg] = await Promise.all([
    BillModel.find(filter)
      .sort({ [sortField]: dir, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    BillModel.countDocuments(filter).exec(),
    BillModel.aggregate<{
      _id: string;
      count: number;
      totalPaise: number;
      overdueCount: number;
    }>([
      { $match: baseFilter },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalPaise: {
            $sum: {
              $cond: [
                { $gt: ["$amountPaise", 0] },
                "$amountPaise",
                { $round: [{ $multiply: ["$amount", 100] }, 0] },
              ],
            },
          },
          overdueCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "upcoming"] },
                    { $lt: ["$dueDate", todayStart] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]).exec(),
  ]);

  let upcomingCount = 0;
  let overdueCount = 0;
  let paidCount = 0;
  let totalUpcomingPaise = 0;
  let totalPaidPaise = 0;

  for (const row of summaryAgg) {
    if (row._id === "upcoming") {
      upcomingCount += row.count;
      overdueCount += row.overdueCount;
      totalUpcomingPaise += Math.round(row.totalPaise);
    } else if (row._id === "paid") {
      paidCount += row.count;
      totalPaidPaise += Math.round(row.totalPaise);
    }
  }

  return {
    items: rawBills.map((b) =>
      toBillView(b as unknown as Record<string, unknown>),
    ),
    summary: {
      totalBills: upcomingCount + paidCount,
      upcomingCount,
      overdueCount,
      paidCount,
      totalUpcomingAmount: fromPaise(totalUpcomingPaise),
      totalUpcomingPaise,
      totalPaidAmount: fromPaise(totalPaidPaise),
      totalPaidPaise,
    },
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getUpcomingBills(
  userId: string,
  query: UpcomingBillsQuery,
) {
  const cutoff = startOfIstTodayUtcCalendar();
  cutoff.setUTCDate(cutoff.getUTCDate() + query.days);
  cutoff.setUTCHours(23, 59, 59, 999);

  const rawBills = await BillModel.find(
    buildUnpaidBillFilter(userId, { dueDate: { $lte: cutoff } }),
  )
    .sort({ dueDate: 1 })
    .lean()
    .exec();

  const items = rawBills.map((b) =>
    toBillView(b as unknown as Record<string, unknown>),
  );
  const totalPaise = items.reduce((s, b) => s + b.amountPaise, 0);

  return {
    items,
    totalAmount: fromPaise(totalPaise),
    totalPaise,
    count: items.length,
  };
}

export async function getOverdueBills(userId: string) {
  const todayStart = startOfIstTodayUtcCalendar();

  const rawBills = await BillModel.find(
    buildUnpaidBillFilter(userId, { dueDate: { $lt: todayStart } }),
  )
    .sort({ dueDate: 1 })
    .lean()
    .exec();

  const items = rawBills.map((b) =>
    toBillView(b as unknown as Record<string, unknown>),
  );
  const totalPaise = items.reduce((s, b) => s + b.amountPaise, 0);

  return {
    items,
    totalAmount: fromPaise(totalPaise),
    totalPaise,
    count: items.length,
  };
}

export async function getBillHistory(
  userId: string,
  page = 1,
  limit = 20,
): Promise<{ items: BillView[]; pagination: PaginationMeta }> {
  const filter = {
    userId: new Types.ObjectId(userId),
    status: "paid" as const,
    deletedAt: null,
  };
  const skip = (page - 1) * limit;

  const [rawBills, total] = await Promise.all([
    BillModel.find(filter)
      .sort({ paidAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    BillModel.countDocuments(filter).exec(),
  ]);

  return {
    items: rawBills.map((b) =>
      toBillView(b as unknown as Record<string, unknown>),
    ),
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getDeletedBills(
  userId: string,
  page = 1,
  limit = 20,
): Promise<{ items: BillView[]; pagination: PaginationMeta }> {
  const filter = {
    userId: new Types.ObjectId(userId),
    deletedAt: { $ne: null },
  };
  const skip = (page - 1) * limit;

  const [rawBills, total] = await Promise.all([
    BillModel.find(filter)
      .sort({ deletedAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    BillModel.countDocuments(filter).exec(),
  ]);

  return {
    items: rawBills.map((b) =>
      toBillView(b as unknown as Record<string, unknown>),
    ),
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getBillById(userId: string, billId: string) {
  const raw = await BillModel.findOne({
    _id: new Types.ObjectId(billId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!raw) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  return { bill: toBillView(raw as unknown as Record<string, unknown>) };
}

export async function updateBill(
  userId: string,
  billId: string,
  input: UpdateBillInput,
) {
  const existing = await BillModel.findOne({
    _id: new Types.ObjectId(billId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!existing) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  if (existing.status === "paid") {
    const hasLockedFields =
      input.amount !== undefined ||
      input.dueDate !== undefined ||
      input.accountId !== undefined ||
      input.recurrence !== undefined ||
      input.isSubscription !== undefined;
    if (hasLockedFields) {
      throw new ApiError(
        409,
        "Paid bills can only update name, notes, or reminderDays",
        "PAID_BILL_EDIT_LOCKED",
      );
    }
  }

  if (input.accountId) {
    await ensureAccountOwned(userId, input.accountId);
  }

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.notes !== undefined) updates.notes = input.notes;
  if (input.amount !== undefined) {
    const amountPaise = toPaise(input.amount);
    updates.amountPaise = amountPaise;
    updates.amount = fromPaise(amountPaise);
    const oldPaise =
      typeof existing.amountPaise === "number" && existing.amountPaise > 0
        ? existing.amountPaise
        : toPaise(existing.amount);
    if (oldPaise !== amountPaise) {
      const existingHist = Array.isArray(existing.priceHistory)
        ? existing.priceHistory
        : [];
      updates.priceHistory = [
        ...existingHist,
        {
          amount: fromPaise(oldPaise),
          amountPaise: oldPaise,
          changedAt: new Date(),
        },
      ];
    }
  }
  if (input.dueDate !== undefined) {
    const nextDue = new Date(input.dueDate);
    updates.dueDate = nextDue;
    updates.anchorDay = nextDue.getUTCDate();
  }
  if (input.recurrence !== undefined) updates.recurrence = input.recurrence;
  if (input.intervalDays !== undefined) updates.intervalDays = input.intervalDays;
  if (input.intervalMonths !== undefined) updates.intervalMonths = input.intervalMonths;
  if (input.endOfMonth !== undefined) updates.endOfMonth = input.endOfMonth;
  if (input.maxOccurrences !== undefined) updates.maxOccurrences = input.maxOccurrences;
  if (input.endDate !== undefined) {
    updates.endDate = input.endDate ? new Date(input.endDate) : null;
  }
  if (input.trialEndsAt !== undefined) {
    updates.trialEndsAt = input.trialEndsAt ? new Date(input.trialEndsAt) : null;
  }
  if (input.isSubscription !== undefined) {
    updates.isSubscription = input.isSubscription;
  }
  if (input.reminderDays !== undefined) updates.reminderDays = input.reminderDays;
  if (input.vendor !== undefined) updates.vendor = input.vendor;
  if (input.priority !== undefined) updates.priority = input.priority;
  if (input.tags !== undefined) updates.tags = input.tags;
  if (input.icon !== undefined) updates.icon = input.icon;
  if (input.category !== undefined) updates.category = input.category;
  if (input.accountId !== undefined) {
    updates.accountId = input.accountId
      ? new Types.ObjectId(input.accountId)
      : null;
  }

  const updated = await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: updates },
    { new: true, runValidators: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  await writeBillAudit(userId, "BILL_UPDATED", billId);
  return { bill: toBillView(updated as unknown as Record<string, unknown>) };
}

function isReplicaSetUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("Transaction numbers are only allowed on a replica set") ||
    msg.includes("Sessions are not supported")
  );
}

export async function markBillPaid(
  userId: string,
  billId: string,
  input: PayBillInput,
) {
  const userObjId = new Types.ObjectId(userId);
  const bill = await BillModel.findOne({
    _id: new Types.ObjectId(billId),
    userId: userObjId,
    deletedAt: null,
  }).exec();

  if (!bill) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  const effectiveKey = input.idempotencyKey?.trim() || null;
  if (bill.status === "paid") {
    if (
      effectiveKey &&
      bill.paymentIdempotencyKey === effectiveKey &&
      bill.paidTransactionId
    ) {
      const [existingTx, existingNext] = await Promise.all([
        TransactionModel.findOne({
          _id: bill.paidTransactionId,
          userId: userObjId,
          deletedAt: null,
        }).exec(),
        bill.recurrence !== "once"
          ? BillModel.findOne({
              userId: userObjId,
              parentBillId: bill._id,
              deletedAt: null,
            })
              .lean()
              .exec()
          : Promise.resolve(null),
      ]);
      return {
        bill: toBillView(bill.toObject() as unknown as Record<string, unknown>),
        transaction: existingTx,
        nextRecurringBill: existingNext
          ? toBillView(existingNext as unknown as Record<string, unknown>)
          : null,
        replay: true,
      };
    }
    throw new ApiError(409, "Bill is already marked as paid", "BILL_ALREADY_PAID");
  }

  const daysUntilDue = daysUntilDueIst(new Date(bill.dueDate));
  if (daysUntilDue > EARLY_PAY_WINDOW_DAYS) {
    const dueLabel = new Date(bill.dueDate).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    throw new ApiError(
      422,
      `Bill is not due yet (due on ${dueLabel})`,
      "BILL_NOT_DUE_YET",
    );
  }

  const seriesObjId = bill.seriesId ?? bill.parentBillId ?? bill._id;
  const dueObj = new Date(bill.dueDate);
  const cycleDue =
    bill.cycleDueDate ??
    new Date(
      Date.UTC(dueObj.getUTCFullYear(), dueObj.getUTCMonth(), dueObj.getUTCDate()),
    );
  const duplicatePaidCycle = await BillModel.findOne({
    _id: { $ne: bill._id },
    userId: userObjId,
    seriesId: seriesObjId,
    cycleDueDate: cycleDue,
    status: "paid",
    deletedAt: null,
  })
    .lean()
    .exec();
  if (duplicatePaidCycle) {
    throw new ApiError(
      409,
      "This bill cycle has already been paid",
      "BILL_CYCLE_ALREADY_PAID",
    );
  }

  const effectiveAccountId =
    input.accountId ?? (bill.accountId ? String(bill.accountId) : undefined);
  if (!effectiveAccountId) {
    throw new ApiError(
      400,
      "accountId is required to pay this bill",
      "VALIDATION_ERROR",
    );
  }

  const account = await ensureAccountOwned(userId, effectiveAccountId);
  const billCurrency = (bill.currency || "INR").toUpperCase();
  const accCurrency = (account.currency || "INR").toUpperCase();
  if (billCurrency !== accCurrency) {
    throw new ApiError(
      400,
      `Bill currency (${billCurrency}) does not match account currency (${accCurrency})`,
      "CURRENCY_MISMATCH",
    );
  }

  const amountPaise =
    typeof bill.amountPaise === "number" && bill.amountPaise > 0
      ? bill.amountPaise
      : toPaise(bill.amount);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new ApiError(400, "Bill amount must be greater than 0", "VALIDATION_ERROR");
  }

  const categoryId = await resolveBillsCategoryId(userId);
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();

  const runAtomicSteps = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let createdTxId: Types.ObjectId | null = null;
    let lockedPaying = false;
    let markedPaid = false;

    try {
      const lockedBill = await BillModel.findOneAndUpdate(
        {
          _id: bill._id,
          userId: userObjId,
          status: "upcoming",
          deletedAt: null,
        },
        { $set: { status: "paying" } },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      if (!lockedBill) {
        const latest = await BillModel.findOne({
          _id: bill._id,
          userId: userObjId,
          deletedAt: null,
        })
          .lean()
          .exec();
        if (latest?.status === "paying") {
          throw new ApiError(
            409,
            "Bill payment is already in progress",
            "BILL_PAYMENT_IN_PROGRESS",
          );
        }
        throw new ApiError(
          409,
          "Bill is already marked as paid",
          "BILL_ALREADY_PAID",
        );
      }
      lockedPaying = true;

      const summary = await computeAccountsSummary(userId, false);
      const computedAcc = summary.accounts.find((a) => a._id === effectiveAccountId);
      const availablePaise =
        computedAcc?.availableBalancePaise ?? computedAcc?.currentBalancePaise ?? 0;
      const totalAvailablePaise =
        summary.totalAvailableBalancePaise ?? summary.totalBalancePaise;
      if (amountPaise > availablePaise || amountPaise > totalAvailablePaise) {
        throw new ApiError(
          400,
          "Insufficient available balance in selected account",
          "INSUFFICIENT_BALANCE",
        );
      }

      const txPayload = {
        userId: userObjId,
        accountId: new Types.ObjectId(effectiveAccountId),
        categoryId,
        type: "expense" as const,
        status: "posted" as const,
        amountPaise,
        amount: fromPaise(amountPaise),
        currency: billCurrency,
        name: bill.name,
        occurredAt: paidAt,
        paymentMethod: "Bill payment",
        note: input.note ?? `Bill payment: ${bill.name}`,
        relatedEntityType: "bill" as const,
        relatedEntityId: bill._id,
        billId: bill._id,
        seriesId: seriesObjId,
        cycleDueDate: cycleDue,
        ...(effectiveKey ? { idempotencyKey: effectiveKey } : {}),
      };

      const created = session
        ? await TransactionModel.create([txPayload], opt)
        : await TransactionModel.create(txPayload);
      const tx = Array.isArray(created) ? created[0] : created;
      createdTxId = tx._id as Types.ObjectId;

      if (!session) {
        const postSummary = await computeAccountsSummary(userId, false);
        const postAcc = postSummary.accounts.find((a) => a._id === effectiveAccountId);
        const postAccAvail =
          postAcc?.availableBalancePaise ?? postAcc?.currentBalancePaise ?? 0;
        const postTotalAvail =
          postSummary.totalAvailableBalancePaise ?? postSummary.totalBalancePaise;
        if (postAccAvail < 0 || postTotalAvail < 0) {
          throw new ApiError(
            400,
            "Insufficient available balance in selected account",
            "INSUFFICIENT_BALANCE",
          );
        }
      }

      const paidBill = await BillModel.findOneAndUpdate(
        {
          _id: bill._id,
          userId: userObjId,
          status: "paying",
          deletedAt: null,
        },
        {
          $set: {
            status: "paid",
            paidAt,
            accountId: new Types.ObjectId(effectiveAccountId),
            paidTransactionId: tx._id,
            ...(effectiveKey ? { paymentIdempotencyKey: effectiveKey } : {}),
          },
        },
        { new: true, ...opt },
      )
        .lean()
        .exec();

      if (!paidBill) {
        throw new ApiError(
          409,
          "Bill is already marked as paid",
          "BILL_ALREADY_PAID",
        );
      }
      markedPaid = true;

      let nextBill: BillView | null = null;
      const currentOcc =
        typeof bill.occurrenceCount === "number" && bill.occurrenceCount >= 1
          ? bill.occurrenceCount
          : 1;
      const withinMaxOcc =
        !bill.maxOccurrences || currentOcc < bill.maxOccurrences;
      const canGenerateNext =
        bill.recurrence !== "once" &&
        bill.subscriptionStatus !== "paused" &&
        bill.subscriptionStatus !== "cancelled" &&
        withinMaxOcc;
      if (canGenerateNext) {
        const anchorDay = bill.anchorDay ?? bill.dueDate.getUTCDate();
        const nextDue = addRecurrence(bill.dueDate, bill.recurrence, anchorDay, {
          intervalDays: bill.intervalDays,
          intervalMonths: bill.intervalMonths,
          endOfMonth: Boolean(bill.endOfMonth),
        });
        const withinEndDate =
          !bill.endDate || nextDue.getTime() <= new Date(bill.endDate).getTime();
        if (withinEndDate) {
          const nextCycleDue = new Date(
            Date.UTC(
              nextDue.getUTCFullYear(),
              nextDue.getUTCMonth(),
              nextDue.getUTCDate(),
            ),
          );
          const existingNextQuery = BillModel.findOne({
            userId: bill.userId,
            deletedAt: null,
            $or: [
              { parentBillId: bill._id, dueDate: nextDue },
              {
                _id: { $ne: bill._id },
                seriesId: seriesObjId,
                status: { $in: ["upcoming", "paying"] },
              },
            ],
          });
          if (session) {
            existingNextQuery.session(session);
          }
          const existingNext = await existingNextQuery.lean().exec();

          if (existingNext) {
            nextBill = toBillView(
              existingNext as unknown as Record<string, unknown>,
            );
          } else {
            const nextPayload = {
              userId: bill.userId,
              accountId: new Types.ObjectId(effectiveAccountId),
              parentBillId: bill._id,
              seriesId: seriesObjId,
              cycleDueDate: nextCycleDue,
              name: bill.name,
              amount: fromPaise(amountPaise),
              amountPaise,
              currency: billCurrency,
              dueDate: nextDue,
              status: "upcoming" as const,
              isSubscription: bill.isSubscription,
              subscriptionStatus: bill.isSubscription
                ? (bill.subscriptionStatus ?? "active")
                : null,
              recurrence: bill.recurrence,
              intervalDays: bill.intervalDays ?? null,
              intervalMonths: bill.intervalMonths ?? null,
              anchorDay,
              endOfMonth: Boolean(bill.endOfMonth),
              maxOccurrences: bill.maxOccurrences ?? null,
              occurrenceCount: currentOcc + 1,
              endDate: bill.endDate ?? null,
              reminderDays: bill.reminderDays,
              vendor: bill.vendor ?? null,
              priority: bill.priority ?? "medium",
              tags: bill.tags ?? [],
              icon: bill.icon ?? null,
              category: bill.category ?? null,
              notes: bill.notes ?? null,
            };
            const createdNextRaw = session
              ? await BillModel.create([nextPayload], opt)
              : await BillModel.create(nextPayload);
            const createdNext = Array.isArray(createdNextRaw)
              ? createdNextRaw[0]
              : createdNextRaw;
            nextBill = toBillView(
              (typeof createdNext.toObject === "function"
                ? createdNext.toObject()
                : createdNext) as unknown as Record<string, unknown>,
            );
          }
        }
      }

      await syncCachedAccountBalances(
        userId,
        [effectiveAccountId],
        session,
      ).catch(() => undefined);

      return {
        paidBillView: toBillView(paidBill as unknown as Record<string, unknown>),
        tx,
        nextBill,
      };
    } catch (err) {
      if (!session) {
        if (markedPaid || lockedPaying) {
          await BillModel.updateOne(
            { _id: bill._id, userId: userObjId },
            {
              $set: {
                status: "upcoming",
                paidAt: null,
                paidTransactionId: null,
                paymentIdempotencyKey: null,
              },
            },
          )
            .exec()
            .catch(() => undefined);
        }
        if (createdTxId) {
          await TransactionModel.updateOne(
            { _id: createdTxId, userId: userObjId },
            { $set: { status: "voided", deletedAt: new Date() } },
          )
            .exec()
            .catch(() => undefined);
        }
      }
      throw err;
    }
  };

  let result: {
    paidBillView: BillView;
    tx: InstanceType<typeof TransactionModel>;
    nextBill: BillView | null;
  };

  const session = await mongoose.startSession();
  try {
    let txResult: typeof result | undefined;
    await session.withTransaction(async () => {
      txResult = await runAtomicSteps(session);
    });
    if (!txResult) {
      throw new ApiError(500, "Bill payment failed", "INTERNAL_SERVER_ERROR");
    }
    result = txResult;
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      result = await runAtomicSteps(undefined);
    } else {
      throw sessionErr;
    }
  } finally {
    await session.endSession();
  }

  await cancelPendingBillReminders(userId, billId);
  await writeBillAudit(userId, "BILL_PAID", billId);

  return {
    bill: result.paidBillView,
    transaction: result.tx,
    nextRecurringBill: result.nextBill,
    replay: false,
  };
}

export async function deleteBill(userId: string, billId: string) {
  const existing = await BillModel.findOne({
    _id: new Types.ObjectId(billId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!existing) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }
  if (existing.status === "paid") {
    throw new ApiError(
      409,
      "Paid bill delete nahi ho sakta. Undo payment use karo.",
      "PAID_BILL_DELETE_BLOCKED",
    );
  }

  await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  )
    .lean()
    .exec();

  await cancelPendingBillReminders(userId, billId);
  await writeBillAudit(userId, "BILL_DELETED", billId);
  return { deletedId: billId };
}

export async function undoBillPayment(userId: string, billId: string) {
  const userObjId = new Types.ObjectId(userId);
  const billObjId = new Types.ObjectId(billId);
  const bill = await BillModel.findOne({
    _id: billObjId,
    userId: userObjId,
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!bill) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  if (bill.status !== "paid") {
    return {
      bill: toBillView(bill as unknown as Record<string, unknown>),
      undone: false,
    };
  }

  const now = new Date();
  const runUndo = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    if (bill.paidTransactionId) {
      await TransactionModel.updateOne(
        {
          _id: bill.paidTransactionId,
          userId: userObjId,
          deletedAt: null,
        },
        { $set: { status: "voided", deletedAt: now, voidedAt: now } },
        opt,
      ).exec();
    }

    const childNext = await BillModel.findOne({
      userId: userObjId,
      parentBillId: billObjId,
      status: "upcoming",
      paidTransactionId: null,
      deletedAt: null,
    })
      .lean()
      .exec();

    if (childNext) {
      const createdMs = new Date(childNext.createdAt).getTime();
      const updatedMs = new Date(childNext.updatedAt).getTime();
      if (Math.abs(updatedMs - createdMs) <= 1000) {
        await BillModel.updateOne(
          { _id: childNext._id, userId: userObjId, status: "upcoming" },
          { $set: { deletedAt: now } },
          opt,
        ).exec();
      }
    }

    const reverted = await BillModel.findOneAndUpdate(
      { _id: billObjId, userId: userObjId, status: "paid", deletedAt: null },
      {
        $set: {
          status: "upcoming",
          paidAt: null,
          paidTransactionId: null,
          paymentIdempotencyKey: null,
        },
      },
      { new: true, ...opt },
    )
      .lean()
      .exec();

    if (bill.accountId) {
      await syncCachedAccountBalances(
        userId,
        [String(bill.accountId)],
        session,
      ).catch(() => undefined);
    }

    return reverted;
  };

  let revertedBill: Record<string, unknown> | null = null;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      revertedBill = (await runUndo(session)) as Record<string, unknown> | null;
    });
  } catch (sessionErr) {
    if (isReplicaSetUnsupportedError(sessionErr)) {
      revertedBill = (await runUndo(undefined)) as Record<string, unknown> | null;
    } else {
      throw sessionErr;
    }
  } finally {
    await session.endSession();
  }

  await writeBillAudit(userId, "BILL_PAYMENT_UNDONE", billId);

  return {
    bill: toBillView(
      (revertedBill ?? bill) as unknown as Record<string, unknown>,
    ),
    undone: true,
  };
}

export async function pauseSubscription(userId: string, billId: string) {
  const updated = await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
      subscriptionStatus: { $ne: "cancelled" },
    },
    {
      $set: {
        isSubscription: true,
        subscriptionStatus: "paused",
        pausedAt: new Date(),
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Subscription not found or already cancelled", "BILL_NOT_FOUND");
  }

  await cancelPendingBillReminders(userId, billId);
  await writeBillAudit(userId, "SUBSCRIPTION_PAUSED", billId);
  return { bill: toBillView(updated as unknown as Record<string, unknown>) };
}

export async function resumeSubscription(userId: string, billId: string) {
  const existing = await BillModel.findOne({
    _id: new Types.ObjectId(billId),
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  })
    .lean()
    .exec();

  if (!existing) {
    throw ApiError.notFound("Subscription not found", "BILL_NOT_FOUND");
  }
  if (existing.subscriptionStatus === "cancelled") {
    throw new ApiError(409, "Cancelled subscriptions cannot be resumed", "SUBSCRIPTION_CANCELLED");
  }

  const todayStart = startOfIstTodayUtcCalendar();
  const anchorDay = existing.anchorDay ?? new Date(existing.dueDate).getUTCDate();
  let nextDue = new Date(existing.dueDate);
  if (existing.recurrence !== "once") {
    while (nextDue.getTime() < todayStart.getTime()) {
      nextDue = addRecurrence(nextDue, existing.recurrence, anchorDay, {
        intervalDays: existing.intervalDays,
        intervalMonths: existing.intervalMonths,
        endOfMonth: Boolean(existing.endOfMonth),
      });
    }
  } else if (nextDue.getTime() < todayStart.getTime()) {
    nextDue = todayStart;
  }

  const updated = await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    {
      $set: {
        isSubscription: true,
        subscriptionStatus: "active",
        pausedAt: null,
        dueDate: nextDue,
        anchorDay,
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Subscription not found", "BILL_NOT_FOUND");
  }

  await writeBillAudit(userId, "SUBSCRIPTION_RESUMED", billId);
  return { bill: toBillView(updated as unknown as Record<string, unknown>) };
}

export async function cancelSubscription(
  userId: string,
  billId: string,
  reason?: string | null,
) {
  const updated = await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      deletedAt: null,
    },
    {
      $set: {
        isSubscription: true,
        subscriptionStatus: "cancelled",
        cancelledAt: new Date(),
        ...(reason !== undefined ? { cancellationReason: reason } : {}),
      },
    },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Subscription not found", "BILL_NOT_FOUND");
  }

  await cancelPendingBillReminders(userId, billId);
  await writeBillAudit(userId, "SUBSCRIPTION_CANCELLED", billId);
  return { bill: toBillView(updated as unknown as Record<string, unknown>) };
}

export async function restoreBill(userId: string, billId: string) {
  const userObjId = new Types.ObjectId(userId);
  const billObjId = new Types.ObjectId(billId);
  const deletedDoc = await BillModel.findOne({
    _id: billObjId,
    userId: userObjId,
    deletedAt: { $ne: null },
  })
    .lean()
    .exec();

  if (!deletedDoc) {
    throw ApiError.notFound("Deleted bill not found", "BILL_NOT_FOUND");
  }

  const seriesId = deletedDoc.seriesId ?? deletedDoc.parentBillId ?? null;
  if (seriesId) {
    const conflictOr: Record<string, unknown>[] = [];
    if (deletedDoc.cycleDueDate) {
      conflictOr.push({ seriesId, cycleDueDate: deletedDoc.cycleDueDate });
    }
    if (deletedDoc.status === "upcoming" || deletedDoc.status === "paying") {
      conflictOr.push({ seriesId, status: { $in: ["upcoming", "paying"] } });
    }
    if (conflictOr.length > 0) {
      const existingActive = await BillModel.findOne({
        _id: { $ne: billObjId },
        userId: userObjId,
        deletedAt: null,
        $or: conflictOr,
      })
        .lean()
        .exec();
      if (existingActive) {
        throw new ApiError(
          409,
          "An active bill already exists for this cycle",
          "BILL_RESTORE_CONFLICT",
        );
      }
    }
  }

  let restored: Record<string, unknown> | null = null;
  try {
    restored = (await BillModel.findOneAndUpdate(
      {
        _id: billObjId,
        userId: userObjId,
        deletedAt: { $ne: null },
      },
      { $set: { deletedAt: null } },
      { new: true },
    )
      .lean()
      .exec()) as Record<string, unknown> | null;
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      throw new ApiError(
        409,
        "An active bill already exists for this cycle",
        "BILL_RESTORE_CONFLICT",
      );
    }
    throw err;
  }

  if (!restored) {
    throw ApiError.notFound("Deleted bill not found", "BILL_NOT_FOUND");
  }

  await writeBillAudit(userId, "BILL_RESTORED", billId);
  return { bill: toBillView(restored as unknown as Record<string, unknown>) };
}

export async function snoozeBill(
  userId: string,
  billId: string,
  snoozeDays = 1,
) {
  const snoozedUntil = new Date(Date.now() + Math.max(1, snoozeDays) * 86400000);
  const updated = await BillModel.findOneAndUpdate(
    {
      _id: new Types.ObjectId(billId),
      userId: new Types.ObjectId(userId),
      status: "upcoming",
      deletedAt: null,
    },
    { $set: { snoozedUntil } },
    { new: true },
  )
    .lean()
    .exec();

  if (!updated) {
    throw ApiError.notFound("Upcoming bill not found", "BILL_NOT_FOUND");
  }

  await cancelPendingBillReminders(userId, billId);
  await writeBillAudit(userId, "BILL_SNOOZED", billId);
  return { bill: toBillView(updated as unknown as Record<string, unknown>) };
}
