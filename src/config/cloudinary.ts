import { v2 as cloudinary, UploadApiResponse } from "cloudinary";
import multer, { FileFilterCallback } from "multer";
import { Request } from "express";
import { env } from "./env";
import logger from "./logger.config";

cloudinary.config({
  cloud_name: env.cloudinary.cloudName,
  api_key: env.cloudinary.apiKey,
  api_secret: env.cloudinary.apiSecret,
  secure: true,
});

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
]);

export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export interface CloudinaryStatus {
  configured: boolean;
  cloudName: string;
  verified?: boolean;
  error?: string;
}

export async function verifyCloudinaryConnection(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const res = await cloudinary.api.ping();
    return { ok: res?.status === "ok" };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Cloudinary ping failed";
    logger.warn("Cloudinary connectivity verification failed", {
      error: message,
    });
    return { ok: false, error: message };
  }
}

export function getCloudinaryStatus(): CloudinaryStatus {
  return {
    configured: Boolean(
      env.cloudinary.cloudName &&
      env.cloudinary.apiKey &&
      env.cloudinary.apiSecret,
    ),
    cloudName: env.cloudinary.cloudName,
  };
}

export interface UploadImageOptions {
  folder: "finora/profiles" | "finora/receipts" | "finora/general";
  publicId?: string;
  overwrite?: boolean;
}

export function uploadImageBuffer(
  buffer: Buffer,
  options: UploadImageOptions,
): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: options.folder,
        public_id: options.publicId,
        overwrite: options.overwrite ?? true,
        resource_type: "image",
      },
      (error, result) => {
        if (error || !result) {
          return reject(
            error || new Error("Cloudinary upload returned empty result"),
          );
        }
        resolve(result);
      },
    );

    uploadStream.end(buffer);
  });
}

export async function deleteCloudinaryResource(
  publicId: string,
): Promise<{ result: string }> {
  const res = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
  });
  return res as { result: string };
}

export function createImageUploadMiddleware(
  maxSizeBytes = MAX_IMAGE_FILE_SIZE_BYTES,
) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxSizeBytes,
      files: 1,
    },
    fileFilter: (
      _req: Request,
      file: Express.Multer.File,
      cb: FileFilterCallback,
    ) => {
      if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase())) {
        const err = new Error(
          `Unsupported file type: ${file.mimetype}. Allowed types: JPEG, PNG, WebP, HEIC`,
        ) as Error & { code?: string };
        err.code = "INVALID_FILE_TYPE";
        return cb(err);
      }
      cb(null, true);
    },
  });
}

export { cloudinary };
