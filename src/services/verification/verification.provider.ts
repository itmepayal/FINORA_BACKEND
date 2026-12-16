export interface ReversePennyDropCreateResult {
  verificationId: string;
  refId: string;
  upiLink: string;
  qrCode?: string;
  validUpto?: string;
  status: string;
}

export type RpdStatus =
  | "CREATED"
  | "PENDING"
  | "SUCCESS"
  | "EXPIRED"
  | "FAILURE";

export interface ReversePennyDropStatusResult {
  verificationId: string;
  refId: string;
  status: RpdStatus;
  bankAccount?: string;
  ifsc?: string;
  nameAtBank?: string;
  utr?: string;
  upi?: string;
  accountType?: string;
  reversalStatus?: string;
}

export interface VerificationProvider {
  readonly name: string;
  createReversePennyDrop(input: {
    verificationId: string;
  }): Promise<ReversePennyDropCreateResult>;
  getReversePennyDropStatus(
    verificationId: string,
  ): Promise<ReversePennyDropStatusResult>;
  verifyWebhookSignature(params: {
    rawBody: string;
    timestamp: string;
    signature: string;
  }): boolean;

  verifyUpiVpa(vpa: string): Promise<never>;
  createAaConsent(input: unknown): Promise<never>;
  fetchAaFiData(consentId: string): Promise<never>;
}
