import mongoose, { Document, Schema, Types } from "mongoose";

export interface IUserSession extends Document {
  userId: Types.ObjectId;
  tokenHash: string;
  deviceId?: string | null;
  expiresAt: Date;
  revokedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSessionSchema = new Schema<IUserSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 64,
      maxlength: 64,
    },
    deviceId: { type: String, default: null, trim: true, maxlength: 128 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  {
    collection: "user_sessions",
    timestamps: true,
    versionKey: false,
  },
);

userSessionSchema.index(
  { userId: 1, expiresAt: 1 },
  {
    partialFilterExpression: { revokedAt: null },
    name: "idx_sessions_user_active",
  },
);

export const UserSessionModel =
  (mongoose.models.UserSession as mongoose.Model<IUserSession>) ||
  mongoose.model<IUserSession>("UserSession", userSessionSchema);
