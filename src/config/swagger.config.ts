import fs from "fs";
import path from "path";
import swaggerJsdoc from "swagger-jsdoc";
import { env } from "./env";

const srcRoutersGlob = path.join(process.cwd(), "src/routers/**/*.ts");
const distRoutersGlob = path.join(process.cwd(), "dist/routers/**/*.js");
const useSrcRouters = fs.existsSync(path.join(process.cwd(), "src/routers"));

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.3",
    info: {
      title: "Finora API",
      version: "1.0.0",
      description:
        "Finora Personal Finance Management Backend API documentation. Supports JWT Bearer authentication and Firebase ID token authentication.",
    },
    servers: [
      {
        url: `http://localhost:${env.port}`,
        description: `${env.nodeEnv} server`,
      },
    ],
    tags: [
      {
        name: "Health",
        description:
          "Centralized service readiness and dependency health checks",
      },
      {
        name: "Authentication",
        description: "JWT refresh rotation, logout, and session management",
      },
      {
        name: "Users",
        description: "Authenticated user profile and preferences management",
      },
      {
        name: "Streaks",
        description: "Daily financial activity streak tracking and milestones",
      },
      {
        name: "Budgets",
        description:
          "Budget creation, spending progress, category utilization, and threshold alerts",
      },
      {
        name: "Goals",
        description:
          "Financial savings goals, contributions, progress tracking, and lifecycle status",
      },
      {
        name: "Bills",
        description:
          "Bills, subscriptions, recurring payment schedules, and bill payment tracking",
      },
      {
        name: "Dashboard",
        description:
          "Aggregated financial overview, monthly cashflow, spending breakdown, and home summary",
      },
      {
        name: "Analytics",
        description:
          "Financial analytics overview, money health score, cashflow forecast, unusual spending detection, and monthly reports",
      },
      {
        name: "Wealth",
        description:
          "Net worth tracking, investments, physical assets, and liabilities management",
      },
      {
        name: "Splits",
        description:
          "Shared expenses, Split / Udhaar tracking, and participant share settlement",
      },
      {
        name: "Attachments",
        description:
          "Transaction receipt uploads, attachment listing, and Cloudinary media management",
      },
      {
        name: "Sync",
        description:
          "Cloud sync state, incremental delta pull, sync checkpoints, and JSON backup export",
      },
      {
        name: "Settings",
        description:
          "User preferences (appLock, hideBalance, language, currency) and security audit logs",
      },
      {
        name: "Notifications",
        description:
          "Financial alerts, budget threshold notifications, read status, and notification preferences",
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description:
            "Finora JWT Access Token (Authorization: Bearer <token>)",
        },
        firebaseAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "Firebase ID Token",
          description:
            "Firebase Authentication ID Token (Authorization: Bearer <idToken>)",
        },
      },
      parameters: {
        PageParam: {
          name: "page",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1, default: 1 },
          description: "Page number (1-indexed)",
        },
        LimitParam: {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          description: "Number of items per page",
        },
        RequestIdHeader: {
          name: "X-Request-Id",
          in: "header",
          required: false,
          schema: { type: "string" },
          description:
            "Optional correlation/request ID for distributed tracing",
        },
      },
      schemas: {
        PaginationMeta: {
          type: "object",
          properties: {
            page: { type: "integer", example: 1 },
            limit: { type: "integer", example: 20 },
            total: { type: "integer", example: 100 },
            totalPages: { type: "integer", example: 5 },
            hasNextPage: { type: "boolean", example: true },
            hasPreviousPage: { type: "boolean", example: false },
          },
        },
        ApiResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            message: {
              type: "string",
              example: "Operation completed successfully",
            },
            data: { nullable: true },
            meta: {
              type: "object",
              nullable: true,
              properties: {
                pagination: { $ref: "#/components/schemas/PaginationMeta" },
              },
            },
          },
          required: ["success", "message", "data", "meta"],
        },
        ErrorDetail: {
          type: "object",
          properties: {
            field: { type: "string", example: "message" },
            message: { type: "string", example: "Required" },
          },
        },
        ApiError: {
          type: "object",
          properties: {
            success: { type: "boolean", example: false },
            message: { type: "string", example: "Something went wrong" },
            error: {
              type: "object",
              properties: {
                code: { type: "string", example: "INTERNAL_SERVER_ERROR" },
                details: {
                  type: "array",
                  items: { $ref: "#/components/schemas/ErrorDetail" },
                },
              },
              required: ["code", "details"],
            },
            requestId: {
              type: "string",
              example: "b3b2a5e0-1234-4567-89ab-cdef01234567",
            },
          },
          required: ["success", "message", "error", "requestId"],
        },
        HealthData: {
          type: "object",
          properties: {
            status: {
              type: "string",
              enum: ["healthy", "degraded", "unhealthy"],
              example: "healthy",
            },
            uptime: { type: "integer", example: 120 },
            timestamp: {
              type: "string",
              format: "date-time",
              example: "2026-12-15T10:00:00.000Z",
            },
            environment: { type: "string", example: "development" },
            services: {
              type: "object",
              properties: {
                api: {
                  type: "object",
                  properties: {
                    status: { type: "string", example: "healthy" },
                  },
                },
                mongodb: {
                  type: "object",
                  properties: {
                    status: {
                      type: "string",
                      enum: ["connected", "disconnected", "error"],
                    },
                    pingOk: { type: "boolean" },
                  },
                },
                redis: {
                  type: "object",
                  properties: {
                    status: {
                      type: "string",
                      enum: ["connected", "disconnected"],
                    },
                    pingOk: { type: "boolean" },
                    latencyMs: { type: "number", nullable: true },
                  },
                },
                firebase: {
                  type: "object",
                  properties: {
                    status: {
                      type: "string",
                      enum: ["initialized", "not_initialized", "error"],
                    },
                  },
                },
                cloudinary: {
                  type: "object",
                  properties: {
                    status: {
                      type: "string",
                      enum: ["configured", "not_configured"],
                    },
                    reachable: { type: "boolean", nullable: true },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        ValidationError: {
          description: "Validation Error",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
              example: {
                success: false,
                message: "Validation failed",
                error: {
                  code: "VALIDATION_ERROR",
                  details: [{ field: "message", message: "Required" }],
                },
                requestId: "9f8e7d6c-5432-4100-abcd-1234567890ef",
              },
            },
          },
        },
        UnauthorizedError: {
          description:
            "Unauthorized — Missing, invalid, expired, or revoked token",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
            },
          },
        },
        ForbiddenError: {
          description: "Forbidden — Insufficient permissions",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
            },
          },
        },
        NotFoundError: {
          description: "Not Found",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
            },
          },
        },
        InternalServerError: {
          description: "Internal Server Error",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiError" },
            },
          },
        },
      },
    },
  },
  apis: [useSrcRouters ? srcRoutersGlob : distRoutersGlob],
};

export const swaggerSpec = swaggerJsdoc(options);
