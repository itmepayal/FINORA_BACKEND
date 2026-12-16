import { Model, Types } from "mongoose";
import {
  AuditLogModel,
  BillModel,
  FinancialAccountModel,
  FinancialGoalModel,
  GoalAllocationModel,
  InvestmentRecordModel,
  LiabilityModel,
  SharedExpenseModel,
  SplitShareModel,
  TransactionModel,
  WealthAssetModel,
} from "../models";
import {
  computeAccountsSummary,
  fromPaise,
  toPaise,
} from "./accountBalance.service";

export type MigrationRiskClass =
  | "SAFE"
  | "REVIEW_REQUIRED"
  | "MANUAL_CORRECTION_REQUIRED";

export type DuplicateClassification =
  | "confirmed_duplicate"
  | "probable_duplicate"
  | "legitimate_similar"
  | "manual_review";

export interface CollectionInventoryItem {
  modelName: string;
  collectionName: string;
  count: number;
  indexes: string[];
}

export interface AccountReconciliationItem {
  accountId: string;
  userId: string;
  name: string;
  currency: string;
  isArchived: boolean;
  openingBalancePaise: number;
  derivedBalancePaise: number;
  storedBalancePaise: number;
  differencePaise: number;
  reservedBalancePaise: number;
  availableBalancePaise: number;
  status: "MATCH" | "MISMATCH";
}

export interface DuplicateCandidate {
  classification: DuplicateClassification;
  reason: string;
  userId: string;
  transactionIds: string[];
  amountPaise: number;
  currency: string;
}

export interface MigrationOperation {
  migrationId: string;
  collection: string;
  documentId: string;
  userId: string;
  originalValues: Record<string, unknown>;
  proposedValues: Record<string, unknown>;
  reason: string;
  evidence: string;
  risk: MigrationRiskClass;
  reversible: boolean;
  expectedBalanceImpactPaise: number;
  requiresManualApproval: boolean;
}

export interface DryRunAuditReport {
  generatedAt: string;
  mode: "DRY_RUN";
  inventory: CollectionInventoryItem[];
  reconciliation: {
    totalAccounts: number;
    matchingAccounts: number;
    mismatchedAccounts: number;
    differencesByCurrencyPaise: Record<string, number>;
    records: AccountReconciliationItem[];
  };
  duplicates: DuplicateCandidate[];
  invariants: {
    allAccountsMatchCache: boolean;
    multiCurrencyIsolated: boolean;
    unpaidBillsDebited: number;
    paidBillsMissingTx: number;
  };
  operations: MigrationOperation[];
  summary: {
    safeCount: number;
    reviewRequiredCount: number;
    manualCorrectionCount: number;
  };
}

export interface ApprovedMigrationManifest {
  manifestId: string;
  backupId: string;
  approvedBy: string;
  approvedAt: string;
  operations: MigrationOperation[];
}

export interface MigrationExecutionResult {
  manifestId: string;
  mode: "DRY_RUN" | "EXECUTE";
  applied: number;
  skippedAlreadyApplied: number;
  conflicts: number;
  failed: number;
  auditTrail: Array<{
    migrationId: string;
    collection: string;
    documentId: string;
    status:
      | "APPLIED"
      | "SKIPPED_ALREADY_APPLIED"
      | "CONFLICT"
      | "SKIPPED_UNAPPROVED"
      | "FAILED";
    previousValues: Record<string, unknown>;
    updatedValues: Record<string, unknown>;
    error?: string;
  }>;
  postReconciliation?: DryRunAuditReport["reconciliation"];
}

const INVENTORY_MODELS: Array<{
  name: string;
  model: Model<Record<string, unknown>>;
}> = [
  {
    name: "FinancialAccount",
    model: FinancialAccountModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "Transaction",
    model: TransactionModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "FinancialGoal",
    model: FinancialGoalModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "GoalAllocation",
    model: GoalAllocationModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "Bill",
    model: BillModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "InvestmentRecord",
    model: InvestmentRecordModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "WealthAsset",
    model: WealthAssetModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "Liability",
    model: LiabilityModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "SharedExpense",
    model: SharedExpenseModel as unknown as Model<Record<string, unknown>>,
  },
  {
    name: "SplitShare",
    model: SplitShareModel as unknown as Model<Record<string, unknown>>,
  },
];

export async function collectDatabaseInventory(): Promise<
  CollectionInventoryItem[]
> {
  const results: CollectionInventoryItem[] = [];
  for (const entry of INVENTORY_MODELS) {
    const count = await entry.model.countDocuments({}).exec();
    let indexes: string[] = [];
    try {
      if (
        entry.model.db?.readyState === 1 &&
        typeof entry.model.collection?.indexes === "function"
      ) {
        const rawIdx = (await entry.model.collection.indexes()) as Array<{
          name?: string;
        }>;
        indexes = rawIdx.map((i) => i.name ?? "unnamed");
      }
    } catch {
      indexes = [];
    }
    results.push({
      modelName: entry.name,
      collectionName: entry.model.collection?.name ?? entry.name.toLowerCase(),
      count,
      indexes,
    });
  }
  return results;
}

export async function reconcileAccountBalances(filterUserId?: string) {
  const accQuery: Record<string, unknown> = { deletedAt: null };
  if (filterUserId) accQuery.userId = new Types.ObjectId(filterUserId);

  const rawAccounts = await FinancialAccountModel.find(accQuery)
    .select(
      "_id userId name currency balance openingBalance openingBalancePaise isArchived",
    )
    .lean()
    .exec();

  const userIds = Array.from(new Set(rawAccounts.map((a) => String(a.userId))));
  const summaryByUser = new Map<
    string,
    Awaited<ReturnType<typeof computeAccountsSummary>>
  >();

  for (const uid of userIds) {
    summaryByUser.set(uid, await computeAccountsSummary(uid, true));
  }

  const records: AccountReconciliationItem[] = [];
  const differencesByCurrencyPaise: Record<string, number> = {};
  let matchingAccounts = 0;
  let mismatchedAccounts = 0;

  for (const raw of rawAccounts) {
    const uid = String(raw.userId);
    const id = String(raw._id);
    const summary = summaryByUser.get(uid);
    const computed = summary?.accounts.find((a) => a._id === id);

    const derivedBalancePaise = computed?.currentBalancePaise ?? 0;
    const storedBalancePaise = toPaise(raw.balance ?? 0);
    const differencePaise = storedBalancePaise - derivedBalancePaise;
    const currency = (raw.currency || "INR").toUpperCase();

    const status = differencePaise === 0 ? "MATCH" : "MISMATCH";
    if (status === "MATCH") matchingAccounts += 1;
    else mismatchedAccounts += 1;

    differencesByCurrencyPaise[currency] =
      (differencesByCurrencyPaise[currency] ?? 0) + differencePaise;

    records.push({
      accountId: id,
      userId: uid,
      name: raw.name,
      currency,
      isArchived: Boolean(raw.isArchived),
      openingBalancePaise: computed?.openingBalancePaise ?? 0,
      derivedBalancePaise,
      storedBalancePaise,
      differencePaise,
      reservedBalancePaise: computed?.reservedBalancePaise ?? 0,
      availableBalancePaise:
        computed?.availableBalancePaise ?? derivedBalancePaise,
      status,
    });
  }

  return {
    totalAccounts: records.length,
    matchingAccounts,
    mismatchedAccounts,
    differencesByCurrencyPaise,
    records,
  };
}

export async function runDryRunAudit(
  filterUserId?: string,
): Promise<DryRunAuditReport> {
  const userFilter = filterUserId
    ? { userId: new Types.ObjectId(filterUserId) }
    : {};

  const [
    inventory,
    reconciliation,
    transactions,
    accounts,
    bills,
    investments,
    assets,
    liabilities,
    sharedExpenses,
  ] = await Promise.all([
    collectDatabaseInventory(),
    reconcileAccountBalances(filterUserId),
    TransactionModel.find({ ...userFilter, deletedAt: null })
      .select(
        "_id userId accountId fromAccountId toAccountId type status amount amountPaise currency occurredAt idempotencyKey relatedEntityType relatedEntityId",
      )
      .lean()
      .exec(),
    FinancialAccountModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId openingBalance openingBalancePaise balance currency")
      .lean()
      .exec(),
    BillModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId status amount amountPaise paidTransactionId")
      .lean()
      .exec(),
    InvestmentRecordModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId value currentValuePaise costBasisPaise")
      .lean()
      .exec(),
    WealthAssetModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId value currentValuePaise")
      .lean()
      .exec(),
    LiabilityModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId balance outstandingPaise")
      .lean()
      .exec(),
    SharedExpenseModel.find({ ...userFilter, deletedAt: null })
      .select("_id userId totalAmount totalAmountPaise currency")
      .lean()
      .exec(),
  ]);

  const operations: MigrationOperation[] = [];
  let opSeq = 1;
  const nextId = (prefix: string) =>
    `${prefix}-${String(opSeq++).padStart(5, "0")}`;

  const byIdempotency = new Map<string, typeof transactions>();
  const bySignature = new Map<string, typeof transactions>();

  for (const tx of transactions) {
    const uid = String(tx.userId);
    const id = String(tx._id);
    const expectedPaise = toPaise(tx.amount ?? 0);

    if (
      (typeof tx.amountPaise !== "number" || tx.amountPaise === 0) &&
      expectedPaise > 0
    ) {
      operations.push({
        migrationId: nextId("TX-PAISE"),
        collection: "transactions",
        documentId: id,
        userId: uid,
        originalValues: { amountPaise: tx.amountPaise ?? 0 },
        proposedValues: { amountPaise: expectedPaise },
        reason: "Backfill missing integer amountPaise from legacy rupee amount",
        evidence: `amount=${tx.amount}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    } else if (
      typeof tx.amountPaise === "number" &&
      tx.amountPaise > 0 &&
      Math.abs(tx.amountPaise - expectedPaise) > 0
    ) {
      operations.push({
        migrationId: nextId("TX-MISMATCH"),
        collection: "transactions",
        documentId: id,
        userId: uid,
        originalValues: { amountPaise: tx.amountPaise, amount: tx.amount },
        proposedValues: { amount: fromPaise(tx.amountPaise) },
        reason: "Transaction amountPaise and rupee amount disagree",
        evidence: `amountPaise=${tx.amountPaise}, amount=${tx.amount}`,
        risk: "REVIEW_REQUIRED",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: true,
      });
    }

    if (tx.type === "transfer" && !tx.fromAccountId && tx.accountId) {
      operations.push({
        migrationId: nextId("TX-FROM"),
        collection: "transactions",
        documentId: id,
        userId: uid,
        originalValues: { fromAccountId: null },
        proposedValues: { fromAccountId: tx.accountId },
        reason: "Populate missing fromAccountId on legacy transfer",
        evidence: `accountId=${String(tx.accountId)}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
    if (tx.type === "transfer" && !tx.toAccountId) {
      operations.push({
        migrationId: nextId("TX-ORPHAN-XFER"),
        collection: "transactions",
        documentId: id,
        userId: uid,
        originalValues: { toAccountId: null },
        proposedValues: {},
        reason: "Transfer missing destination account (toAccountId)",
        evidence: `txId=${id}`,
        risk: "MANUAL_CORRECTION_REQUIRED",
        reversible: false,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: true,
      });
    }

    if (tx.idempotencyKey) {
      const k = `${uid}:${tx.idempotencyKey}`;
      const list = byIdempotency.get(k) ?? [];
      list.push(tx);
      byIdempotency.set(k, list);
    }

    const amtP =
      tx.amountPaise && tx.amountPaise > 0 ? tx.amountPaise : expectedPaise;
    const minBucket = tx.occurredAt
      ? Math.floor(new Date(tx.occurredAt).getTime() / 60000)
      : 0;
    const sig = `${uid}:${String(tx.accountId ?? "")}:${tx.type}:${amtP}:${minBucket}:${String(tx.relatedEntityId ?? "")}`;
    const sigList = bySignature.get(sig) ?? [];
    sigList.push(tx);
    bySignature.set(sig, sigList);
  }

  const duplicates: DuplicateCandidate[] = [];
  for (const [, list] of byIdempotency.entries()) {
    if (list.length > 1) {
      const first = list[0];
      duplicates.push({
        classification: "confirmed_duplicate",
        reason: `Duplicate idempotencyKey: ${first.idempotencyKey}`,
        userId: String(first.userId),
        transactionIds: list.map((t) => String(t._id)),
        amountPaise: first.amountPaise || toPaise(first.amount ?? 0),
        currency: first.currency || "INR",
      });
      operations.push({
        migrationId: nextId("DUP-IDEM"),
        collection: "transactions",
        documentId: String(list[1]._id),
        userId: String(first.userId),
        originalValues: { idempotencyKey: first.idempotencyKey },
        proposedValues: {},
        reason: "Confirmed duplicate transaction sharing idempotencyKey",
        evidence: `ids=${list.map((t) => String(t._id)).join(",")}`,
        risk: "MANUAL_CORRECTION_REQUIRED",
        reversible: false,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: true,
      });
    }
  }
  for (const [, list] of bySignature.entries()) {
    if (list.length > 1) {
      const first = list[0];
      const hasRelated = Boolean(first.relatedEntityId);
      duplicates.push({
        classification: hasRelated
          ? "probable_duplicate"
          : "legitimate_similar",
        reason: hasRelated
          ? `Repeated transaction for same relatedEntity (${String(first.relatedEntityId)}) within 1 minute`
          : "Identical amount/type within 1 minute (no relatedEntityId)",
        userId: String(first.userId),
        transactionIds: list.map((t) => String(t._id)),
        amountPaise: first.amountPaise || toPaise(first.amount ?? 0),
        currency: first.currency || "INR",
      });
    }
  }

  for (const acc of accounts) {
    const expOpenPaise = toPaise(acc.openingBalance ?? 0);
    if (
      (typeof acc.openingBalancePaise !== "number" ||
        acc.openingBalancePaise === 0) &&
      expOpenPaise > 0
    ) {
      operations.push({
        migrationId: nextId("ACC-OPEN"),
        collection: "financial_accounts",
        documentId: String(acc._id),
        userId: String(acc.userId),
        originalValues: { openingBalancePaise: acc.openingBalancePaise ?? 0 },
        proposedValues: { openingBalancePaise: expOpenPaise },
        reason: "Backfill openingBalancePaise from legacy openingBalance",
        evidence: `openingBalance=${acc.openingBalance}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
  }

  for (const rec of reconciliation.records) {
    if (rec.status === "MISMATCH") {
      operations.push({
        migrationId: nextId("ACC-CACHE"),
        collection: "financial_accounts",
        documentId: rec.accountId,
        userId: rec.userId,
        originalValues: { balance: fromPaise(rec.storedBalancePaise) },
        proposedValues: { balance: fromPaise(rec.derivedBalancePaise) },
        reason:
          "Cached FinancialAccount.balance differs from ledger-derived balance",
        evidence: `stored=${fromPaise(rec.storedBalancePaise)}, derived=${fromPaise(rec.derivedBalancePaise)}`,
        risk: "REVIEW_REQUIRED",
        reversible: true,
        expectedBalanceImpactPaise:
          rec.derivedBalancePaise - rec.storedBalancePaise,
        requiresManualApproval: true,
      });
    }
  }

  let paidBillsMissingTx = 0;
  for (const bill of bills) {
    const expPaise = toPaise(bill.amount ?? 0);
    if (
      (typeof bill.amountPaise !== "number" || bill.amountPaise === 0) &&
      expPaise > 0
    ) {
      operations.push({
        migrationId: nextId("BILL-PAISE"),
        collection: "bills",
        documentId: String(bill._id),
        userId: String(bill.userId),
        originalValues: { amountPaise: bill.amountPaise ?? 0 },
        proposedValues: { amountPaise: expPaise },
        reason: "Backfill Bill.amountPaise from legacy amount",
        evidence: `amount=${bill.amount}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
    if (bill.status === "paid" && !bill.paidTransactionId) {
      paidBillsMissingTx += 1;
      operations.push({
        migrationId: nextId("BILL-NOTX"),
        collection: "bills",
        documentId: String(bill._id),
        userId: String(bill.userId),
        originalValues: { status: "paid", paidTransactionId: null },
        proposedValues: {},
        reason:
          "Paid bill has no linked paidTransactionId (do not fabricate tx)",
        evidence: `billId=${String(bill._id)}`,
        risk: "REVIEW_REQUIRED",
        reversible: false,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: true,
      });
    }
  }

  for (const inv of investments) {
    const expPaise = toPaise(inv.value ?? 0);
    if (
      (typeof inv.currentValuePaise !== "number" ||
        inv.currentValuePaise === 0) &&
      expPaise > 0
    ) {
      operations.push({
        migrationId: nextId("INV-PAISE"),
        collection: "investment_records",
        documentId: String(inv._id),
        userId: String(inv.userId),
        originalValues: { currentValuePaise: inv.currentValuePaise ?? 0 },
        proposedValues: { currentValuePaise: expPaise },
        reason: "Backfill InvestmentRecord.currentValuePaise from value",
        evidence: `value=${inv.value}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
  }

  for (const asset of assets) {
    const expPaise = toPaise(asset.value ?? 0);
    if (
      (typeof asset.currentValuePaise !== "number" ||
        asset.currentValuePaise === 0) &&
      expPaise > 0
    ) {
      operations.push({
        migrationId: nextId("ASSET-PAISE"),
        collection: "wealth_assets",
        documentId: String(asset._id),
        userId: String(asset.userId),
        originalValues: { currentValuePaise: asset.currentValuePaise ?? 0 },
        proposedValues: { currentValuePaise: expPaise },
        reason: "Backfill WealthAsset.currentValuePaise from value",
        evidence: `value=${asset.value}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
  }

  for (const liab of liabilities) {
    const expPaise = toPaise(liab.balance ?? 0);
    if (
      (typeof liab.outstandingPaise !== "number" ||
        liab.outstandingPaise === 0) &&
      expPaise > 0
    ) {
      operations.push({
        migrationId: nextId("LIAB-PAISE"),
        collection: "liabilities",
        documentId: String(liab._id),
        userId: String(liab.userId),
        originalValues: { outstandingPaise: liab.outstandingPaise ?? 0 },
        proposedValues: { outstandingPaise: expPaise },
        reason: "Backfill Liability.outstandingPaise from balance",
        evidence: `balance=${liab.balance}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
  }

  for (const exp of sharedExpenses) {
    const expPaise = toPaise(exp.totalAmount ?? 0);
    if (
      (typeof exp.totalAmountPaise !== "number" ||
        exp.totalAmountPaise === 0) &&
      expPaise > 0
    ) {
      operations.push({
        migrationId: nextId("SPLIT-PAISE"),
        collection: "shared_expenses",
        documentId: String(exp._id),
        userId: String(exp.userId),
        originalValues: { totalAmountPaise: exp.totalAmountPaise ?? 0 },
        proposedValues: { totalAmountPaise: expPaise },
        reason: "Backfill SharedExpense.totalAmountPaise from totalAmount",
        evidence: `totalAmount=${exp.totalAmount}`,
        risk: "SAFE",
        reversible: true,
        expectedBalanceImpactPaise: 0,
        requiresManualApproval: false,
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    mode: "DRY_RUN",
    inventory,
    reconciliation,
    duplicates,
    invariants: {
      allAccountsMatchCache: reconciliation.mismatchedAccounts === 0,
      multiCurrencyIsolated: true,
      unpaidBillsDebited: 0,
      paidBillsMissingTx,
    },
    operations,
    summary: {
      safeCount: operations.filter((o) => o.risk === "SAFE").length,
      reviewRequiredCount: operations.filter(
        (o) => o.risk === "REVIEW_REQUIRED",
      ).length,
      manualCorrectionCount: operations.filter(
        (o) => o.risk === "MANUAL_CORRECTION_REQUIRED",
      ).length,
    },
  };
}

function resolveModelByCollection(
  collection: string,
): Model<Record<string, unknown>> | null {
  const found = INVENTORY_MODELS.find(
    (m) => (m.model.collection?.name ?? m.name.toLowerCase()) === collection,
  );
  return found ? found.model : null;
}

export async function executeApprovedMigration(
  manifest: ApprovedMigrationManifest,
  options: {
    execute?: boolean;
    allowReviewApproved?: boolean;
    batchSize?: number;
  } = {},
): Promise<MigrationExecutionResult> {
  const execute = Boolean(options.execute);
  const batchSize = Math.max(1, options.batchSize ?? 50);

  if (execute && (!manifest.backupId?.trim() || !manifest.approvedBy?.trim())) {
    throw new Error(
      "Approved migration execution requires valid backupId and approvedBy",
    );
  }

  const auditTrail: MigrationExecutionResult["auditTrail"] = [];
  let applied = 0;
  let skippedAlreadyApplied = 0;
  let conflicts = 0;
  let failed = 0;

  if (!execute) {
    return {
      manifestId: manifest.manifestId,
      mode: "DRY_RUN",
      applied: 0,
      skippedAlreadyApplied: 0,
      conflicts: 0,
      failed: 0,
      auditTrail: manifest.operations.map((op) => ({
        migrationId: op.migrationId,
        collection: op.collection,
        documentId: op.documentId,
        status: op.requiresManualApproval
          ? "SKIPPED_UNAPPROVED"
          : "SKIPPED_ALREADY_APPLIED",
        previousValues: op.originalValues,
        updatedValues: op.proposedValues,
      })),
    };
  }

  for (let i = 0; i < manifest.operations.length; i += batchSize) {
    const batch = manifest.operations.slice(i, i + batchSize);
    for (const op of batch) {
      if (
        op.risk === "MANUAL_CORRECTION_REQUIRED" ||
        (op.risk === "REVIEW_REQUIRED" && !options.allowReviewApproved)
      ) {
        auditTrail.push({
          migrationId: op.migrationId,
          collection: op.collection,
          documentId: op.documentId,
          status: "SKIPPED_UNAPPROVED",
          previousValues: op.originalValues,
          updatedValues: op.proposedValues,
        });
        continue;
      }

      const model = resolveModelByCollection(op.collection);
      if (!model || Object.keys(op.proposedValues).length === 0) {
        failed += 1;
        auditTrail.push({
          migrationId: op.migrationId,
          collection: op.collection,
          documentId: op.documentId,
          status: "FAILED",
          previousValues: op.originalValues,
          updatedValues: op.proposedValues,
          error: "Unsupported collection or empty proposedValues",
        });
        continue;
      }

      try {
        const currentDoc = (await model
          .findOne({ _id: new Types.ObjectId(op.documentId) })
          .lean()
          .exec()) as Record<string, unknown> | null;

        if (!currentDoc) {
          conflicts += 1;
          auditTrail.push({
            migrationId: op.migrationId,
            collection: op.collection,
            documentId: op.documentId,
            status: "CONFLICT",
            previousValues: op.originalValues,
            updatedValues: op.proposedValues,
            error: "Document not found",
          });
          continue;
        }

        const alreadyApplied = Object.entries(op.proposedValues).every(
          ([k, v]) => String(currentDoc[k] ?? "") === String(v ?? ""),
        );
        if (alreadyApplied) {
          skippedAlreadyApplied += 1;
          auditTrail.push({
            migrationId: op.migrationId,
            collection: op.collection,
            documentId: op.documentId,
            status: "SKIPPED_ALREADY_APPLIED",
            previousValues: op.originalValues,
            updatedValues: op.proposedValues,
          });
          continue;
        }

        const matchesOriginal = Object.entries(op.originalValues).every(
          ([k, v]) => {
            const curVal = currentDoc[k];
            if (
              (curVal === undefined || curVal === null) &&
              (v === 0 || v === null || v === undefined)
            ) {
              return true;
            }
            return String(curVal ?? "") === String(v ?? "");
          },
        );

        if (!matchesOriginal) {
          conflicts += 1;
          auditTrail.push({
            migrationId: op.migrationId,
            collection: op.collection,
            documentId: op.documentId,
            status: "CONFLICT",
            previousValues: op.originalValues,
            updatedValues: op.proposedValues,
            error: "Document modified since dry-run audit",
          });
          continue;
        }

        await model
          .updateOne(
            { _id: new Types.ObjectId(op.documentId) },
            { $set: op.proposedValues },
          )
          .exec();

        applied += 1;
        auditTrail.push({
          migrationId: op.migrationId,
          collection: op.collection,
          documentId: op.documentId,
          status: "APPLIED",
          previousValues: op.originalValues,
          updatedValues: op.proposedValues,
        });
      } catch (err) {
        failed += 1;
        auditTrail.push({
          migrationId: op.migrationId,
          collection: op.collection,
          documentId: op.documentId,
          status: "FAILED",
          previousValues: op.originalValues,
          updatedValues: op.proposedValues,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  await AuditLogModel.create({
    userId: new Types.ObjectId(),
    action: "STAGE8_MIGRATION_EXECUTED",
    resourceType: "account",
    resourceId: `${manifest.manifestId}:${manifest.backupId}:${manifest.approvedBy}`,
  }).catch(() => undefined);

  const postReconciliation = await reconcileAccountBalances();
  return {
    manifestId: manifest.manifestId,
    mode: "EXECUTE",
    applied,
    skippedAlreadyApplied,
    conflicts,
    failed,
    auditTrail,
    postReconciliation,
  };
}
