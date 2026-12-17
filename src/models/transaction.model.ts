import mongoose, { Document, Schema, Types } from "mongoose";

export const TRANSACTION_TYPES = [
  "expense",
  "income",
  "transfer",
  "opening_balance",
  "liability_payment",
  "goal_transfer_in",
  "goal_transfer_out",
  "goal_allocation",
  "goal_release",
  "investment_purchase",
  "investment_sale",
  "loan_disbursement",
  "loan_principal",
  "loan_interest",
  "split_settlement_out",
  "split_settlement_in",
  "refund",
  "reversal",
  "adjustment",
] as const;

export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export type TransactionStatus = "posted" | "pending" | "voided";

export type TransactionRelatedEntityType =
  | "bill"
  | "goal"
  | "investment"
  | "asset"
  | "liability"
  | "split"
  | "account";

const ZERO_AMOUNT_ALLOWED_TYPES = new Set<TransactionType>([
  "opening_balance",
  "adjustment",
  "reversal",
]);

export interface ITransaction extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  toAccountId?: Types.ObjectId | null;
  fromAccountId?: Types.ObjectId | null;
  categoryId?: Types.ObjectId | null;
  type: TransactionType;
  status: TransactionStatus;
  amountPaise: number;
  amount: number;
  currency: string;
  name: string;
  occurredAt: Date;
  paymentMethod?: string | null;
  note?: string | null;
  relatedEntityType?: TransactionRelatedEntityType | null;
  relatedEntityId?: Types.ObjectId | null;
  billId?: Types.ObjectId | null;
  seriesId?: Types.ObjectId | null;
  cycleDueDate?: Date | null;
  voidedAt?: Date | null;
  reversalOfTransactionId?: Types.ObjectId | null;
  idempotencyKey?: string | null;
  requestHash?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const transactionSchema = new Schema<ITransaction>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    fromAccountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    toAccountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "TransactionCategory",
      default: null,
    },
    type: {
      type: String,
      enum: TRANSACTION_TYPES,
      required: true,
    },
    status: {
      type: String,
      enum: ["posted", "pending", "voided"],
      default: "posted",
    },
    amountPaise: {
      type: Number,
      default: 0,
      validate: {
        validator: (v: number) => Number.isSafeInteger(v) && v >= 0,
        message: "amountPaise must be a non-negative safe integer",
      },
    },
    amount: {
      type: Number,
      required: true,
      validate: {
        validator: function (this: unknown, v: number) {
          if (typeof v !== "number" || !Number.isFinite(v)) return false;
          const doc = this as Partial<ITransaction> | null;
          if (doc?.type && ZERO_AMOUNT_ALLOWED_TYPES.has(doc.type)) return v >= 0;
          return v > 0;
        },
        message: "Transaction amount must be greater than 0",
      },
    },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    occurredAt: { type: Date, required: true, default: Date.now },
    paymentMethod: { type: String, default: null, trim: true, maxlength: 40 },
    note: { type: String, default: null, trim: true },
    relatedEntityType: {
      type: String,
      enum: ["bill", "goal", "investment", "asset", "liability", "split", "account"],
      default: null,
    },
    relatedEntityId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    billId: {
      type: Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },
    seriesId: {
      type: Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },
    cycleDueDate: {
      type: Date,
      default: null,
    },
    voidedAt: {
      type: Date,
      default: null,
    },
    reversalOfTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    requestHash: { type: String, default: null, trim: true, maxlength: 128 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "transactions",
    timestamps: true,
    versionKey: false,
  },
);

transactionSchema.pre("validate", function (this: ITransaction) {
  const hasPaise =
    typeof this.amountPaise === "number" &&
    Number.isSafeInteger(this.amountPaise) &&
    this.amountPaise > 0;
  const hasAmount =
    typeof this.amount === "number" && Number.isFinite(this.amount);

  if (!hasPaise && hasAmount && this.amount > 0) {
    this.amountPaise = Math.round(this.amount * 100);
  } else if (
    (hasPaise ||
      (ZERO_AMOUNT_ALLOWED_TYPES.has(this.type) && this.amountPaise === 0)) &&
    (!hasAmount ||
      Math.abs(this.amount - Math.round(this.amountPaise) / 100) > 0.0001)
  ) {
    this.amount = Math.round(this.amountPaise) / 100;
  }

  if (this.type === "transfer") {
    if (!this.fromAccountId && this.accountId) {
      this.fromAccountId = this.accountId;
    }
    if (!this.fromAccountId && !this.accountId) {
      this.invalidate(
        "fromAccountId",
        "Transfer transaction requires source account (fromAccountId or accountId)",
      );
    }
    if (!this.toAccountId) {
      this.invalidate(
        "toAccountId",
        "Transfer transaction requires destination account (toAccountId)",
      );
    }
  }
});

transactionSchema.index(
  { userId: 1, occurredAt: -1, _id: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_tx_user_occurred",
  },
);
transactionSchema.index(
  { userId: 1, type: 1, occurredAt: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_tx_user_type_occurred",
  },
);
transactionSchema.index(
  { userId: 1, categoryId: 1, occurredAt: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_tx_user_cat_occurred",
  },
);
transactionSchema.index(
  { accountId: 1, occurredAt: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_tx_account_occurred",
  },
);
transactionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uq_tx_user_idempotency",
  },
);
transactionSchema.index(
  { userId: 1, updatedAt: 1 },
  { name: "idx_tx_sync_watermark" },
);
transactionSchema.index(
  { userId: 1, relatedEntityType: 1, relatedEntityId: 1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_tx_user_related_entity",
  },
);
transactionSchema.index(
  { reversalOfTransactionId: 1 },
  {
    partialFilterExpression: {
      reversalOfTransactionId: { $type: "objectId" },
    },
    name: "idx_tx_reversal_ref",
  },
);

export const TransactionModel = mongoose.model<ITransaction>(
  "Transaction",
  transactionSchema,
);
