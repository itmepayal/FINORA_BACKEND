import mongoose, { Document, Schema, Types } from "mongoose";

export type BudgetPeriod =
  | "weekly"
  | "monthly"
  | "quarterly"
  | "yearly"
  | "custom";

export type BudgetScopeType = "categories" | "all";

export interface IBudget extends Document {
  userId: Types.ObjectId;
  categoryId?: Types.ObjectId | null;
  categoryIds: Types.ObjectId[];
  scopeType?: BudgetScopeType | null;
  name?: string | null;
  limitAmount: number;
  limitPaise: number;
  currency: string;
  period: BudgetPeriod;
  alertThresholdPercent: number;
  alertThresholds: number[];
  notifiedWindowKey?: string | null;
  notifiedThresholds: number[];
  isActive: boolean;
  startDate?: Date | null;
  endDate?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const budgetSchema = new Schema<IBudget>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "TransactionCategory",
      default: null,
    },
    categoryIds: {
      type: [Schema.Types.ObjectId],
      ref: "TransactionCategory",
      default: [],
    },
    scopeType: {
      type: String,
      enum: ["categories", "all"],
      default: null,
    },
    name: {
      type: String,
      default: null,
      trim: true,
      maxlength: 80,
    },
    limitAmount: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => typeof v === "number" && v > 0,
        message: "Budget limitAmount must be greater than 0",
      },
    },
    limitPaise: {
      type: Number,
      default: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: "Budget limitPaise must be a non-negative integer",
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
    period: {
      type: String,
      enum: ["weekly", "monthly", "quarterly", "yearly", "custom"],
      default: "monthly",
    },
    alertThresholdPercent: {
      type: Number,
      default: 80,
      min: 1,
      max: 100,
    },
    alertThresholds: {
      type: [Number],
      default: [50, 75, 90, 100],
    },
    notifiedWindowKey: {
      type: String,
      default: null,
    },
    notifiedThresholds: {
      type: [Number],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: "budgets",
    timestamps: true,
    versionKey: false,
  },
);

budgetSchema.index(
  { userId: 1, categoryId: 1, period: 1 },
  {
    unique: true,
    partialFilterExpression: {
      deletedAt: null,
      categoryId: { $type: "objectId" },
    },
    name: "uq_budgets_user_cat_period",
  },
);

export const BudgetModel =
  (mongoose.models.Budget as mongoose.Model<IBudget>) ||
  mongoose.model<IBudget>("Budget", budgetSchema);
