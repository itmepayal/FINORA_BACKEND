import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitMode = "equal" | "custom" | "percentage";

export interface ISharedExpense extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  paymentTransactionId?: Types.ObjectId | null;
  title: string;
  totalAmount: number;
  totalAmountPaise: number;
  currency: string;
  splitMode: SplitMode;
  expenseDate: Date;
  idempotencyKey?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const sharedExpenseSchema = new Schema<ISharedExpense>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    paymentTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    totalAmount: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => typeof v === "number" && v > 0,
        message: "totalAmount must be greater than 0",
      },
    },
    totalAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "totalAmountPaise must be an integer",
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
    splitMode: {
      type: String,
      enum: ["equal", "custom", "percentage"],
      default: "equal",
    },
    expenseDate: { type: Date, required: true },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "shared_expenses",
    timestamps: true,
    versionKey: false,
  },
);

sharedExpenseSchema.index(
  { userId: 1, expenseDate: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_splits_user_date",
  },
);

export const SharedExpenseModel =
  (mongoose.models.SharedExpense as mongoose.Model<ISharedExpense>) ||
  mongoose.model<ISharedExpense>("SharedExpense", sharedExpenseSchema);
