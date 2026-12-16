import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitDirection = "receive" | "pay";

export interface ISplitShare extends Document {
  sharedExpenseId: Types.ObjectId;
  participantName: string;
  amount: number;
  amountPaise: number;
  settledAmountPaise: number;
  direction: SplitDirection;
  settled: boolean;
  settledAt?: Date | null;
  settlementAccountId?: Types.ObjectId | null;
  settlementTransactionId?: Types.ObjectId | null;
  settlementIdempotencyKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const splitShareSchema = new Schema<ISplitShare>(
  {
    sharedExpenseId: {
      type: Schema.Types.ObjectId,
      ref: "SharedExpense",
      required: true,
    },
    participantName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    amount: { type: Number, required: true, min: 0 },
    amountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "amountPaise must be an integer",
      },
    },
    settledAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "settledAmountPaise must be an integer",
      },
    },
    direction: {
      type: String,
      enum: ["receive", "pay"],
      required: true,
    },
    settled: { type: Boolean, default: false },
    settledAt: { type: Date, default: null },
    settlementAccountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    settlementTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    settlementIdempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
    },
  },
  {
    collection: "split_shares",
    timestamps: true,
    versionKey: false,
  },
);

splitShareSchema.index(
  { sharedExpenseId: 1, settled: 1 },
  { name: "idx_shares_expense_settled" },
);

export const SplitShareModel =
  (mongoose.models.SplitShare as mongoose.Model<ISplitShare>) ||
  mongoose.model<ISplitShare>("SplitShare", splitShareSchema);
