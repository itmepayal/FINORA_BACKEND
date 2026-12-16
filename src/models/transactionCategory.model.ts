import mongoose, { Document, Schema, Types } from "mongoose";

export type TransactionCategoryKind = "expense" | "income" | "transfer" | "all";

export interface ITransactionCategory extends Document {
  userId?: Types.ObjectId | null;
  name: string;
  icon: string;
  kind: TransactionCategoryKind;
  createdAt: Date;
  updatedAt: Date;
}

const transactionCategorySchema = new Schema<ITransactionCategory>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    icon: { type: String, default: "circle-help", trim: true, maxlength: 40 },
    kind: {
      type: String,
      enum: ["expense", "income", "transfer", "all"],
      default: "expense",
    },
  },
  {
    collection: "transaction_categories",
    timestamps: true,
    versionKey: false,
  },
);

transactionCategorySchema.index(
  { userId: 1, name: 1 },
  { unique: true, name: "uq_category_user_name" },
);

export const TransactionCategoryModel =
  (mongoose.models
    .TransactionCategory as mongoose.Model<ITransactionCategory>) ||
  mongoose.model<ITransactionCategory>(
    "TransactionCategory",
    transactionCategorySchema,
  );
