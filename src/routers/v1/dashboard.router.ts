import express from "express";
import {
  getDashboardCashflowHandler,
  getDashboardOverviewHandler,
} from "../../controllers/dashboard.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateQueryParams } from "../../validators";
import {
  dashboardCashflowQuerySchema,
  dashboardOverviewQuerySchema,
} from "../../validators/dashboard.validator";

const dashboardRouter = express.Router();

dashboardRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/dashboard/overview:
 *   get:
 *     summary: Get unified financial dashboard overview (accounts, cashflow, recent transactions, spending breakdown, budgets, goals, upcoming bills)
 *     tags:
 *       - Dashboard
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema: { type: string, example: "2026-12" }
 *       - in: query
 *         name: recentLimit
 *         schema: { type: integer, minimum: 1, maximum: 20, default: 5 }
 *       - in: query
 *         name: upcomingDays
 *         schema: { type: integer, minimum: 1, maximum: 90, default: 7 }
 *     responses:
 *       200:
 *         description: Dashboard overview fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
dashboardRouter.get(
  "/overview",
  validateQueryParams(dashboardOverviewQuerySchema),
  getDashboardOverviewHandler,
);

dashboardRouter.get(
  "/summary",
  validateQueryParams(dashboardOverviewQuerySchema),
  getDashboardOverviewHandler,
);

/**
 * @openapi
 * /api/v1/dashboard/cashflow:
 *   get:
 *     summary: Get time-series income and expense cashflow buckets for dashboard charts
 *     tags:
 *       - Dashboard
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: range
 *         schema: { type: string, enum: [1W, 1M, 3M, 6M, 1Y], default: 1M }
 *     responses:
 *       200:
 *         description: Dashboard cashflow fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
dashboardRouter.get(
  "/cashflow",
  validateQueryParams(dashboardCashflowQuerySchema),
  getDashboardCashflowHandler,
);

export default dashboardRouter;
