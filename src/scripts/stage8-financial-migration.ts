import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { env } from "../config/env";
import {
  ApprovedMigrationManifest,
  executeApprovedMigration,
  runDryRunAudit,
} from "../services/migrationReconciliation.service";

/**
 * Stage 8 — Financial Data Migration, Ledger Reconciliation & Dry-Run CLI
 *
 * Usage:
 *   Dry-run (default, read-only):
 *     npx ts-node src/scripts/stage8-financial-migration.ts
 *
 *   Approved execution (requires manifest + backupId + approvedBy):
 *     npx ts-node src/scripts/stage8-financial-migration.ts --execute --manifest=./reports/stage8-migration/migration-plan.json --backup-id=bkp_20261216 --approved-by=tejash
 */
function parseArg(prefix: string): string | undefined {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

async function run() {
  const execute = process.argv.includes("--execute");
  const manifestPath = parseArg("--manifest=");
  const backupId = parseArg("--backup-id=");
  const approvedBy = parseArg("--approved-by=");
  const userId = parseArg("--user-id=");

  const outDir = path.resolve(process.cwd(), "reports/stage8-migration");
  fs.mkdirSync(outDir, { recursive: true });

  await mongoose.connect(env.mongo.uri, { dbName: env.mongo.dbName });

  try {
    if (!execute) {
      console.log("[Stage 8] Running READ-ONLY DRY-RUN audit...");
      const report = await runDryRunAudit(userId);

      const writeJson = (name: string, data: unknown) =>
        fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 2));

      writeJson("financial-database-inventory.json", report.inventory);
      writeJson("legacy-data-audit.json", {
        generatedAt: report.generatedAt,
        summary: report.summary,
        operations: report.operations,
      });
      writeJson("account-balance-reconciliation.json", report.reconciliation);
      writeJson("duplicate-detection-report.json", report.duplicates);
      writeJson("financial-invariant-report.json", report.invariants);
      writeJson("migration-plan.json", {
        manifestId: `manifest-${Date.now()}`,
        generatedAt: report.generatedAt,
        operations: report.operations,
      });
      writeJson("migration-dry-run-report.json", report);

      console.log(
        `[Stage 8] Dry-run complete. Safe=${report.summary.safeCount}, Review=${report.summary.reviewRequiredCount}, Manual=${report.summary.manualCorrectionCount}. Reports written to ${outDir}`,
      );
      return;
    }

    if (!manifestPath || !backupId || !approvedBy) {
      throw new Error(
        "Execution mode requires --manifest=<path>, --backup-id=<id>, and --approved-by=<name>",
      );
    }

    const rawManifest = JSON.parse(
      fs.readFileSync(path.resolve(manifestPath), "utf8"),
    ) as Partial<ApprovedMigrationManifest>;

    const manifest: ApprovedMigrationManifest = {
      manifestId: rawManifest.manifestId ?? `manifest-${Date.now()}`,
      backupId,
      approvedBy,
      approvedAt: new Date().toISOString(),
      operations: rawManifest.operations ?? [],
    };

    const result = await executeApprovedMigration(manifest, { execute: true });
    fs.writeFileSync(
      path.join(outDir, "post-migration-reconciliation.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(
      `[Stage 8] Migration executed: applied=${result.applied}, skipped=${result.skippedAlreadyApplied}, conflicts=${result.conflicts}, failed=${result.failed}`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("[Stage 8] Failed:", err);
  process.exit(1);
});
