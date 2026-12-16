import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { MulterError } from "multer";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import logger from "../config/logger.config";
import { env } from "../config/env";
import { AppError } from "../utils/errors/app.error";
import { getCorrelationId } from "../utils/helpers/request.helpers";

interface NormalizedError {
  statusCode: number;
  message: string;
  code: string;
  details: unknown[];
  isOperational: boolean;
}

function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      code: err.code,
      details: Array.isArray(err.details)
        ? err.details
        : err.details
          ? [err.details]
          : [],
      isOperational: err.isOperational,
    };
  }

  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      details: err.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
      isOperational: true,
    };
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return {
      statusCode: 400,
      message: "Database validation failed",
      code: "VALIDATION_ERROR",
      details: Object.values(err.errors).map((e) => ({
        field: e.path,
        message: e.message,
      })),
      isOperational: true,
    };
  }

  if (err instanceof mongoose.Error.CastError) {
    return {
      statusCode: 400,
      message: `Invalid value for field '${err.path}'`,
      code: "INVALID_ID",
      details: [{ field: err.path, message: "Invalid identifier format" }],
      isOperational: true,
    };
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === 11000
  ) {
    const keyValue =
      (err as { keyValue?: Record<string, unknown> }).keyValue || {};
    const fields = Object.keys(keyValue);
    return {
      statusCode: 409,
      message:
        fields.length > 0
          ? `Duplicate value for ${fields.join(", ")}`
          : "Duplicate resource",
      code: "CONFLICT",
      details: fields.map((f) => ({ field: f, message: "Already exists" })),
      isOperational: true,
    };
  }

  if (err instanceof jwt.TokenExpiredError) {
    return {
      statusCode: 401,
      message: "Authentication token has expired",
      code: "TOKEN_EXPIRED",
      details: [],
      isOperational: true,
    };
  }

  if (
    err instanceof jwt.JsonWebTokenError ||
    err instanceof jwt.NotBeforeError
  ) {
    return {
      statusCode: 401,
      message: "Invalid authentication token",
      code: "INVALID_TOKEN",
      details: [],
      isOperational: true,
    };
  }

  if (err instanceof MulterError) {
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "Uploaded file exceeds maximum allowed size"
        : err.message;
    return {
      statusCode: 400,
      message,
      code: "FILE_UPLOAD_ERROR",
      details: [{ field: err.field, message }],
      isOperational: true,
    };
  }

  if (
    err instanceof Error &&
    "code" in err &&
    (err as { code?: string }).code === "INVALID_FILE_TYPE"
  ) {
    return {
      statusCode: 400,
      message: err.message,
      code: "INVALID_FILE_TYPE",
      details: [],
      isOperational: true,
    };
  }

  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400 &&
    "body" in err
  ) {
    return {
      statusCode: 400,
      message: "Malformed JSON request payload",
      code: "INVALID_JSON",
      details: [],
      isOperational: true,
    };
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: string }).type === "entity.too.large"
  ) {
    return {
      statusCode: 413,
      message: "Request payload too large",
      code: "PAYLOAD_TOO_LARGE",
      details: [],
      isOperational: true,
    };
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    typeof (err as { code?: unknown }).code === "string" &&
    (err as { code: string }).code.startsWith("auth/")
  ) {
    const fbCode = (err as { code: string }).code;
    let message = "Firebase authentication failed";
    let code = fbCode.toUpperCase().replace(/[^A-Z0-9]+/g, "_");

    if (fbCode === "auth/id-token-expired") {
      message = "Firebase ID token has expired";
      code = "TOKEN_EXPIRED";
    } else if (fbCode === "auth/id-token-revoked") {
      message = "Firebase ID token has been revoked";
      code = "TOKEN_REVOKED";
    }

    return {
      statusCode: 401,
      message,
      code,
      details: [],
      isOperational: true,
    };
  }

  if (
    err instanceof Error &&
    (err.name === "ReplyError" ||
      err.name === "MaxRetriesPerRequestError" ||
      err.name === "ConnectionTimeoutError" ||
      err.name === "AbortError")
  ) {
    return {
      statusCode: 503,
      message: "Cache service temporarily unavailable",
      code: "REDIS_UNAVAILABLE",
      details: [],
      isOperational: true,
    };
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "http_code" in err &&
    typeof (err as { http_code?: unknown }).http_code === "number"
  ) {
    const httpCode = (err as { http_code: number }).http_code;
    return {
      statusCode: httpCode >= 400 && httpCode < 500 ? httpCode : 502,
      message: "Media storage operation failed",
      code: "CLOUDINARY_ERROR",
      details: [],
      isOperational: true,
    };
  }

  return {
    statusCode: 500,
    message: env.isProduction
      ? "Internal Server Error"
      : err instanceof Error
        ? err.message
        : "Internal Server Error",
    code: "INTERNAL_SERVER_ERROR",
    details: [],
    isOperational: false,
  };
}

export const globalErrorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const normalized = normalizeError(err);
  const requestId =
    (typeof req.headers["x-correlation-id"] === "string" &&
      req.headers["x-correlation-id"]) ||
    getCorrelationId();

  const logMeta = {
    statusCode: normalized.statusCode,
    code: normalized.code,
    method: req.method,
    path: req.originalUrl,
    requestId,
    isOperational: normalized.isOperational,
    error: err instanceof Error ? err.message : String(err),
  };

  if (normalized.statusCode >= 500) {
    logger.error("Unhandled server error", logMeta);
  } else {
    logger.warn("Request error", logMeta);
  }

  res.status(normalized.statusCode).json({
    success: false,
    message: normalized.message,
    error: {
      code: normalized.code,
      details: normalized.details,
    },
    requestId,
  });
};

export const appErrorHandler = globalErrorHandler;
export const genericErrorHandler = globalErrorHandler;
