import http from "http";
import {
  connectDatabase,
  connectRedis,
  disconnectDatabase,
  disconnectRedis,
  env,
  getCloudinaryStatus,
  getDatabaseStatus,
  getFirebaseStatus,
  getRedisStatus,
  initFirebase,
} from "./config";
import logger from "./config/logger.config";
import { createApp } from "./app";
import {
  startNotificationWorker,
  stopNotificationWorker,
} from "./services/notification.worker";

let server: http.Server | null = null;
let isShuttingDown = false;

async function gracefulShutdown(signal: string, exitCode = 0): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info(`Received ${signal}, starting graceful shutdown`);

  const forceExitTimer = setTimeout(() => {
    logger.error("Graceful shutdown timed out, forcing exit");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    stopNotificationWorker();
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => (err ? reject(err) : resolve()));
      });
      logger.info("HTTP server closed");
    }

    await Promise.allSettled([disconnectDatabase(), disconnectRedis()]);
    logger.info("Graceful shutdown complete");
    process.exit(exitCode);
  } catch (err) {
    logger.error("Error during graceful shutdown", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}

process.on("uncaughtException", (err: Error) => {
  logger.error("Uncaught Exception — shutting down", {
    name: err.name,
    message: err.message,
  });
  process.exit(1);
});

process.on("unhandledRejection", (reason: unknown) => {
  logger.error("Unhandled Promise Rejection — shutting down", {
    reason: reason instanceof Error ? reason.message : String(reason),
  });
  void gracefulShutdown("unhandledRejection", 1);
});

process.on("SIGTERM", () => void gracefulShutdown("SIGTERM", 0));
process.on("SIGINT", () => void gracefulShutdown("SIGINT", 0));

async function bootstrap(): Promise<void> {
  logger.info("Starting Finora backend", {
    appName: env.appName,
    environment: env.nodeEnv,
    port: env.port,
  });

  initFirebase();

  await connectDatabase();

  await connectRedis();

  const app = createApp();
  startNotificationWorker();
  server = app.listen(env.port, "0.0.0.0", () => {
    const dbStatus = getDatabaseStatus();
    const redisStatus = getRedisStatus();
    const firebaseStatus = getFirebaseStatus();
    const cloudinaryStatus = getCloudinaryStatus();

    logger.info("Finora backend listening", {
      url: `http://localhost:${env.port}`,
      environment: env.nodeEnv,
      services: {
        mongodb: dbStatus.status,
        redis: redisStatus.status,
        firebase: firebaseStatus.status,
        cloudinaryConfigured: cloudinaryStatus.configured,
      },
    });
  });
}

if (require.main === module) {
  bootstrap().catch((err) => {
    logger.error("Fatal startup error", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}

export { bootstrap, gracefulShutdown };
