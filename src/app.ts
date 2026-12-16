import express, { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger.config";
import v1Router from "./routers/v1/index.router";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { requestLoggerMiddleware } from "./middlewares/requestLogger.middleware";
import {
  apiRateLimiter,
  corsMiddleware,
  helmetMiddleware,
  sanitizeNoSqlPayload,
} from "./middlewares/security.middleware";
import { notFoundMiddleware } from "./middlewares/notFound.middleware";
import { globalErrorHandler } from "./middlewares/error.middleware";

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(attachCorrelationIdMiddleware);
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString("utf8");
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(sanitizeNoSqlPayload);
  app.use(requestLoggerMiddleware);

  // Swagger / OpenAPI documentation
  app.get("/api-docs.json", (_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.status(200).send(swaggerSpec);
  });
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, { explorer: true }));

  // Single centralized health endpoint lives at GET /api/v1/health
  app.use("/api/v1", apiRateLimiter, v1Router);

  app.use(notFoundMiddleware);
  app.use(globalErrorHandler);

  return app;
}
