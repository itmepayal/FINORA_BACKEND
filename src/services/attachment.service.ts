import { Types } from "mongoose";
import {
  deleteCloudinaryResource,
  getCloudinaryStatus,
  uploadImageBuffer,
} from "../config/cloudinary";
import { TransactionAttachmentModel, TransactionModel } from "../models";
import { ApiError } from "../utils/ApiError";
import { ListAttachmentsQuery } from "../validators/attachment.validator";

function extractCloudinaryPublicId(storageUri: string): string | null {
  try {
    const marker = "/upload/";
    const idx = storageUri.indexOf(marker);
    if (idx === -1) return null;
    let rest = storageUri.slice(idx + marker.length);
    rest = rest.replace(/^v\d+\//, "");
    const dotIdx = rest.lastIndexOf(".");
    return dotIdx > 0 ? rest.slice(0, dotIdx) : rest;
  } catch {
    return null;
  }
}

export async function listAttachments(
  userId: string,
  query: ListAttachmentsQuery,
) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {
    userId: new Types.ObjectId(userId),
  };
  if (query.transactionId) {
    filter.transactionId = new Types.ObjectId(query.transactionId);
  }

  const [items, total] = await Promise.all([
    TransactionAttachmentModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    TransactionAttachmentModel.countDocuments(filter).exec(),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getAttachmentById(userId: string, attachmentId: string) {
  const attachment = await TransactionAttachmentModel.findOne({
    _id: new Types.ObjectId(attachmentId),
    userId: new Types.ObjectId(userId),
  })
    .lean()
    .exec();

  if (!attachment) {
    throw ApiError.notFound("Attachment not found", "ATTACHMENT_NOT_FOUND");
  }

  return { attachment };
}

export async function uploadTransactionAttachment(
  userId: string,
  transactionId: string,
  file?: Express.Multer.File,
) {
  if (!file || !file.buffer) {
    throw new ApiError(400, "Receipt image file is required", "FILE_REQUIRED");
  }

  const userObjId = new Types.ObjectId(userId);
  const txObjId = new Types.ObjectId(transactionId);

  const transaction = await TransactionModel.findOne({
    _id: txObjId,
    userId: userObjId,
    deletedAt: null,
  })
    .select("_id")
    .lean()
    .exec();

  if (!transaction) {
    throw ApiError.notFound("Transaction not found", "TRANSACTION_NOT_FOUND");
  }

  const cloudinaryStatus = getCloudinaryStatus();
  if (!cloudinaryStatus.configured) {
    throw new ApiError(
      503,
      "Cloudinary media storage is not configured",
      "MEDIA_STORAGE_UNAVAILABLE",
    );
  }

  const uploaded = await uploadImageBuffer(file.buffer, {
    folder: "finora/receipts",
    overwrite: false,
  });

  const attachment = await TransactionAttachmentModel.create({
    transactionId: txObjId,
    userId: userObjId,
    storageUri: uploaded.secure_url,
    mimeType: file.mimetype || "image/jpeg",
  });

  return { attachment };
}

export async function deleteAttachment(userId: string, attachmentId: string) {
  const deleted = await TransactionAttachmentModel.findOneAndDelete({
    _id: new Types.ObjectId(attachmentId),
    userId: new Types.ObjectId(userId),
  })
    .lean()
    .exec();

  if (!deleted) {
    throw ApiError.notFound("Attachment not found", "ATTACHMENT_NOT_FOUND");
  }

  const publicId = extractCloudinaryPublicId(deleted.storageUri);
  if (publicId) {
    await deleteCloudinaryResource(publicId).catch(() => {});
  }

  return { deletedId: attachmentId };
}
