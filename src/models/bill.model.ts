import mongoose, { Document, Schema, Types } from "mongoose";

export type BillStatus = "upcoming" | "paying" | "paid";
export type BillRecurrence =
  | "monthly"
  | "weekly"
  | "biweekly"
  | "quarterly"
  | "half_yearly"
  | "yearly"
  | "custom"
  | "once";
export type SubscriptionLifecycleStatus = "active" | "paused" | "cancelled";
export type BillPriority = "low" | "medium" | "high";

export interface IBillPriceHistoryEntry {
  amount: number;
  amountPaise: number;
  changedAt: Date;
}

export interface IBill extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  paidTransactionId?: Types.ObjectId | null;
  parentBillId?: Types.ObjectId | null;
  seriesId?: Types.ObjectId | null;
  cycleDueDate?: Date | null;
  paymentIdempotencyKey?: string | null;
  name: string;
  amount: number;
  amountPaise: number;
  currency: string;
  dueDate: Date;
  paidAt?: Date | null;
  status: BillStatus;
  isSubscription: boolean;
  subscriptionStatus?: SubscriptionLifecycleStatus | null;
  recurrence: BillRecurrence;
  intervalDays?: number | null;
  intervalMonths?: number | null;
  anchorDay?: number | null;
  endOfMonth?: boolean;
  maxOccurrences?: number | null;
  occurrenceCount?: number;
  endDate?: Date | null;
  pausedAt?: Date | null;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
  trialEndsAt?: Date | null;
  snoozedUntil?: Date | null;
  reminderDays: number;
  vendor?: string | null;
  priority?: BillPriority;
  tags?: string[];
  priceHistory?: IBillPriceHistoryEntry[];
  icon?: string | null;
  category?: string | null;
  notes?: string | null;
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
    seriesId: {
      type: Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },
    cycleDueDate: {
      type: Date,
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
      enum: ["upcoming", "paying", "paid"],
      default: "upcoming",
    },
    isSubscription: { type: Boolean, default: false },
    subscriptionStatus: {
      type: String,
      enum: ["active", "paused", "cancelled"],
      default: null,
    },
    recurrence: {
      type: String,
      enum: [
        "monthly",
        "weekly",
        "biweekly",
        "quarterly",
        "half_yearly",
        "yearly",
        "custom",
        "once",
      ],
      default: "monthly",
    },
    intervalDays: { type: Number, default: null, min: 1, max: 3650 },
    intervalMonths: { type: Number, default: null, min: 1, max: 120 },
    anchorDay: { type: Number, default: null, min: 1, max: 31 },
    endOfMonth: { type: Boolean, default: false },
    maxOccurrences: { type: Number, default: null, min: 1, max: 1000 },
    occurrenceCount: { type: Number, default: 1, min: 1 },
    endDate: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, default: null, trim: true, maxlength: 200 },
    trialEndsAt: { type: Date, default: null },
    snoozedUntil: { type: Date, default: null },
    reminderDays: { type: Number, default: 3, min: 0, max: 60 },
    vendor: { type: String, default: null, trim: true, maxlength: 100 },
    priority: {
      type: String,
      enum: ["low", "medium", "high"],
      default: "medium",
    },
    tags: { type: [String], default: [] },
    priceHistory: {
      type: [
        {
          amount: { type: Number, required: true },
          amountPaise: { type: Number, required: true },
          changedAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    icon: { type: String, default: null, trim: true, maxlength: 40 },
    category: { type: String, default: null, trim: true, maxlength: 40 },
    notes: { type: String, default: null, trim: true, maxlength: 500 },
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
billSchema.index(
  { userId: 1, seriesId: 1, cycleDueDate: 1 },
  {
    unique: true,
    partialFilterExpression: {
      seriesId: { $type: "objectId" },
      cycleDueDate: { $type: "date" },
      deletedAt: null,
    },
    name: "uq_bills_series_cycle",
  },
);

export const BillModel =
  (mongoose.models.Bill as mongoose.Model<IBill>) ||
  mongoose.model<IBill>("Bill", billSchema);
