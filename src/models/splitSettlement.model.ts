import mongoose, { Document, Schema, Types } from "mongoose";

export type SplitSettlementStatus =
  | "pending"
  | "confirmed"
  | "rejected"
  | "cancelled";

export interface ISplitSettlement extends Document {
  groupId: Types.ObjectId;
  fromUserId: Types.ObjectId;
  toUserId: Types.ObjectId;
  createdBy: Types.ObjectId;
  amount: number;
  amountPaise: number;
  currency: string;
  status: SplitSettlementStatus;
  note?: string;
  rejectionReason?: string;
  confirmedAt?: Date | null;
  confirmedBy?: Types.ObjectId | null;
  rejectedAt?: Date | null;
  rejectedBy?: Types.ObjectId | null;
  cancelledAt?: Date | null;
  cancelledBy?: Types.ObjectId | null;
  idempotencyKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const splitSettlementSchema = new Schema<ISplitSettlement>(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "SplitGroup",
      required: true,
    },
    fromUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    toUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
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
    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected", "cancelled"],
      default: "pending",
    },
    note: { type: String, trim: true, maxlength: 250, default: "" },
    rejectionReason: { type: String, trim: true, maxlength: 250, default: "" },
    confirmedAt: { type: Date, default: null },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
    },
  },
  {
    collection: "split_settlements",
    timestamps: true,
    versionKey: false,
  },
);

splitSettlementSchema.index(
  { groupId: 1, status: 1, createdAt: -1 },
  { name: "idx_split_settlements_group_status" },
);

splitSettlementSchema.index(
  { groupId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uniq_split_settlement_idempotency",
  },
);

export const SplitSettlementModel =
  (mongoose.models.SplitSettlement as mongoose.Model<ISplitSettlement>) ||
  mongoose.model<ISplitSettlement>("SplitSettlement", splitSettlementSchema);
