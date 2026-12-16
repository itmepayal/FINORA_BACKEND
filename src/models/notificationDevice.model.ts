import mongoose, { Document, Schema, Types } from "mongoose";

export type PushTokenProvider = "fcm" | "expo";
export type DevicePlatform = "android" | "ios" | "web";

export interface INotificationDevice extends Document {
  userId: Types.ObjectId;
  deviceId: string;
  pushToken: string;
  provider: PushTokenProvider;
  platform: DevicePlatform;
  appVersion?: string | null;
  isActive: boolean;
  lastActiveAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const notificationDeviceSchema = new Schema<INotificationDevice>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    deviceId: { type: String, required: true, trim: true, maxlength: 128 },
    pushToken: { type: String, required: true, trim: true, maxlength: 512 },
    provider: {
      type: String,
      enum: ["fcm", "expo"],
      required: true,
      default: "fcm",
    },
    platform: {
      type: String,
      enum: ["android", "ios", "web"],
      required: true,
      default: "android",
    },
    appVersion: { type: String, default: null, trim: true, maxlength: 32 },
    isActive: { type: Boolean, default: true },
    lastActiveAt: { type: Date, default: Date.now },
  },
  {
    collection: "notification_devices",
    timestamps: true,
    versionKey: false,
  },
);

notificationDeviceSchema.index(
  { userId: 1, deviceId: 1 },
  { unique: true, name: "uq_notif_device_user_device" },
);
notificationDeviceSchema.index(
  { userId: 1, isActive: 1 },
  { name: "idx_notif_device_user_active" },
);

export const NotificationDeviceModel =
  (mongoose.models.NotificationDevice as mongoose.Model<INotificationDevice>) ||
  mongoose.model<INotificationDevice>(
    "NotificationDevice",
    notificationDeviceSchema,
  );
