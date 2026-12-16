import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { getCorrelationId } from "../utils/helpers/request.helpers";

const SENSITIVE_KEY_PATTERN =
  /^(password|passwd|secret|token|accessToken|refreshToken|access_token|refresh_token|privateKey|private_key|apiKey|api_key|apiSecret|api_secret|authorization|cookie|set-cookie|mongoUri|MONGO_URI|redisUrl|REDIS_URL|cloudinaryUrl|CLOUDINARY_URL)$/i;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;

  if (typeof value === "string") {
    return value.replace(
      /([a-zA-Z0-9+.-]+:\/\/[^:\s/]+:)([^@\s]+)(@)/g,
      "$1[REDACTED]$3",
    );
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveData(value.message, depth + 1),
      ...(process.env.NODE_ENV !== "production" && value.stack
        ? { stack: value.stack }
        : {}),
    };
  }

  if (typeof value === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        sanitized[k] = "[REDACTED]";
      } else {
        sanitized[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return sanitized;
  }

  return value;
}

const isTest = process.env.NODE_ENV === "test";

const transports: winston.transport[] = [
  new winston.transports.Console({
    silent: isTest,
  }),
];

if (!isTest) {
  transports.push(
    new DailyRotateFile({
      filename: "logs/%DATE%-app.log",
      datePattern: "YYYY-MM-DD",
      maxSize: "20m",
      maxFiles: "14d",
    }),
  );
}

const logger = winston.createLogger({
  level: process.env.NODE_ENV === "production" ? "info" : "debug",
  format: winston.format.combine(
    winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    winston.format.printf(({ level, message, timestamp, ...data }) => {
      const output = {
        level,
        message: redactSensitiveData(message),
        timestamp,
        correlationId: getCorrelationId(),
        data: redactSensitiveData(data),
      };
      return JSON.stringify(output);
    }),
  ),
  transports,
});

export default logger;
