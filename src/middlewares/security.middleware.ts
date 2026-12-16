import cors, { CorsOptions } from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import {
  ForbiddenError,
  TooManyRequestsError,
} from "../utils/errors/app.error";

const DEV_ALLOWED_ORIGIN_PATTERNS = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^http:\/\/10\.0\.2\.2:\d+$/,
  /^http:\/\/192\.168\.\d+\.\d+:\d+$/,
  /^exp:\/\/.+$/,
];

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;

  if (env.corsOrigins.includes(origin)) {
    return true;
  }

  if (env.isDevelopment || env.isTest) {
    return DEV_ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
  }

  return false;
}

export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(
      new ForbiddenError("CORS origin not allowed", "CORS_ORIGIN_FORBIDDEN"),
    );
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Request-Id",
    "X-Correlation-Id",
  ],
  exposedHeaders: ["X-Request-Id"],
  maxAge: 86400,
};

export const helmetMiddleware = helmet({
  contentSecurityPolicy: env.isProduction ? undefined : false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
});

export const corsMiddleware = cors(corsOptions);

export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProduction ? 100 : 500,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new TooManyRequestsError());
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProduction ? 20 : 100,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new TooManyRequestsError(
        "Too many authentication attempts, please try again later",
      ),
    );
  },
});

function sanitizeObjectInPlace(obj: unknown): void {
  if (!obj || typeof obj !== "object") return;

  if (Array.isArray(obj)) {
    for (const item of obj) {
      sanitizeObjectInPlace(item);
    }
    return;
  }

  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (
      key.startsWith("$") ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    ) {
      delete record[key];
      continue;
    }
    sanitizeObjectInPlace(record[key]);
  }
}

export const sanitizeNoSqlPayload = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  sanitizeObjectInPlace(req.body);
  sanitizeObjectInPlace(req.params);
  sanitizeObjectInPlace(req.query);
  next();
};
