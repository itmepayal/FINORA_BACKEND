import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitParticipantRole = "admin" | "member";
export type SplitParticipantStatus = "active" | "left" | "removed";

export interface ISplitParticipant extends Document {
  groupId: Types.ObjectId;
  userId: Types.ObjectId;
  displayName: string;
  email?: string;
  role: SplitParticipantRole;
  status: SplitParticipantStatus;
  joinedAt: Date;
  leftAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const splitParticipantSchema = new Schema<ISplitParticipant>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "SplitGroup",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: undefined,
    },
    role: {
      type: String,
      enum: ["admin", "member"],
      default: "member",
    },
    status: {
      type: String,
      enum: ["active", "left", "removed"],
      default: "active",
    },
    joinedAt: {
      type: Date,
      default: () => new Date(),
    },
    leftAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "split_participants",
    timestamps: true,
    versionKey: false,
  },
);

splitParticipantSchema.index(
  { groupId: 1, userId: 1 },
  { unique: true, name: "uniq_split_participant_group_user" },
);

splitParticipantSchema.index(
  { userId: 1, status: 1 },
  { name: "idx_split_participant_user_status" },
);

export const SplitParticipantModel =
  (mongoose.models.SplitParticipant as mongoose.Model<ISplitParticipant>) ||
  mongoose.model<ISplitParticipant>("SplitParticipant", splitParticipantSchema);
