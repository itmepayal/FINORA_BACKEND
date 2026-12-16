import mongoose, { Document, Schema, Types } from "mongoose";

export type OutboxDeliveryStatus =
  | "pending"
  | "sent"
  | "failed"
  | "dead"
  | "expired";

export interface INotificationOutbox extends Document {
  userId: Types.ObjectId;
  notificationId?: Types.ObjectId | null;
  idempotencyKey?: string | null;
  category: string;
  title: string;
  body: string;
  data: Record<string, string>;
  status: OutboxDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lastError?: string | null;
  sentAt?: Date | null;
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationOutboxSchema = new Schema<INotificationOutbox>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    notificationId: {
      type: Schema.Types.ObjectId,
      ref: "AppNotification",
      default: null,
    },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 192,
    },
    category: {
      type: String,
      default: "general",
      trim: true,
      maxlength: 40,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 500 },
    data: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ["pending", "sent", "failed", "dead", "expired"],
      default: "pending",
    },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 5, min: 1 },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: null, maxlength: 500 },
    sentAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: "notification_outbox",
    timestamps: true,
    versionKey: false,
  },
);

notificationOutboxSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uq_notif_outbox_idempotency",
  },
);
notificationOutboxSchema.index(
  { status: 1, nextAttemptAt: 1 },
  { name: "idx_notif_outbox_status_next" },
);

export const NotificationOutboxModel =
  (mongoose.models.NotificationOutbox as mongoose.Model<INotificationOutbox>) ||
  mongoose.model<INotificationOutbox>(
    "NotificationOutbox",
    notificationOutboxSchema,
  );
