import Redis, { RedisOptions } from "ioredis";
import { env } from "./env";
import logger from "./logger.config";

export interface RedisStatus {
  status: "ready" | "connecting" | "disconnected" | "error";
  mode: "url" | "params";
  error?: string;
}

let redisClient: Redis | null = null;
let lastRedisError: string | undefined;

function buildRedisOptions(): RedisOptions {
  return {
    lazyConnect: true,
    connectTimeout: 5000,
    commandTimeout: 3000,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    db: env.redis.db,
    retryStrategy(times: number) {
      if (times > 5) {
        return null;
      }
      const exponentialMs = Math.min(500 * Math.pow(2, times - 1), 10000);
      const jitterMs = Math.floor(Math.random() * 250);
      return exponentialMs + jitterMs;
    },
  };
}

export function getRedisClient(): Redis {
  if (redisClient && redisClient.status !== "end") return redisClient;
  if (redisClient && redisClient.status === "end") {
    redisClient = null;
  }

  const baseOptions = buildRedisOptions();

  if (env.redis.url) {
    redisClient = new Redis(env.redis.url, baseOptions);
  } else {
    redisClient = new Redis({
      ...baseOptions,
      host: env.redis.host,
      port: env.redis.port,
      username: env.redis.username,
      password: env.redis.password,
    });
  }

  redisClient.on("connect", () => {
    logger.info("Redis socket connected");
  });

  redisClient.on("ready", () => {
    lastRedisError = undefined;
    logger.info("Redis client ready");
  });

  redisClient.on("error", (err: Error) => {
    lastRedisError = err.message;
    logger.error("Redis client error", { error: err.message });
  });

  redisClient.on("close", () => {
    logger.warn("Redis connection closed");
  });

  redisClient.on("reconnecting", (delay: number) => {
    logger.warn("Redis reconnecting", { delayMs: delay });
  });

  return redisClient;
}

export async function connectRedis(): Promise<boolean> {
  const client = getRedisClient();

  if (client.status === "ready") {
    return true;
  }

  try {
    await client.connect();
    const pong = await client.ping();
    lastRedisError = undefined;
    return pong === "PONG";
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unknown Redis connection error";
    lastRedisError = message;
    logger.warn("Redis unavailable during startup", { error: message });
    return false;
  }
}

export async function pingRedis(): Promise<{
  ok: boolean;
  latencyMs?: number;
  error?: string;
}> {
  const client = getRedisClient();
  if (client.status !== "ready") {
    return {
      ok: false,
      error: lastRedisError || `Redis client status is ${client.status}`,
    };
  }

  const start = Date.now();
  try {
    const result = await client.ping();
    return {
      ok: result === "PONG",
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Redis ping failed";
    lastRedisError = message;
    return { ok: false, error: message };
  }
}

export async function disconnectRedis(): Promise<void> {
  if (!redisClient) return;
  try {
    if (redisClient.status === "ready" || redisClient.status === "connect") {
      await redisClient.quit();
    } else {
      redisClient.disconnect();
    }
    logger.info("Redis connection closed gracefully");
  } catch (err) {
    logger.warn("Error during Redis disconnect, forcing close", {
      error: err instanceof Error ? err.message : "Unknown error",
    });
    redisClient.disconnect();
  } finally {
    redisClient = null;
  }
}

export function getRedisStatus(): RedisStatus {
  const mode: "url" | "params" = env.redis.url ? "url" : "params";
  if (!redisClient) {
    return { status: "disconnected", mode };
  }

  const state = redisClient.status;
  if (state === "ready") {
    return { status: "ready", mode };
  }
  if (
    state === "connecting" ||
    state === "connect" ||
    state === "reconnecting"
  ) {
    return { status: "connecting", mode };
  }
  if (lastRedisError) {
    return { status: "error", mode, error: lastRedisError };
  }
  return { status: "disconnected", mode };
}
