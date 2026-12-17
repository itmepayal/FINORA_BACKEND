import mongoose, { Document, Schema, Types } from "mongoose";

export type GoalAllocationDirection = "allocate" | "release";
export type GoalAllocationStatus = "posted" | "voided";

export interface IGoalAllocation extends Document {
  userId?: Types.ObjectId | null;
  goalId: Types.ObjectId;
  accountId: Types.ObjectId;
  transactionId?: Types.ObjectId | null;
  direction: GoalAllocationDirection;
  status: GoalAllocationStatus;
  amount: number;
  amountPaise: number;
  note?: string | null;
  voidedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const goalAllocationSchema = new Schema<IGoalAllocation>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    goalId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialGoal",
      required: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "FinancialAccount",
      required: true,
    },
    transactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    direction: {
      type: String,
      enum: ["allocate", "release"],
      required: true,
    },
    status: {
      type: String,
      enum: ["posted", "voided"],
      default: "posted",
    },
    amount: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => typeof v === "number" && v > 0,
        message: "Allocation amount must be greater than 0",
      },
    },
    amountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    note: {
      type: String,
      default: null,
      trim: true,
      maxlength: 200,
    },
    voidedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "goal_allocations",
    timestamps: true,
    versionKey: false,
  },
);

goalAllocationSchema.index(
  { goalId: 1, createdAt: -1 },
  { name: "idx_alloc_goal_created" },
);

export const GoalAllocationModel =
  (mongoose.models.GoalAllocation as mongoose.Model<IGoalAllocation>) ||
  mongoose.model<IGoalAllocation>("GoalAllocation", goalAllocationSchema);
