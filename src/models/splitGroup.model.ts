import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitGroupStatus = "active" | "archived";

export interface ISplitGroup extends Document {
  name: string;
  description?: string;
  createdBy: Types.ObjectId;
  currency: string;
  status: SplitGroupStatus;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const splitGroupSchema = new Schema<ISplitGroup>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "split_groups",
    timestamps: true,
    versionKey: false,
  },
);

splitGroupSchema.index(
  { createdBy: 1, status: 1, createdAt: -1 },
  { name: "idx_split_groups_creator_status" },
);

export const SplitGroupModel =
  (mongoose.models.SplitGroup as mongoose.Model<ISplitGroup>) ||
  mongoose.model<ISplitGroup>("SplitGroup", splitGroupSchema);
