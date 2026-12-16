import mongoose, { Document, Schema, Types } from "mongoose";

export type VerificationLogType = "reverse_penny_drop" | "aa_consent" | "penny_drop" | "upi_vpa";
export type VerificationLogStatus = "initiated" | "pending" | "verified" | "failed" | "expired";

export interface IVerificationLog extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  verificationId: string;
  type: VerificationLogType;
  status: VerificationLogStatus;
  providerRef?: string | null;
  createdAt: Date;
}

const verificationLogSchema = new Schema<IVerificationLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "FinancialAccount", default: null },
    verificationId: { type: String, required: true, trim: true, maxlength: 128 },
    type: {
      type: String,
      enum: ["reverse_penny_drop", "aa_consent", "penny_drop", "upi_vpa"],
      required: true,
    },
    status: {
      type: String,
      enum: ["initiated", "pending", "verified", "failed", "expired"],
      required: true,
    },
    providerRef: { type: String, default: null, trim: true, maxlength: 128 },
  },
  {
    collection: "verification_logs",
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

verificationLogSchema.index({ userId: 1, createdAt: -1 }, { name: "idx_verif_user_created" });
verificationLogSchema.index({ verificationId: 1 }, { unique: true, name: "uq_verif_id" });

export const VerificationLogModel =
  (mongoose.models.VerificationLog as mongoose.Model<IVerificationLog>) ||
  mongoose.model<IVerificationLog>("VerificationLog", verificationLogSchema);
