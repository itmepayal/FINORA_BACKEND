import mongoose, { Document, Schema, Types } from "mongoose";

export type WealthAssetStatus = "active" | "disposed";

export interface IWealthAsset extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  purchaseTransactionId?: Types.ObjectId | null;
  disposalTransactionId?: Types.ObjectId | null;
  name: string;
  assetType: string;
  value: number;
  currentValuePaise: number;
  costBasisPaise: number;
  realizedGainPaise: number;
  currency: string;
  status: WealthAssetStatus;
  valuedAt: Date;
  disposedAt?: Date | null;
  idempotencyKey?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const wealthAssetSchema = new Schema<IWealthAsset>(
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
    disposalTransactionId: {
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
      enum: ["active", "disposed"],
      default: "active",
    },
    valuedAt: { type: Date, default: Date.now },
    disposedAt: { type: Date, default: null },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "wealth_assets",
    timestamps: true,
    versionKey: false,
  },
);

export const WealthAssetModel =
  (mongoose.models.WealthAsset as mongoose.Model<IWealthAsset>) ||
  mongoose.model<IWealthAsset>("WealthAsset", wealthAssetSchema);
