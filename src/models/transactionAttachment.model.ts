import mongoose, { Document, Schema, Types } from "mongoose";

export interface ITransactionAttachment extends Document {
  transactionId: Types.ObjectId;
  userId: Types.ObjectId;
  storageUri: string;
  mimeType: string;
  createdAt: Date;
  updatedAt: Date;
}

const transactionAttachmentSchema = new Schema<ITransactionAttachment>(
  {
    transactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    storageUri: { type: String, required: true, trim: true },
    mimeType: {
      type: String,
      default: "image/jpeg",
      trim: true,
      maxlength: 64,
    },
  },
  {
    collection: "transaction_attachments",
    timestamps: true,
    versionKey: false,
  },
);

export const TransactionAttachmentModel =
  (mongoose.models
    .TransactionAttachment as mongoose.Model<ITransactionAttachment>) ||
  mongoose.model<ITransactionAttachment>(
    "TransactionAttachment",
    transactionAttachmentSchema,
  );
