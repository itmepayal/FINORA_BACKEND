import mongoose, { ClientSession, Types } from "mongoose";
import {
  AuditLogModel,
  BillModel,
  FinancialAccountModel,
  IBill,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import { ApiError } from "../utils/ApiError";
import { buildPaginationMeta, PaginationMeta } from "../utils/pagination";
import {
  computeAccountsSummary,
  fromPaise,
  syncCachedAccountBalances,
  toPaise,
} from "./accountBalance.service";
import {
  CreateBillInput,
  ListBillsQuery,
  PayBillInput,
  UpcomingBillsQuery,
  UpdateBillInput,
} from "../validators/bill.validator";

export interface BillView {
  _id: string;
  userId: string;
  accountId: string | null;
  paidTransactionId: string | null;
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
  recurrence: IBill["recurrence"];
  reminderDays: number;
  createdAt: string;
  updatedAt: string;
}

function startOfUtcToday(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function addRecurrence(dueDate: Date, recurrence: IBill["recurrence"]): Date {
  const next = new Date(dueDate);
  if (recurrence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
  } else if (recurrence === "monthly") {
    next.setUTCMonth(next.getUTCMonth() + 1);
  } else if (recurrence === "yearly") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  }
  return next;
}

function toBillView(doc: Record<string, unknown>): BillView {
  const amountPaise =
    typeof doc.amountPaise === "number" && doc.amountPaise > 0
      ? doc.amountPaise
      : toPaise(Number(doc.amount ?? 0));
  const dueDate = new Date(doc.dueDate as Date);
  const todayStart = startOfUtcToday();
  const dueStart = new Date(
    Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate()),
  );
  const daysUntilDue = Math.round(
    (dueStart.getTime() - todayStart.getTime()) / 86400000,
  );
  const status = (doc.status as IBill["status"]) ?? "upcoming";
  const isOverdue = status === "upcoming" && daysUntilDue < 0;

  return {
    _id: String(doc._id),
    userId: String(doc.userId),
    accountId: doc.accountId ? String(doc.accountId) : null,
    paidTransactionId: doc.paidTransactionId ? String(doc.paidTransactionId) : null,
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
    recurrence: (doc.recurrence as IBill["recurrence"]) ?? "monthly",
    reminderDays: Number(doc.reminderDays ?? 3),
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

export async function createBill(userId: string, input: CreateBillInput) {
  if (input.accountId) {
    await ensureAccountOwned(userId, input.accountId);
  }

  const amountPaise = toPaise(input.amount);
  const created = await BillModel.create({
    userId: new Types.ObjectId(userId),
    accountId: input.accountId ? new Types.ObjectId(input.accountId) : null,
    name: input.name,
    amount: fromPaise(amountPaise),
    amountPaise,
    currency: input.currency,
    dueDate: new Date(input.dueDate),
    status: "upcoming",
    isSubscription: input.isSubscription,
    recurrence: input.recurrence,
    reminderDays: input.reminderDays,
  });

  await writeBillAudit(userId, "BILL_CREATED", String(created._id));
  return {
    bill: toBillView(created.toObject() as unknown as Record<string, unknown>),
  };
}

export async function listBills(userId: string, query: ListBillsQuery) {
  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
    deletedAt: null,
  };
  if (query.status) filter.status = query.status;
  if (query.recurrence) filter.recurrence = query.recurrence;
  if (typeof query.isSubscription === "boolean") {
    filter.isSubscription = query.isSubscription;
  }

  const rawBills = await BillModel.find(filter)
    .sort({ dueDate: 1 })
    .lean()
    .exec();

  let views = rawBills.map((b) =>
    toBillView(b as unknown as Record<string, unknown>),
  );

  if (typeof query.overdue === "boolean") {
    views = views.filter((b) => b.isOverdue === query.overdue);
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    views = views.filter((b) => b.name.toLowerCase().includes(q));
  }

  const dir = query.sortOrder === "desc" ? -1 : 1;
  views.sort((a, b) => {
    if (query.sortBy === "amount") return (a.amountPaise - b.amountPaise) * dir;
    if (query.sortBy === "createdAt") {
      return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
    }
    return (new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()) * dir;
  });

  const upcomingViews = views.filter((b) => b.status === "upcoming");
  const paidViews = views.filter((b) => b.status === "paid");
  const totalUpcomingPaise = upcomingViews.reduce((s, b) => s + b.amountPaise, 0);
  const totalPaidPaise = paidViews.reduce((s, b) => s + b.amountPaise, 0);

  const total = views.length;
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 20;
  const skip = (page - 1) * limit;
  const items = views.slice(skip, skip + limit);

  return {
    items,
    summary: {
      totalBills: total,
      upcomingCount: upcomingViews.length,
      overdueCount: upcomingViews.filter((b) => b.isOverdue).length,
      paidCount: paidViews.length,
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
  const cutoff = startOfUtcToday();
  cutoff.setUTCDate(cutoff.getUTCDate() + query.days);
  cutoff.setUTCHours(23, 59, 59, 999);

  const rawBills = await BillModel.find({
    userId: new Types.ObjectId(userId),
    status: "upcoming",
    deletedAt: null,
    dueDate: { $lte: cutoff },
  })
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
  const todayStart = startOfUtcToday();

  const rawBills = await BillModel.find({
    userId: new Types.ObjectId(userId),
    status: "upcoming",
    deletedAt: null,
    dueDate: { $lt: todayStart },
  })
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
  if (input.accountId) {
    await ensureAccountOwned(userId, input.accountId);
  }

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.amount !== undefined) {
    const amountPaise = toPaise(input.amount);
    updates.amountPaise = amountPaise;
    updates.amount = fromPaise(amountPaise);
  }
  if (input.dueDate !== undefined) updates.dueDate = new Date(input.dueDate);
  if (input.recurrence !== undefined) updates.recurrence = input.recurrence;
  if (input.isSubscription !== undefined) {
    updates.isSubscription = input.isSubscription;
  }
  if (input.reminderDays !== undefined) updates.reminderDays = input.reminderDays;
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

  const summary = await computeAccountsSummary(userId, false);
  const computedAcc = summary.accounts.find((a) => a._id === effectiveAccountId);
  const availablePaise =
    computedAcc?.availableBalancePaise ?? computedAcc?.currentBalancePaise ?? 0;
  if (amountPaise > availablePaise) {
    throw new ApiError(
      400,
      "Insufficient available balance in selected account",
      "INSUFFICIENT_BALANCE",
    );
  }

  const categoryId = await resolveBillsCategoryId(userId);
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();

  const runAtomicSteps = async (session?: ClientSession) => {
    const opt = session ? { session } : {};
    let createdTxId: Types.ObjectId | null = null;
    let markedPaid = false;

    try {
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
        ...(effectiveKey ? { idempotencyKey: effectiveKey } : {}),
      };

      const created = session
        ? await TransactionModel.create([txPayload], opt)
        : await TransactionModel.create(txPayload);
      const tx = Array.isArray(created) ? created[0] : created;
      createdTxId = tx._id as Types.ObjectId;

      const paidBill = await BillModel.findOneAndUpdate(
        {
          _id: bill._id,
          userId: userObjId,
          status: "upcoming",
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
      if (bill.recurrence !== "once") {
        const nextDue = addRecurrence(bill.dueDate, bill.recurrence);
        const existingNext = await BillModel.findOne({
          userId: bill.userId,
          parentBillId: bill._id,
          dueDate: nextDue,
          deletedAt: null,
        })
          .lean()
          .exec();

        if (existingNext) {
          nextBill = toBillView(
            existingNext as unknown as Record<string, unknown>,
          );
        } else {
          const nextPayload = {
            userId: bill.userId,
            accountId: new Types.ObjectId(effectiveAccountId),
            parentBillId: bill._id,
            name: bill.name,
            amount: fromPaise(amountPaise),
            amountPaise,
            currency: billCurrency,
            dueDate: nextDue,
            status: "upcoming" as const,
            isSubscription: bill.isSubscription,
            recurrence: bill.recurrence,
            reminderDays: bill.reminderDays,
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

      return {
        paidBillView: toBillView(paidBill as unknown as Record<string, unknown>),
        tx,
        nextBill,
      };
    } catch (err) {
      if (!session) {
        if (markedPaid) {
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

  await syncCachedAccountBalances(userId, [effectiveAccountId]).catch(
    () => undefined,
  );
  await writeBillAudit(userId, "BILL_PAID", billId);

  return {
    bill: result.paidBillView,
    transaction: result.tx,
    nextRecurringBill: result.nextBill,
    replay: false,
  };
}

export async function deleteBill(userId: string, billId: string) {
  const deleted = await BillModel.findOneAndUpdate(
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

  if (!deleted) {
    throw ApiError.notFound("Bill not found", "BILL_NOT_FOUND");
  }

  await writeBillAudit(userId, "BILL_DELETED", billId);
  return { deletedId: billId };
}
