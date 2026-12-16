import mongoose, { Document, Schema, Types } from "mongoose";

export type FinancialAccountKind = "savings" | "wallet" | "cash";
export type AccountAssetType = "bank" | "upi_wallet" | "cash";
export type VerificationStatus =
  | "unverified"
  | "pending"
  | "verified"
  | "failed";
export type VerificationMethod =
  | "aa"
  | "reverse_penny_drop"
  | "penny_drop"
  | "upi_vpa";
export type AccountSource = "manual" | "aa_linked";

export interface IFinancialAccount extends Document {
  userId: Types.ObjectId;
  type: AccountAssetType;
  name: string;
  bankName?: string | null;
  kind: FinancialAccountKind;
  openingBalancePaise: number;
  openingBalance: number;
  balance: number;
  currency: string;
  isPrimary: boolean;
  icon: string;
  verificationStatus: VerificationStatus;
  verificationMethod?: VerificationMethod | null;
  verifiedAt?: Date | null;
  last4?: string | null;
  ifsc?: string | null;
  holderNameFromBank?: string | null;
  providerRef?: string | null;
  accountHash?: string | null;
  source: AccountSource;
  version: number;
  isArchived: boolean;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const financialAccountSchema = new Schema<IFinancialAccount>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: {
      type: String,
      enum: ["bank", "upi_wallet", "cash"],
      default: "bank",
    },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    bankName: { type: String, default: null, trim: true, maxlength: 80 },
    kind: {
      type: String,
      enum: ["savings", "wallet", "cash"],
      default: "savings",
    },
    openingBalancePaise: {
      type: Number,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "openingBalancePaise must be an integer",
      },
    },
    openingBalance: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    isPrimary: { type: Boolean, default: false },
    icon: { type: String, default: "landmark", trim: true, maxlength: 40 },
    verificationStatus: {
      type: String,
      enum: ["unverified", "pending", "verified", "failed"],
      default: "unverified",
    },
    verificationMethod: {
      type: String,
      enum: ["aa", "reverse_penny_drop", "penny_drop", "upi_vpa"],
      default: null,
    },
    verifiedAt: { type: Date, default: null },
    last4: { type: String, default: null, trim: true, maxlength: 4 },
    ifsc: {
      type: String,
      default: null,
      uppercase: true,
      trim: true,
      maxlength: 11,
    },
    holderNameFromBank: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    providerRef: { type: String, default: null, trim: true, maxlength: 128 },
    accountHash: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
      select: false,
    },
    source: {
      type: String,
      enum: ["manual", "aa_linked"],
      default: "manual",
    },
    version: { type: Number, default: 1, min: 1 },
    isArchived: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "financial_accounts",
    timestamps: true,
    versionKey: false,
  },
);

financialAccountSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { isPrimary: true, deletedAt: null },
    name: "uq_accounts_primary_per_user",
  },
);
financialAccountSchema.index(
  { userId: 1, name: 1 },
  {
    unique: true,
    collation: { locale: "en", strength: 2 },
    partialFilterExpression: { deletedAt: null },
    name: "uq_accounts_name_per_user",
  },
);

export const FinancialAccountModel =
  (mongoose.models.FinancialAccount as mongoose.Model<IFinancialAccount>) ||
  mongoose.model<IFinancialAccount>("FinancialAccount", financialAccountSchema);
