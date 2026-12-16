import mongoose from "mongoose";
import { env } from "./env";
import logger from "./logger.config";

export interface DatabaseStatus {
  status: "connected" | "connecting" | "disconnected" | "error";
  readyState: number;
  dbName: string;
  error?: string;
}

let connectionPromise: Promise<typeof mongoose> | null = null;
let listenersRegistered = false;
let lastError: string | undefined;

function registerConnectionListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on("connected", () => {
    lastError = undefined;
    logger.info("MongoDB connected", {
      dbName: mongoose.connection.name || env.mongo.dbName,
    });
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB disconnected");
  });

  mongoose.connection.on("reconnected", () => {
    lastError = undefined;
    logger.info("MongoDB reconnected");
  });

  mongoose.connection.on("error", (err: Error) => {
    lastError = err.message;
    logger.error("MongoDB connection error", { error: err.message });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ConnectDatabaseOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  serverSelectionTimeoutMS?: number;
}

export async function connectDatabase(
  options: ConnectDatabaseOptions = {},
): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  registerConnectionListeners();

  const maxRetries = options.maxRetries ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 8000;
  const serverSelectionTimeoutMS = options.serverSelectionTimeoutMS ?? 5000;

  connectionPromise = (async () => {
    let attempt = 0;

    while (true) {
      attempt += 1;
      try {
        await mongoose.connect(env.mongo.uri, {
          dbName: env.mongo.dbName,
          serverSelectionTimeoutMS,
          socketTimeoutMS: 45000,
          maxPoolSize: 10,
          minPoolSize: 1,
        });
        lastError = undefined;
        return mongoose;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown MongoDB error";
        lastError = message;

        if (attempt >= maxRetries) {
          logger.error("MongoDB connection failed after max retries", {
            attempt,
            maxRetries,
            error: message,
          });
          throw err;
        }

        const delayMs = Math.min(
          baseDelayMs * Math.pow(2, attempt - 1),
          maxDelayMs,
        );
        logger.warn("MongoDB connection attempt failed, retrying", {
          attempt,
          maxRetries,
          retryInMs: delayMs,
          error: message,
        });
        await sleep(delayMs);
      }
    }
  })();

  try {
    return await connectionPromise;
  } finally {
    connectionPromise = null;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.disconnect();
  logger.info("MongoDB connection closed gracefully");
}

export function getDatabaseStatus(): DatabaseStatus {
  const state = mongoose.connection.readyState;
  const statusMap: Record<number, DatabaseStatus["status"]> = {
    0: lastError ? "error" : "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnected",
  };

  return {
    status: statusMap[state] ?? "disconnected",
    readyState: state,
    dbName: mongoose.connection.name || env.mongo.dbName,
    ...(lastError && state !== 1 ? { error: lastError } : {}),
  };
}
