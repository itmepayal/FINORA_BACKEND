import mongoose, { Document, Schema, Types } from "mongoose";

export type GroupSplitMethod = "equal" | "exact" | "percentage" | "shares";
export type SplitGroupExpenseStatus = "active" | "voided";

export interface ISplitExpenseAllocation {
  userId: Types.ObjectId;
  amount: number;
  amountPaise: number;
  percentage?: number;
  shares?: number;
}

export interface ISplitGroupExpense extends Document {
  groupId: Types.ObjectId;
  createdBy: Types.ObjectId;
  paidByUserId: Types.ObjectId;
  description: string;
  amount: number;
  amountPaise: number;
  currency: string;
  splitMethod: GroupSplitMethod;
  expenseDate: Date;
  notes?: string;
  attachmentId?: Types.ObjectId | null;
  allocations: ISplitExpenseAllocation[];
  status: SplitGroupExpenseStatus;
  idempotencyKey?: string | null;
  voidedAt?: Date | null;
  voidedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const allocationSchema = new Schema<ISplitExpenseAllocation>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true, min: 0 },
    amountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "amountPaise must be an integer",
      },
    },
    percentage: { type: Number, min: 0, max: 100, default: undefined },
    shares: { type: Number, min: 0, default: undefined },
  },
  { _id: false },
);

const splitGroupExpenseSchema = new Schema<ISplitGroupExpense>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "SplitGroup",
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    paidByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    amount: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => typeof v === "number" && v > 0,
        message: "amount must be greater than 0",
      },
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "amountPaise must be an integer",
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
    splitMethod: {
      type: String,
      enum: ["equal", "exact", "percentage", "shares"],
      required: true,
    },
    expenseDate: {
      type: Date,
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    attachmentId: {
      type: Schema.Types.ObjectId,
      ref: "TransactionAttachment",
      default: null,
    },
    allocations: {
      type: [allocationSchema],
      required: true,
      validate: {
        validator: (arr: ISplitExpenseAllocation[]) =>
          Array.isArray(arr) && arr.length > 0,
        message: "At least one allocation is required",
      },
    },
    status: {
      type: String,
      enum: ["active", "voided"],
      default: "active",
    },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
    },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  {
    collection: "split_group_expenses",
    timestamps: true,
    versionKey: false,
  },
);

splitGroupExpenseSchema.index(
  { groupId: 1, status: 1, expenseDate: -1 },
  { name: "idx_split_group_expenses_group_date" },
);

splitGroupExpenseSchema.index(
  { groupId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uniq_split_group_expense_idempotency",
  },
);

export const SplitGroupExpenseModel =
  (mongoose.models.SplitGroupExpense as mongoose.Model<ISplitGroupExpense>) ||
  mongoose.model<ISplitGroupExpense>(
    "SplitGroupExpense",
    splitGroupExpenseSchema,
  );
