/**
 * Idempotent & Reversible Migration Script for Bills & Subscriptions Lifecycle
 *
 * Purpose:
 * - Backfills `anchorDay` from `dueDate` (UTC day) on existing Bill documents where missing.
 * - Backfills `subscriptionStatus: "active"` on existing documents where `isSubscription: true` and `subscriptionStatus` is unset.
 *
 * Usage (run manually):
 *   Dry run:  npx ts-node scripts/migrate-bills-lifecycle.ts --dry-run
 *   Apply:    npx ts-node scripts/migrate-bills-lifecycle.ts --apply
 *   Rollback: npx ts-node scripts/migrate-bills-lifecycle.ts --rollback
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import { BillModel } from "../src/models";

dotenv.config();

async function main() {
  const mode = process.argv.includes("--apply")
    ? "apply"
    : process.argv.includes("--rollback")
      ? "rollback"
      : "dry-run";

  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI environment variable is required");
  }

  await mongoose.connect(mongoUri);
  try {
    if (mode === "rollback") {
      const res = await BillModel.updateMany(
        { deletedAt: null },
        { $unset: { anchorDay: "", subscriptionStatus: "" } },
      ).exec();
      console.log(`[rollback] Cleared anchorDay & subscriptionStatus on ${res.modifiedCount} bills.`);
      return;
    }

    const candidates = await BillModel.find({
      deletedAt: null,
      $or: [
        { anchorDay: null },
        { anchorDay: { $exists: false } },
        { isSubscription: true, subscriptionStatus: null },
        { isSubscription: true, subscriptionStatus: { $exists: false } },
      ],
    })
      .select("_id dueDate isSubscription anchorDay subscriptionStatus")
      .lean()
      .exec();

    console.log(`[${mode}] Found ${candidates.length} bill(s) needing backfill.`);
    if (mode === "dry-run") return;

    let updated = 0;
    for (const bill of candidates) {
      const patch: Record<string, unknown> = {};
      if (bill.anchorDay == null && bill.dueDate) {
        patch.anchorDay = new Date(bill.dueDate).getUTCDate();
      }
      if (bill.isSubscription && !bill.subscriptionStatus) {
        patch.subscriptionStatus = "active";
      }
      if (Object.keys(patch).length > 0) {
        await BillModel.updateOne({ _id: bill._id }, { $set: patch }).exec();
        updated += 1;
      }
    }
    console.log(`[apply] Backfilled ${updated} bill(s).`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
