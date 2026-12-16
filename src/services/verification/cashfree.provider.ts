import crypto from "crypto";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import type {
  ReversePennyDropCreateResult,
  ReversePennyDropStatusResult,
  RpdStatus,
  VerificationProvider,
} from "./verification.provider";

interface CashfreeRpdCreateApiResponse {
  verification_id?: string;
  ref_id?: string | number;
  upi_link?: string;
  qr_code?: string;
  valid_upto?: string;
  status?: string;
  message?: string;
  code?: string;
}

interface CashfreeRpdStatusApiResponse {
  verification_id?: string;
  ref_id?: string | number;
  status?: string;
  bank_account?: string;
  account_number?: string;
  ifsc?: string;
  name_at_bank?: string;
  utr?: string;
  upi?: string;
  account_type?: string;
  reversal_status?: string;
  message?: string;
  code?: string;
}

export class CashfreeProvider implements VerificationProvider {
  public readonly name = "cashfree";

  private ensureConfigured() {
    if (!env.cashfree.clientId || !env.cashfree.clientSecret) {
      throw new ApiError(
        503,
        "Cashfree verification credentials are not configured",
        "PROVIDER_NOT_CONFIGURED",
      );
    }
  }

  private buildHeaders(): Record<string, string> {
    this.ensureConfigured();
    return {
      "Content-Type": "application/json",
      "x-client-id": env.cashfree.clientId,
      "x-client-secret": env.cashfree.clientSecret,
      "x-api-version": env.cashfree.apiVersion,
    };
  }

  public async createReversePennyDrop(input: {
    verificationId: string;
  }): Promise<ReversePennyDropCreateResult> {
    const response = await fetch(
      `${env.cashfree.baseUrl}/verification/reverse-penny-drop`,
      {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify({
          verification_id: input.verificationId,
        }),
      },
    );

    const payload = (await response
      .json()
      .catch(() => null)) as CashfreeRpdCreateApiResponse | null;
    if (!response.ok || !payload?.upi_link) {
      throw new ApiError(
        response.status >= 400 && response.status < 500 ? 400 : 502,
        payload?.message || "Failed to initiate Cashfree Reverse Penny Drop",
        payload?.code || "CASHFREE_RPD_ERROR",
      );
    }

    return {
      verificationId: payload.verification_id || input.verificationId,
      refId: String(payload.ref_id ?? ""),
      upiLink: payload.upi_link,
      qrCode: payload.qr_code,
      validUpto: payload.valid_upto,
      status: payload.status || "CREATED",
    };
  }

  public async getReversePennyDropStatus(
    verificationId: string,
  ): Promise<ReversePennyDropStatusResult> {
    const url = `${env.cashfree.baseUrl}/verification/reverse-penny-drop?verification_id=${encodeURIComponent(verificationId)}`;
    const response = await fetch(url, {
      method: "GET",
      headers: this.buildHeaders(),
    });

    const payload = (await response
      .json()
      .catch(() => null)) as CashfreeRpdStatusApiResponse | null;
    if (!response.ok || !payload) {
      throw new ApiError(
        response.status >= 400 && response.status < 500 ? 404 : 502,
        payload?.message || "Failed to fetch Reverse Penny Drop status",
        payload?.code || "CASHFREE_RPD_ERROR",
      );
    }

    const rawStatus = (payload.status || "PENDING").toUpperCase();
    const status: RpdStatus =
      rawStatus === "SUCCESS" ||
      rawStatus === "EXPIRED" ||
      rawStatus === "FAILURE" ||
      rawStatus === "CREATED"
        ? (rawStatus as RpdStatus)
        : "PENDING";

    return {
      verificationId: payload.verification_id || verificationId,
      refId: String(payload.ref_id ?? ""),
      status,
      bankAccount: payload.bank_account || payload.account_number,
      ifsc: payload.ifsc,
      nameAtBank: payload.name_at_bank,
      utr: payload.utr,
      upi: payload.upi,
      accountType: payload.account_type,
      reversalStatus: payload.reversal_status,
    };
  }

  public verifyWebhookSignature(params: {
    rawBody: string;
    timestamp: string;
    signature: string;
  }): boolean {
    if (
      !env.cashfree.clientSecret ||
      !params.timestamp ||
      !params.signature ||
      !params.rawBody
    ) {
      return false;
    }

    const signedPayload = `${params.timestamp}${params.rawBody}`;
    const expected = crypto
      .createHmac("sha256", env.cashfree.clientSecret)
      .update(signedPayload)
      .digest("base64");

    const receivedBuf = Buffer.from(params.signature, "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (receivedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(receivedBuf, expectedBuf);
  }

  public async verifyUpiVpa(_vpa: string): Promise<never> {
    throw new ApiError(
      501,
      "UPI VPA verification is not implemented in this phase",
      "NOT_IMPLEMENTED",
    );
  }

  public async createAaConsent(_input: unknown): Promise<never> {
    throw new ApiError(
      501,
      "Account Aggregator consent is scheduled for Phase 3",
      "NOT_IMPLEMENTED",
    );
  }

  public async fetchAaFiData(_consentId: string): Promise<never> {
    throw new ApiError(
      501,
      "Account Aggregator FI fetch is scheduled for Phase 3",
      "NOT_IMPLEMENTED",
    );
  }
}
