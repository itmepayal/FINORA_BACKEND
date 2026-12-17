import mongoose, { Document, Schema, Types } from "mongoose";

export type SupportedLanguage = "en" | "hi";

export interface IUserPreferences extends Document {
  userId: Types.ObjectId;
  notifications: boolean;
  upiTracking: boolean;
  appLock: boolean;
  hideBalance: boolean;
  cloudBackup: boolean;
  currency: string;
  language: SupportedLanguage;
  minBuffer?: number | null;
  minBufferPaise?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const userPreferencesSchema = new Schema<IUserPreferences>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    notifications: { type: Boolean, default: false },
    upiTracking: { type: Boolean, default: false },
    appLock: { type: Boolean, default: false },
    hideBalance: { type: Boolean, default: false },
    cloudBackup: { type: Boolean, default: false },
    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    language: {
      type: String,
      enum: ["en", "hi"],
      default: "en",
    },
    minBuffer: {
      type: Number,
      default: null,
      min: [0, "minBuffer cannot be negative"],
    },
    minBufferPaise: {
      type: Number,
      default: null,
      min: [0, "minBufferPaise cannot be negative"],
    },
  },
  {
    collection: "user_preferences",
    timestamps: true,
    versionKey: false,
  },
);

export const UserPreferencesModel =
  (mongoose.models.UserPreferences as mongoose.Model<IUserPreferences>) ||
  mongoose.model<IUserPreferences>("UserPreferences", userPreferencesSchema);
