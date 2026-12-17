/**
 * Manual, Idempotent Cleanup Script for Duplicate Bill Payments
 *
 * Usage:
 *   Dry run (default):
 *     npx ts-node scripts/fix-duplicate-bill-payments.ts --dry-run --userId=<USER_ID>
 *   Apply:
 *     npx ts-node scripts/fix-duplicate-bill-payments.ts --apply --userId=<USER_ID>
 *
 * Never modifies other users' data when --userId is supplied; groups strictly by (userId, series).
 */
import dotenv from "dotenv";
import mongoose, { Types } from "mongoose";
import { BillModel, TransactionModel } from "../src/models";
import { addRecurrence } from "../src/services/bill.service";
import { syncCachedAccountBalances } from "../src/services/accountBalance.service";

dotenv.config();

function getArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const userIdArg = getArg("--userId");
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI environment variable is required");
  }
  if (userIdArg && !Types.ObjectId.isValid(userIdArg)) {
    throw new Error("Invalid --userId ObjectId");
  }

  await mongoose.connect(mongoUri);
  try {
    const baseFilter: Record<string, unknown> = { deletedAt: null };
    if (userIdArg) {
      baseFilter.userId = new Types.ObjectId(userIdArg);
    }

    const allBills = await BillModel.find(baseFilter)
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec();

    // Group by (userId, seriesKey = seriesId || parentBillId || _id)
    const seriesMap = new Map<string, typeof allBills>();
    const idToSeries = new Map<string, string>();
    for (const b of allBills) {
      const uid = String(b.userId);
      const id = String(b._id);
      const parentKey = b.seriesId
        ? String(b.seriesId)
        : b.parentBillId
          ? (idToSeries.get(String(b.parentBillId)) ?? String(b.parentBillId))
          : id;
      const mapKey = `${uid}:${parentKey}`;
      idToSeries.set(id, parentKey);
      const arr = seriesMap.get(mapKey) ?? [];
      arr.push(b);
      seriesMap.set(mapKey, arr);
    }

    let duplicatePaidCount = 0;
    let totalRefundPaise = 0;
    const touchedUsers = new Map<string, Set<string>>();

    for (const [seriesKey, bills] of seriesMap.entries()) {
      const [uid] = seriesKey.split(":");
      const paidBills = bills.filter((b) => b.status === "paid");
      if (paidBills.length <= 1) continue;

      // Group paid bills by cycleDueDate (or paidAt day if same-day early double-pay)
      const byCycle = new Map<string, typeof paidBills>();
      for (const pb of paidBills) {
        const cycleKey = (pb.cycleDueDate ?? pb.dueDate)
          .toISOString()
          .slice(0, 10);
        const list = byCycle.get(cycleKey) ?? [];
        list.push(pb);
        byCycle.set(cycleKey, list);
      }

      // Also detect same-day duplicate payments in the same series (e.g. Dec paid + Jan paid early on Dec 17)
      const byPaidDay = new Map<string, typeof paidBills>();
      for (const pb of paidBills) {
        if (!pb.paidAt) continue;
        const paidDay = new Date(pb.paidAt).toISOString().slice(0, 10);
        const list = byPaidDay.get(paidDay) ?? [];
        list.push(pb);
        byPaidDay.set(paidDay, list);
      }

      const toRemove = new Map<string, (typeof paidBills)[number]>();
      for (const group of [...byCycle.values(), ...byPaidDay.values()]) {
        if (group.length <= 1) continue;
        group.sort(
          (a, b) =>
            new Date(a.paidAt ?? a.createdAt).getTime() -
            new Date(b.paidAt ?? b.createdAt).getTime(),
        );
        // Keep earliest paid bill, mark extras as duplicates
        for (const extra of group.slice(1)) {
          toRemove.set(String(extra._id), extra);
        }
      }

      if (toRemove.size === 0) continue;

      const keptPaid = paidBills.filter((b) => !toRemove.has(String(b._id)));
      const latestKept = keptPaid[keptPaid.length - 1];
      const expectedNextDue = addRecurrence(
        new Date(latestKept.dueDate),
        latestKept.recurrence,
        latestKept.anchorDay ?? new Date(latestKept.dueDate).getUTCDate(),
        {
          intervalDays: latestKept.intervalDays,
          intervalMonths: latestKept.intervalMonths,
        },
      );

      console.log(
        `\n[Series ${seriesKey}] ${latestKept.name}: keeping ${keptPaid.length} paid, found ${toRemove.size} duplicate(s). Expected next due: ${expectedNextDue.toISOString().slice(0, 10)}`,
      );

      for (const dup of toRemove.values()) {
        duplicatePaidCount += 1;
        const amtPaise = dup.amountPaise || Math.round(dup.amount * 100);
        totalRefundPaise += amtPaise;
        console.log(
          `  - Duplicate bill ${String(dup._id)} | amount=₹${(amtPaise / 100).toFixed(2)} | txId=${String(dup.paidTransactionId ?? "none")}`,
        );

        if (apply) {
          const now = new Date();
          if (dup.paidTransactionId) {
            await TransactionModel.updateOne(
              {
                _id: dup.paidTransactionId,
                userId: dup.userId,
                deletedAt: null,
              },
              { $set: { status: "voided", deletedAt: now } },
            ).exec();
          }
          await BillModel.updateOne(
            { _id: dup._id, userId: dup.userId },
            { $set: { deletedAt: now } },
          ).exec();
          if (dup.accountId) {
            const set = touchedUsers.get(uid) ?? new Set<string>();
            set.add(String(dup.accountId));
            touchedUsers.set(uid, set);
          }
        }
      }

      const upcomingBills = bills.filter((b) => b.status === "upcoming");
      console.log(
        `  - Upcoming bills before: ${upcomingBills.length} (${upcomingBills.map((u) => new Date(u.dueDate).toISOString().slice(0, 10)).join(", ") || "none"})`,
      );

      if (apply && latestKept.recurrence !== "once") {
        const now = new Date();
        const primaryUpcoming = upcomingBills[0];
        if (primaryUpcoming) {
          await BillModel.updateOne(
            { _id: primaryUpcoming._id, userId: latestKept.userId },
            {
              $set: {
                dueDate: expectedNextDue,
                cycleDueDate: new Date(
                  Date.UTC(
                    expectedNextDue.getUTCFullYear(),
                    expectedNextDue.getUTCMonth(),
                    expectedNextDue.getUTCDate(),
                  ),
                ),
              },
            },
          ).exec();
          for (const extraUp of upcomingBills.slice(1)) {
            await BillModel.updateOne(
              { _id: extraUp._id, userId: latestKept.userId },
              { $set: { deletedAt: now } },
            ).exec();
          }
        }
      }
    }

    if (apply) {
      for (const [uid, accIds] of touchedUsers.entries()) {
        await syncCachedAccountBalances(uid, Array.from(accIds));
      }
    }

    console.log(
      `\n[${apply ? "APPLY" : "DRY-RUN"} SUMMARY] Duplicate paid bills: ${duplicatePaidCount}`,
    );
    console.log(
      `  - Accounts / Available Balance impact: +₹${(totalRefundPaise / 100).toFixed(2)} restored`,
    );
    console.log(
      `  - Dashboard & Insights impact: -₹${(totalRefundPaise / 100).toFixed(2)} removed from monthly Expenses & Spending chart`,
    );
    console.log(
      `  - Safe-to-Spend & Upcoming Bills impact: recalculated from corrected single upcoming cycle due dates`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
