import { Types } from "mongoose";
import { BillModel } from "../models";
import { startOfIstTodayUtcCalendar } from "../utils/istDate";

const ACTIVE_SUB_FILTER = {
  $or: [
    { subscriptionStatus: null },
    { subscriptionStatus: { $exists: false } },
    { subscriptionStatus: "active" },
  ],
};

export function buildUnpaidBillFilter(
  userId: string | Types.ObjectId,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const userObjId = typeof userId === "string" ? new Types.ObjectId(userId) : userId;
  return {
    userId: userObjId,
    deletedAt: null,
    status: "upcoming",
    ...ACTIVE_SUB_FILTER,
    ...extra,
  };
}

export async function unpaidDueBills(
  userId: string | Types.ObjectId,
  cutoffEnd: Date,
) {
  return BillModel.find(
    buildUnpaidBillFilter(userId, { dueDate: { $lte: cutoffEnd } }),
  )
    .sort({ dueDate: 1 })
    .lean()
    .exec();
}

export async function overdueUnpaidBills(
  userId: string | Types.ObjectId,
  now: Date = new Date(),
) {
  const todayStart = startOfIstTodayUtcCalendar(now);
  return BillModel.find(
    buildUnpaidBillFilter(userId, { dueDate: { $lt: todayStart } }),
  )
    .sort({ dueDate: 1 })
    .lean()
    .exec();
}

export async function activeSubscriptions(userId: string | Types.ObjectId) {
  return BillModel.find(buildUnpaidBillFilter(userId, { isSubscription: true }))
    .sort({ dueDate: 1 })
    .lean()
    .exec();
}
