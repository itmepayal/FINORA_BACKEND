import mongoose, { Document, Schema, Types } from "mongoose";

export type LiabilityType = "credit_card" | "loan";
export type LiabilityStatus = "active" | "partially_paid" | "paid_off" | "closed";

export interface ILiability extends Document {
  userId: Types.ObjectId;
  type: LiabilityType;
  status: LiabilityStatus;
  name: string;
  liabilityType: string;
  currency: string;
  originalPrincipalPaise: number;
  outstandingPaise: number;
  principalPaidPaise: number;
  interestPaidPaise: number;
  balance: number;
  minDuePaise?: number | null;
  emi?: number | null;
  interestRatePct?: number | null;
  termMonths?: number | null;
  lender?: string | null;
  dueDate?: Date | null;
  disbursedAt?: Date | null;
  linkedAccountId?: Types.ObjectId | null;
  disbursementTransactionId?: Types.ObjectId | null;
  idempotencyKey?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const liabilitySchema = new Schema<ILiability>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["credit_card", "loan"],
      default: "credit_card",
    },
    status: {
      type: String,
      enum: ["active", "partially_paid", "paid_off", "closed"],
      default: "active",
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    liabilityType: { type: String, required: true, trim: true, maxlength: 40 },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    originalPrincipalPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "originalPrincipalPaise must be an integer",
      },
    },
    outstandingPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "outstandingPaise must be an integer",
      },
    },
    principalPaidPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "principalPaidPaise must be an integer",
      },
    },
    interestPaidPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "interestPaidPaise must be an integer",
      },
    },
    balance: { type: Number, required: true, min: 0 },
    minDuePaise: { type: Number, default: null, min: 0 },
    emi: { type: Number, default: null, min: 0 },
    interestRatePct: { type: Number, default: null, min: 0, max: 100 },
    termMonths: { type: Number, default: null, min: 1 },
    lender: { type: String, default: null, trim: true, maxlength: 80 },
    dueDate: { type: Date, default: null },
    disbursedAt: { type: Date, default: null },
    linkedAccountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    disbursementTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "liabilities",
    timestamps: true,
    versionKey: false,
  },
);

export const LiabilityModel =
  (mongoose.models.Liability as mongoose.Model<ILiability>) ||
  mongoose.model<ILiability>("Liability", liabilitySchema);
