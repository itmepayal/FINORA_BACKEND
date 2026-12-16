import mongoose from "mongoose";
import { env } from "../config/env";
import {
  FinancialAccountModel,
  TransactionCategoryModel,
  TransactionModel,
} from "../models";
import { toPaise } from "../services/accountBalance.service";

/**
 * One-time migration script:
 * Converts legacy float account/transaction balances into integer paise
 * (`openingBalancePaise`, `amountPaise`) and creates `opening_balance`
 * transactions for accounts that lack one.
 *
 * Usage:
 *   npx ts-node src/scripts/migrate-paise-and-opening-tx.ts          (dry-run)
 *   npx ts-node src/scripts/migrate-paise-and-opening-tx.ts --apply  (writes)
 */
async function run() {
  const apply = process.argv.includes("--apply");
  console.log(`[Migration] Mode: ${apply ? "APPLY" : "DRY-RUN (no writes)"}`);

  await mongoose.connect(env.mongo.uri, { dbName: env.mongo.dbName });

  const openingCat =
    (await TransactionCategoryModel.findOne({ userId: null, name: "Opening Balance" }).exec()) ||
    (apply
      ? await TransactionCategoryModel.create({
          userId: null,
          name: "Opening Balance",
          icon: "landmark",
          kind: "all",
        })
      : null);

  const txCursor = TransactionModel.find({
    $or: [{ amountPaise: { $exists: false } }, { amountPaise: 0 }],
  }).cursor();

  let txUpdated = 0;
  for await (const tx of txCursor) {
    const amountPaise = toPaise(tx.amount);
    if (amountPaise > 0) {
      txUpdated += 1;
      if (apply) {
        await TransactionModel.updateOne({ _id: tx._id }, { $set: { amountPaise } }).exec();
      }
    }
  }

  const accounts = await FinancialAccountModel.find({ deletedAt: null }).exec();
  let accountsMigrated = 0;
  for (const acc of accounts) {
    const existingOpeningTx = await TransactionModel.findOne({
      userId: acc.userId,
      accountId: acc._id,
      type: "opening_balance",
      deletedAt: null,
    }).exec();

    const openingPaise =
      Number.isInteger(acc.openingBalancePaise) && acc.openingBalancePaise !== 0
        ? acc.openingBalancePaise
        : toPaise(acc.openingBalance || acc.balance || 0);

    if (!existingOpeningTx && openingPaise > 0) {
      accountsMigrated += 1;
      if (apply && openingCat) {
        await FinancialAccountModel.updateOne(
          { _id: acc._id },
          { $set: { openingBalancePaise: openingPaise } },
        ).exec();
        await TransactionModel.create({
          userId: acc.userId,
          accountId: acc._id,
          categoryId: openingCat._id,
          type: "opening_balance",
          amountPaise: openingPaise,
          amount: openingPaise / 100,
          currency: acc.currency || "INR",
          name: `Opening balance · ${acc.name}`,
          occurredAt: acc.createdAt ?? new Date(),
        });
      }
    }
  }

  console.log(`[Migration] Transactions to backfill amountPaise: ${txUpdated}`);
  console.log(`[Migration] Accounts to create opening_balance tx: ${accountsMigrated}`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error("[Migration] Failed:", err);
  process.exit(1);
});
