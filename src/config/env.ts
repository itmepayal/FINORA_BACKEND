import crypto from "crypto";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

export function loadDotenvOnce(): void {
  if (envLoaded) return;
  dotenv.config();
  envLoaded = true;
}

loadDotenvOnce();

const WEAK_SECRETS = new Set([
  "secret",
  "changeme",
  "default",
  "password",
  "123456",
  "jwt_secret",
  "access_secret",
  "refresh_secret",
  "replace-with-strong-64-byte-hex-secret",
  "replace-with-different-strong-64-byte-hex-secret",
]);

function normalizeCloudinaryUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  let trimmed = raw.trim();
  if (trimmed.startsWith("CLOUDINARY_URL=")) {
    trimmed = trimmed.slice("CLOUDINARY_URL=".length).trim();
  }
  return trimmed || undefined;
}

function parseCloudinaryUrl(urlStr: string): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} | null {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "cloudinary:") return null;
    const cloudName = parsed.hostname;
    const apiKey = decodeURIComponent(parsed.username);
    const apiSecret = decodeURIComponent(parsed.password);
    if (!cloudName || !apiKey || !apiSecret) return null;
    return { cloudName, apiKey, apiSecret };
  } catch {
    return null;
  }
}

export function normalizeFirebasePrivateKey(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\\n/g, "\n");
}

const rawEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  APP_NAME: z.string().trim().min(1).default("finora-backend"),
  CORS_ORIGINS: z.string().optional(),

  MONGO_URI: z.string().trim().optional(),
  MONGODB_URI: z.string().trim().optional(),
  MONGODB_DB_NAME: z.string().trim().min(1).default("finora"),

  REDIS_URL: z.string().trim().optional(),
  REDISHOST: z.string().trim().optional(),
  REDIS_HOST: z.string().trim().optional(),
  REDISPORT: z.coerce.number().int().min(1).max(65535).optional(),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  REDISUSER: z.string().trim().optional(),
  REDIS_USERNAME: z.string().trim().optional(),
  REDISPASSWORD: z.string().trim().optional(),
  REDIS_PASSWORD: z.string().trim().optional(),
  REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
  REDIS_KEY_PREFIX: z.string().trim().default("finora:"),

  CLOUDINARY_URL: z.string().trim().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
  CLOUDINARY_API_KEY: z.string().trim().optional(),
  CLOUDINARY_API_SECRET: z.string().trim().optional(),

  ACCESS_TOKEN_SECRET: z.string().trim().optional(),
  JWT_ACCESS_SECRET: z.string().trim().optional(),
  ACCESS_TOKEN_EXPIRES_IN: z.string().trim().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().trim().optional(),
  REFRESH_TOKEN_SECRET: z.string().trim().optional(),
  JWT_REFRESH_SECRET: z.string().trim().optional(),
  REFRESH_TOKEN_EXPIRES_IN: z.string().trim().optional(),
  JWT_REFRESH_EXPIRES_IN: z.string().trim().optional(),

  FIREBASE_PROJECT_ID: z
    .string()
    .trim()
    .min(1, "FIREBASE_PROJECT_ID is required"),
  FIREBASE_CLIENT_EMAIL: z
    .string()
    .trim()
    .email("FIREBASE_CLIENT_EMAIL must be a valid email address"),
  FIREBASE_PRIVATE_KEY: z.string().min(1, "FIREBASE_PRIVATE_KEY is required"),

  CASHFREE_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  CASHFREE_CLIENT_ID: z.string().trim().optional(),
  CASHFREE_CLIENT_SECRET: z.string().trim().optional(),
  CASHFREE_API_VERSION: z.string().trim().default("2024-12-01"),
});

export interface ValidatedEnv {
  nodeEnv: "development" | "test" | "production";
  isDevelopment: boolean;
  isProduction: boolean;
  isTest: boolean;
  port: number;
  appName: string;
  corsOrigins: string[];
  mongo: {
    uri: string;
    dbName: string;
  };
  redis: {
    url?: string;
    host?: string;
    port: number;
    username?: string;
    password?: string;
    db: number;
    keyPrefix: string;
  };
  cloudinary: {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
    url: string;
  };
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessExpiresIn: string;
    refreshExpiresIn: string;
  };
  firebase: {
    projectId: string;
    clientEmail: string;
    privateKey: string;
  };
  cashfree: {
    env: "sandbox" | "production";
    clientId: string;
    clientSecret: string;
    apiVersion: string;
    baseUrl: string;
  };
}

export function validateEnv(
  source: Record<string, string | undefined> = process.env,
): ValidatedEnv {
  const parsed = rawEnvSchema.safeParse(source);
  const errors: string[] = [];

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".") || "env";
      errors.push(`${path}: ${issue.message}`);
    }
  }

  const data = parsed.success
    ? parsed.data
    : (source as unknown as z.infer<typeof rawEnvSchema>);

  const mongoUri = (data.MONGO_URI || data.MONGODB_URI || "").trim();
  if (!mongoUri) {
    errors.push("MONGO_URI (or MONGODB_URI) is required");
  } else if (!/^mongodb(\+srv)?:\/\/.+/.test(mongoUri)) {
    errors.push("MONGO_URI must start with mongodb:// or mongodb+srv://");
  }

  const redisUrl = data.REDIS_URL?.trim() || undefined;
  const redisHost =
    data.REDIS_HOST?.trim() || data.REDISHOST?.trim() || undefined;
  const redisPort = data.REDIS_PORT ?? data.REDISPORT ?? 6379;
  const redisUsername =
    data.REDIS_USERNAME?.trim() || data.REDISUSER?.trim() || undefined;
  const redisPassword =
    data.REDIS_PASSWORD?.trim() || data.REDISPASSWORD?.trim() || undefined;

  if (!redisUrl && !redisHost) {
    errors.push(
      "Redis configuration missing: provide REDIS_URL or REDISHOST/REDIS_HOST",
    );
  } else if (redisUrl) {
    try {
      const u = new URL(redisUrl);
      if (u.protocol !== "redis:" && u.protocol !== "rediss:") {
        errors.push("REDIS_URL must use redis:// or rediss:// protocol");
      }
    } catch {
      errors.push("REDIS_URL is not a valid URL");
    }
  }

  const normalizedCloudinaryUrl = normalizeCloudinaryUrl(data.CLOUDINARY_URL);
  let cloudName = data.CLOUDINARY_CLOUD_NAME?.trim() || "";
  let apiKey = data.CLOUDINARY_API_KEY?.trim() || "";
  let apiSecret = data.CLOUDINARY_API_SECRET?.trim() || "";

  if (normalizedCloudinaryUrl) {
    process.env.CLOUDINARY_URL = normalizedCloudinaryUrl;
    const parsedCloud = parseCloudinaryUrl(normalizedCloudinaryUrl);
    if (!parsedCloud) {
      errors.push(
        "CLOUDINARY_URL must match cloudinary://<api_key>:<api_secret>@<cloud_name>",
      );
    } else {
      cloudName = cloudName || parsedCloud.cloudName;
      apiKey = apiKey || parsedCloud.apiKey;
      apiSecret = apiSecret || parsedCloud.apiSecret;
    }
  }

  if (!cloudName || !apiKey || !apiSecret) {
    errors.push(
      "Cloudinary configuration incomplete: provide CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET",
    );
  }

  const accessSecret = (
    data.ACCESS_TOKEN_SECRET ||
    data.JWT_ACCESS_SECRET ||
    ""
  ).trim();
  const refreshSecret = (
    data.REFRESH_TOKEN_SECRET ||
    data.JWT_REFRESH_SECRET ||
    ""
  ).trim();
  const accessExpiresIn = (
    data.ACCESS_TOKEN_EXPIRES_IN ||
    data.JWT_ACCESS_EXPIRES_IN ||
    "15m"
  ).trim();
  const refreshExpiresIn = (
    data.REFRESH_TOKEN_EXPIRES_IN ||
    data.JWT_REFRESH_EXPIRES_IN ||
    "7d"
  ).trim();

  if (!accessSecret) {
    errors.push("ACCESS_TOKEN_SECRET (or JWT_ACCESS_SECRET) is required");
  } else if (
    accessSecret.length < 32 ||
    WEAK_SECRETS.has(accessSecret.toLowerCase())
  ) {
    errors.push(
      "ACCESS_TOKEN_SECRET must be a strong secret of at least 32 characters",
    );
  }

  if (!refreshSecret) {
    errors.push("REFRESH_TOKEN_SECRET (or JWT_REFRESH_SECRET) is required");
  } else if (
    refreshSecret.length < 32 ||
    WEAK_SECRETS.has(refreshSecret.toLowerCase())
  ) {
    errors.push(
      "REFRESH_TOKEN_SECRET must be a strong secret of at least 32 characters",
    );
  }

  if (accessSecret && refreshSecret && accessSecret === refreshSecret) {
    errors.push(
      "ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be distinct",
    );
  }

  const durationRegex = /^(\d+|\d+[smhdw])$/i;
  if (!durationRegex.test(accessExpiresIn)) {
    errors.push(
      "ACCESS_TOKEN_EXPIRES_IN must be a valid duration (e.g., 15m, 1h, 3600)",
    );
  }
  if (!durationRegex.test(refreshExpiresIn)) {
    errors.push(
      "REFRESH_TOKEN_EXPIRES_IN must be a valid duration (e.g., 7d, 24h)",
    );
  }

  const privateKey = data.FIREBASE_PRIVATE_KEY
    ? normalizeFirebasePrivateKey(data.FIREBASE_PRIVATE_KEY)
    : "";
  if (privateKey) {
    if (
      /placeholder|your[_-]?private[_-]?key|\.\.\./i.test(privateKey) ||
      privateKey.length < 200
    ) {
      errors.push(
        "FIREBASE_PRIVATE_KEY appears to be a placeholder or truncated key",
      );
    } else if (
      !privateKey.includes("-----BEGIN PRIVATE KEY-----") ||
      !privateKey.includes("-----END PRIVATE KEY-----")
    ) {
      errors.push(
        "FIREBASE_PRIVATE_KEY must include valid PEM header and footer",
      );
    } else {
      try {
        crypto.createPrivateKey(privateKey);
      } catch {
        errors.push(
          "FIREBASE_PRIVATE_KEY is not a valid PEM-encoded private key",
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Environment configuration validation failed:\n  - ${errors.join("\n  - ")}`,
    );
  }

  const nodeEnv = data.NODE_ENV || "development";
  const corsOrigins = (data.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    nodeEnv,
    isDevelopment: nodeEnv === "development",
    isProduction: nodeEnv === "production",
    isTest: nodeEnv === "test",
    port: Number(data.PORT) || 8000,
    appName: data.APP_NAME || "finora-backend",
    corsOrigins,
    mongo: {
      uri: mongoUri,
      dbName: data.MONGODB_DB_NAME || "finora",
    },
    redis: {
      url: redisUrl,
      host: redisHost,
      port: Number(redisPort) || 6379,
      username: redisUsername,
      password: redisPassword,
      db: Number(data.REDIS_DB) || 0,
      keyPrefix: data.REDIS_KEY_PREFIX || "finora:",
    },
    cloudinary: {
      cloudName,
      apiKey,
      apiSecret,
      url: `cloudinary://${apiKey}:${apiSecret}@${cloudName}`,
    },
    jwt: {
      accessSecret,
      refreshSecret,
      accessExpiresIn,
      refreshExpiresIn,
    },
    firebase: {
      projectId: data.FIREBASE_PROJECT_ID,
      clientEmail: data.FIREBASE_CLIENT_EMAIL,
      privateKey,
    },
    cashfree: {
      env: data.CASHFREE_ENV || "sandbox",
      clientId: data.CASHFREE_CLIENT_ID?.trim() || "",
      clientSecret: data.CASHFREE_CLIENT_SECRET?.trim() || "",
      apiVersion: data.CASHFREE_API_VERSION || "2024-12-01",
      baseUrl:
        data.CASHFREE_ENV === "production"
          ? "https://api.cashfree.com"
          : "https://sandbox.cashfree.com",
    },
  };
}

export const env: ValidatedEnv = validateEnv(process.env);
