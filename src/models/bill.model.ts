import mongoose, { Document, Schema, Types } from "mongoose";

export type BillStatus = "upcoming" | "paid";
export type BillRecurrence = "monthly" | "weekly" | "yearly" | "once";

export interface IBill extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  paidTransactionId?: Types.ObjectId | null;
  parentBillId?: Types.ObjectId | null;
  paymentIdempotencyKey?: string | null;
  name: string;
  amount: number;
  amountPaise: number;
  currency: string;
  dueDate: Date;
  paidAt?: Date | null;
  status: BillStatus;
  isSubscription: boolean;
  recurrence: BillRecurrence;
  reminderDays: number;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const billSchema = new Schema<IBill>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      default: null,
    },
    paidTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    parentBillId: {
      type: Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },
    paymentIdempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    amount: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => typeof v === "number" && v > 0,
        message: "Bill amount must be greater than 0",
      },
    },
    amountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    dueDate: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["upcoming", "paid"],
      default: "upcoming",
    },
    isSubscription: { type: Boolean, default: false },
    recurrence: {
      type: String,
      enum: ["monthly", "weekly", "yearly", "once"],
      default: "monthly",
    },
    reminderDays: { type: Number, default: 3, min: 0 },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "bills",
    timestamps: true,
    versionKey: false,
  },
);

billSchema.index(
  { userId: 1, status: 1, dueDate: 1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_bills_user_status_due",
  },
);
billSchema.index(
  { userId: 1, parentBillId: 1, dueDate: 1 },
  {
    unique: true,
    partialFilterExpression: {
      parentBillId: { $type: "objectId" },
      deletedAt: null,
    },
    name: "uq_bills_parent_due",
  },
);

export const BillModel =
  (mongoose.models.Bill as mongoose.Model<IBill>) ||
  mongoose.model<IBill>("Bill", billSchema);
