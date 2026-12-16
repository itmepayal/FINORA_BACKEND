import mongoose, { Document, Schema, Types } from "mongoose";

export interface IAuditLog extends Document {
  userId: Types.ObjectId;
  action: string;
  resourceType: "account" | "transfer" | "liability" | "verification" | "budget" | "goal" | "bill";
  resourceId?: string | null;
  providerRef?: string | null;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    resourceType: {
      type: String,
      enum: ["account", "transfer", "liability", "verification", "budget", "goal", "bill"],
      required: true,
    },
    resourceId: { type: String, default: null, trim: true, maxlength: 128 },
    providerRef: { type: String, default: null, trim: true, maxlength: 128 },
  },
  {
    collection: "audit_logs",
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

auditLogSchema.index({ userId: 1, createdAt: -1 }, { name: "idx_audit_user_created" });

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<IAuditLog>) ||
  mongoose.model<IAuditLog>("AuditLog", auditLogSchema);
