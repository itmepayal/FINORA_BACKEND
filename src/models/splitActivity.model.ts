import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitActivityAction =
  | "group_created"
  | "group_updated"
  | "group_archived"
  | "participant_added"
  | "participant_removed"
  | "participant_left"
  | "expense_created"
  | "expense_updated"
  | "expense_voided"
  | "settlement_created"
  | "settlement_confirmed"
  | "settlement_rejected"
  | "settlement_cancelled";

export interface ISplitActivity extends Document {
  groupId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  action: SplitActivityAction;
  targetId?: Types.ObjectId | null;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const splitActivitySchema = new Schema<ISplitActivity>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "SplitGroup",
      required: true,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    action: {
      type: String,
      enum: [
        "group_created",
        "group_updated",
        "group_archived",
        "participant_added",
        "participant_removed",
        "participant_left",
        "expense_created",
        "expense_updated",
        "expense_voided",
        "settlement_created",
        "settlement_confirmed",
        "settlement_rejected",
        "settlement_cancelled",
      ],
      required: true,
    },
    targetId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    collection: "split_activities",
    timestamps: true,
    versionKey: false,
  },
);

splitActivitySchema.index(
  { groupId: 1, createdAt: -1 },
  { name: "idx_split_activities_group_created" },
);

export const SplitActivityModel =
  (mongoose.models.SplitActivity as mongoose.Model<ISplitActivity>) ||
  mongoose.model<ISplitActivity>("SplitActivity", splitActivitySchema);
