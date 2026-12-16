import mongoose, { Document, Schema, Types } from "mongoose";

export type ConsentStatus = "PENDING" | "ACTIVE" | "REJECTED" | "REVOKED" | "EXPIRED";

export interface IConsentRecord extends Document {
  userId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  consentHandle: string;
  consentId?: string | null;
  status: ConsentStatus;
  fiTypes: string[];
  dateRange: {
    from: Date;
    to: Date;
  };
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const consentRecordSchema = new Schema<IConsentRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "FinancialAccount", default: null },
    consentHandle: { type: String, required: true, trim: true, maxlength: 128 },
    consentId: { type: String, default: null, trim: true, maxlength: 128 },
    status: {
      type: String,
      enum: ["PENDING", "ACTIVE", "REJECTED", "REVOKED", "EXPIRED"],
      default: "PENDING",
    },
    fiTypes: { type: [String], default: ["DEPOSIT"] },
    dateRange: {
      from: { type: Date, required: true },
      to: { type: Date, required: true },
    },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: "consent_records",
    timestamps: true,
    versionKey: false,
  },
);

consentRecordSchema.index({ userId: 1, status: 1 }, { name: "idx_consent_user_status" });
consentRecordSchema.index({ consentHandle: 1 }, { unique: true, name: "uq_consent_handle" });

export const ConsentRecordModel =
  (mongoose.models.ConsentRecord as mongoose.Model<IConsentRecord>) ||
  mongoose.model<IConsentRecord>("ConsentRecord", consentRecordSchema);
