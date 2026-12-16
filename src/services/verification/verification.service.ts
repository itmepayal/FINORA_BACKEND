import crypto from "crypto";
import { z } from "zod";
import {
  FinancialAccountModel,
  VerificationLogModel,
  WebhookEventModel,
} from "../../models";
import logger from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { CashfreeProvider } from "./cashfree.provider";
import type {
  ReversePennyDropStatusResult,
  VerificationProvider,
} from "./verification.provider";

export const MAX_VERIFICATIONS_PER_DAY = 5;

export const initiateRpdSchema = z.object({
  accountId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid accountId"),
});

export const verificationIdParamSchema = z.object({
  verificationId: z.string().trim().min(4).max(128),
});

let defaultProvider: VerificationProvider = new CashfreeProvider();

export function setVerificationProvider(provider: VerificationProvider) {
  defaultProvider = provider;
}

export function getVerificationProvider(): VerificationProvider {
  return defaultProvider;
}

function hashAccountReference(accountNumber: string, ifsc?: string): string {
  return crypto
    .createHash("sha256")
    .update(`${accountNumber.trim()}:${(ifsc || "").trim().toUpperCase()}`)
    .digest("hex");
}

async function applyRpdOutcome(
  verificationId: string,
  result: ReversePennyDropStatusResult,
) {
  const log = await VerificationLogModel.findOne({ verificationId }).exec();
  if (!log) return null;

  const mappedStatus =
    result.status === "SUCCESS"
      ? "verified"
      : result.status === "FAILURE"
        ? "failed"
        : result.status === "EXPIRED"
          ? "expired"
          : "pending";

  await VerificationLogModel.updateOne(
    { _id: log._id },
    {
      $set: {
        status: mappedStatus,
        ...(result.refId ? { providerRef: result.refId } : {}),
      },
    },
  ).exec();

  if (log.accountId) {
    if (result.status === "SUCCESS") {
      const rawAcc = result.bankAccount?.trim() || "";
      const last4 = rawAcc.length >= 4 ? rawAcc.slice(-4) : null;
      const accountHash = rawAcc
        ? hashAccountReference(rawAcc, result.ifsc)
        : null;

      await FinancialAccountModel.updateOne(
        { _id: log.accountId, userId: log.userId, deletedAt: null },
        {
          $set: {
            verificationStatus: "verified",
            verificationMethod: "reverse_penny_drop",
            verifiedAt: new Date(),
            ...(last4 ? { last4 } : {}),
            ...(result.ifsc ? { ifsc: result.ifsc.toUpperCase() } : {}),
            ...(result.nameAtBank
              ? { holderNameFromBank: result.nameAtBank }
              : {}),
            ...(result.refId ? { providerRef: result.refId } : {}),
            ...(accountHash ? { accountHash } : {}),
          },
          $inc: { version: 1 },
        },
      ).exec();
    } else if (result.status === "FAILURE" || result.status === "EXPIRED") {
      await FinancialAccountModel.updateOne(
        { _id: log.accountId, userId: log.userId, deletedAt: null },
        {
          $set: {
            verificationStatus: "failed",
            ...(result.refId ? { providerRef: result.refId } : {}),
          },
          $inc: { version: 1 },
        },
      ).exec();
    }
  }

  return { log, mappedStatus };
}

export async function initiateReversePennyDrop(
  userId: string,
  accountId: string,
) {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const attemptsToday = await VerificationLogModel.countDocuments({
    userId,
    createdAt: { $gte: startOfDay },
  }).exec();

  if (attemptsToday >= MAX_VERIFICATIONS_PER_DAY) {
    throw new ApiError(
      429,
      "Daily verification limit (5 attempts) reached. Please try again tomorrow.",
      "RATE_LIMIT_EXCEEDED",
    );
  }

  const account = await FinancialAccountModel.findOne({
    _id: accountId,
    userId,
    deletedAt: null,
  }).exec();
  if (!account) {
    throw ApiError.notFound("Account not found", "ACCOUNT_NOT_FOUND");
  }

  const verificationId = `finora_rpd_${accountId.slice(-6)}_${Date.now()}`;
  const providerRes = await defaultProvider.createReversePennyDrop({
    verificationId,
  });

  await Promise.all([
    VerificationLogModel.create({
      userId,
      accountId: account._id,
      verificationId: providerRes.verificationId,
      type: "reverse_penny_drop",
      status: "initiated",
      providerRef: providerRes.refId || null,
    }),
    FinancialAccountModel.updateOne(
      { _id: account._id, userId, deletedAt: null },
      {
        $set: {
          verificationStatus: "pending",
          verificationMethod: "reverse_penny_drop",
          providerRef: providerRes.refId || null,
        },
        $inc: { version: 1 },
      },
    ).exec(),
  ]);

  logger.info("Reverse Penny Drop initiated", {
    userId,
    accountId,
    verificationId: providerRes.verificationId,
    provider: defaultProvider.name,
  });

  return providerRes;
}

export async function pollReversePennyDropStatus(
  userId: string,
  verificationId: string,
) {
  const log = await VerificationLogModel.findOne({
    verificationId,
    userId,
  }).exec();
  if (!log) {
    throw ApiError.notFound(
      "Verification request not found",
      "VERIFICATION_NOT_FOUND",
    );
  }

  const statusResult =
    await defaultProvider.getReversePennyDropStatus(verificationId);
  await applyRpdOutcome(verificationId, statusResult);

  const account = log.accountId
    ? await FinancialAccountModel.findOne({
        _id: log.accountId,
        userId,
        deletedAt: null,
      }).exec()
    : null;

  return {
    verificationId: statusResult.verificationId,
    refId: statusResult.refId,
    status: statusResult.status,
    last4: statusResult.bankAccount
      ? statusResult.bankAccount.slice(-4)
      : (account?.last4 ?? null),
    ifsc: statusResult.ifsc ?? account?.ifsc ?? null,
    holderNameFromBank:
      statusResult.nameAtBank ?? account?.holderNameFromBank ?? null,
    account,
  };
}

export async function handleCashfreeWebhook(params: {
  rawBody: string;
  timestamp: string;
  signature: string;
  payload: Record<string, unknown>;
}) {
  const valid = defaultProvider.verifyWebhookSignature({
    rawBody: params.rawBody,
    timestamp: params.timestamp,
    signature: params.signature,
  });

  if (!valid) {
    throw ApiError.unauthorized(
      "Invalid Cashfree webhook signature",
      "INVALID_WEBHOOK_SIGNATURE",
    );
  }

  const eventType = String(
    params.payload.type || params.payload.event || "RPD_WEBHOOK",
  );
  const dataObj = (params.payload.data ?? params.payload) as Record<
    string,
    unknown
  >;
  const verificationId = String(dataObj.verification_id || "");
  const statusRaw = String(dataObj.status || "PENDING").toUpperCase();
  const eventId = String(
    params.payload.event_id ||
      `${eventType}:${verificationId}:${statusRaw}:${params.timestamp}`,
  );

  const existingEvent = await WebhookEventModel.findOne({ eventId }).exec();
  if (existingEvent) {
    return { processed: true, duplicate: true };
  }

  await WebhookEventModel.create({
    eventId,
    type: eventType,
    processedAt: new Date(),
  });

  if (verificationId) {
    const normalizedStatus =
      statusRaw === "SUCCESS" ||
      statusRaw === "EXPIRED" ||
      statusRaw === "FAILURE" ||
      statusRaw === "CREATED"
        ? statusRaw
        : "PENDING";

    await applyRpdOutcome(verificationId, {
      verificationId,
      refId: String(dataObj.ref_id ?? ""),
      status: normalizedStatus as ReversePennyDropStatusResult["status"],
      bankAccount:
        typeof dataObj.bank_account === "string"
          ? dataObj.bank_account
          : typeof dataObj.account_number === "string"
            ? dataObj.account_number
            : undefined,
      ifsc: typeof dataObj.ifsc === "string" ? dataObj.ifsc : undefined,
      nameAtBank:
        typeof dataObj.name_at_bank === "string"
          ? dataObj.name_at_bank
          : undefined,
      utr: typeof dataObj.utr === "string" ? dataObj.utr : undefined,
    });
  }

  logger.info("Cashfree webhook processed", {
    eventId,
    eventType,
    verificationId,
  });
  return { processed: true, duplicate: false };
}
