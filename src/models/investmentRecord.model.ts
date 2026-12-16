import mongoose, { Document, Schema, Types } from "mongoose";

export type InvestmentStatus = "active" | "sold";

export interface IInvestmentRecord extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  purchaseTransactionId?: Types.ObjectId | null;
  saleTransactionId?: Types.ObjectId | null;
  name: string;
  assetType: string;
  value: number;
  currentValuePaise: number;
  costBasisPaise: number;
  realizedGainPaise: number;
  quantity: number;
  currency: string;
  status: InvestmentStatus;
  valuedAt: Date;
  purchasedAt?: Date | null;
  soldAt?: Date | null;
  idempotencyKey?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const investmentRecordSchema = new Schema<IInvestmentRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    purchaseTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    saleTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    assetType: { type: String, required: true, trim: true, maxlength: 40 },
    value: { type: Number, required: true, min: 0 },
    currentValuePaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "currentValuePaise must be an integer",
      },
    },
    costBasisPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "costBasisPaise must be an integer",
      },
    },
    realizedGainPaise: {
      type: Number,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "realizedGainPaise must be an integer",
      },
    },
    quantity: { type: Number, default: 1, min: 0 },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    status: {
      type: String,
      enum: ["active", "sold"],
      default: "active",
    },
    valuedAt: { type: Date, default: Date.now },
    purchasedAt: { type: Date, default: null },
    soldAt: { type: Date, default: null },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "investment_records",
    timestamps: true,
    versionKey: false,
  },
);

export const InvestmentRecordModel = mongoose.model<IInvestmentRecord>(
  "InvestmentRecord",
  investmentRecordSchema,
);
