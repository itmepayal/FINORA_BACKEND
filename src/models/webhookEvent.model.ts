import mongoose, { Document, Schema } from "mongoose";

export interface IWebhookEvent extends Document {
  eventId: string;
  type: string;
  processedAt: Date;
}

const webhookEventSchema = new Schema<IWebhookEvent>(
  {
    eventId: { type: String, required: true, trim: true, maxlength: 192 },
    type: { type: String, required: true, trim: true, maxlength: 128 },
    processedAt: { type: Date, required: true, default: Date.now },
  },
  {
    collection: "webhook_events",
    timestamps: false,
    versionKey: false,
  },
);

webhookEventSchema.index({ eventId: 1 }, { unique: true, name: "uq_webhook_event_id" });

export const WebhookEventModel =
  (mongoose.models.WebhookEvent as mongoose.Model<IWebhookEvent>) ||
  mongoose.model<IWebhookEvent>("WebhookEvent", webhookEventSchema);
