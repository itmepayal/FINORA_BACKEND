import mongoose, { Document, Schema, Types } from "mongoose";

export interface ICloudSyncState extends Document {
  userId: Types.ObjectId;
  deviceId: string;
  lastSyncedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const cloudSyncStateSchema = new Schema<ICloudSyncState>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    deviceId: { type: String, required: true, trim: true, maxlength: 128 },
    lastSyncedAt: { type: Date, default: null },
  },
  {
    collection: "cloud_sync_state",
    timestamps: true,
    versionKey: false,
  },
);

cloudSyncStateSchema.index(
  { userId: 1, deviceId: 1 },
  { unique: true, name: "uq_sync_user_device" },
);

export const CloudSyncStateModel =
  (mongoose.models.CloudSyncState as mongoose.Model<ICloudSyncState>) ||
  mongoose.model<ICloudSyncState>("CloudSyncState", cloudSyncStateSchema);
