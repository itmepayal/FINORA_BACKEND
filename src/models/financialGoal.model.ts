import mongoose, { Schema, Types } from "mongoose";

export type FinancialGoalStatus = "active" | "completed" | "archived";

export interface IFinancialGoal {
  userId: Types.ObjectId;
  name: string;
  targetAmount: number;
  targetPaise: number;
  savedAmount: number;
  savedPaise: number;
  currency: string;
  monthlyContribution?: number | null;
  targetDate?: Date | null;
  icon: string;
  status: FinancialGoalStatus;
  completedAt?: Date | null;
  archivedAt?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const financialGoalSchema = new Schema<IFinancialGoal>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },

    targetAmount: {
      type: Number,
      required: true,
      min: [0.01, "Goal targetAmount must be greater than 0"],
    },

    targetPaise: {
      type: Number,
      default: 0,
      min: [0, "targetPaise cannot be negative"],
    },

    savedAmount: {
      type: Number,
      default: 0,
      min: [0, "savedAmount cannot be negative"],
      validate: {
        validator: function (this: unknown, value: number) {
          const target = (this as { targetAmount?: unknown } | null)
            ?.targetAmount;
          return typeof target === "number" ? value <= target : true;
        },
        message: "savedAmount cannot exceed targetAmount",
      },
    },

    savedPaise: {
      type: Number,
      default: 0,
      min: [0, "savedPaise cannot be negative"],
    },

    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },

    monthlyContribution: {
      type: Number,
      default: null,
      min: [0, "monthlyContribution cannot be negative"],
    },

    targetDate: {
      type: Date,
      default: null,
    },

    icon: {
      type: String,
      default: "target",
      trim: true,
      maxlength: 40,
    },

    status: {
      type: String,
      enum: ["active", "completed", "archived"],
      default: "active",
    },

    completedAt: {
      type: Date,
      default: null,
    },

    archivedAt: {
      type: Date,
      default: null,
    },

    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "financial_goals",
    timestamps: true,
    versionKey: false,
  },
);

financialGoalSchema.index(
  { userId: 1, createdAt: -1 },
  {
    partialFilterExpression: { deletedAt: null },
    name: "idx_goals_user_created",
  },
);

export const FinancialGoalModel =
  (mongoose.models.FinancialGoal as mongoose.Model<IFinancialGoal>) ||
  mongoose.model<IFinancialGoal>("FinancialGoal", financialGoalSchema);
