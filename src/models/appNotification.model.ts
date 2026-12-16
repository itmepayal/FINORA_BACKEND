import mongoose, { Document, Schema, Types } from "mongoose";

export interface IAppNotification extends Document {
  userId: Types.ObjectId;
  title: string;
  body: string;
  route?: string | null;
  readAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const appNotificationSchema = new Schema<IAppNotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true },
    route: { type: String, default: null, trim: true, maxlength: 120 },
    readAt: { type: Date, default: null },
  },
  {
    collection: "app_notifications",
    timestamps: true,
    versionKey: false,
  },
);

appNotificationSchema.index(
  { userId: 1, readAt: 1, createdAt: -1 },
  { name: "idx_notif_user_unread_created" },
);

export const AppNotificationModel =
  (mongoose.models.AppNotification as mongoose.Model<IAppNotification>) ||
  mongoose.model<IAppNotification>("AppNotification", appNotificationSchema);
