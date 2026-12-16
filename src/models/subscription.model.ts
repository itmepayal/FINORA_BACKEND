import mongoose, { Document, Schema, Types } from "mongoose";

export type SubscriptionStatus = "free" | "pending" | "active" | "expired";

export interface ISubscription extends Document {
  userId: Types.ObjectId;
  productId: string;
  status: SubscriptionStatus;
  verified: boolean;
  willRenew: boolean;
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    productId: { type: String, required: true, trim: true, maxlength: 80 },
    status: {
      type: String,
      enum: ["free", "pending", "active", "expired"],
      required: true,
    },
    verified: { type: Boolean, default: false },
    willRenew: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: "subscriptions",
    timestamps: true,
    versionKey: false,
  },
);

export const SubscriptionModel =
  (mongoose.models.Subscription as mongoose.Model<ISubscription>) ||
  mongoose.model<ISubscription>("Subscription", subscriptionSchema);
