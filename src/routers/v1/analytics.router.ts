import express from "express";
import {
  getAnalyticsOverviewHandler,
  getCashflowForecastHandler,
  getMoneyHealthHandler,
  getMonthlyReportHandler,
  getUnusualSpendingHandler,
} from "../../controllers/analytics.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateQueryParams } from "../../validators";
import {
  analyticsOverviewQuerySchema,
  cashflowForecastQuerySchema,
  moneyHealthQuerySchema,
  monthlyReportQuerySchema,
  unusualSpendingQuerySchema,
} from "../../validators/analytics.validator";

const analyticsRouter = express.Router();

analyticsRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/analytics/overview:
 *   get:
 *     summary: Get financial analytics overview (period totals, comparison, cashflow buckets, category breakdown, top expenses)
 *     tags:
 *       - Analytics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [month, 6m, year, custom]
 *           default: 6m
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: accountId
 *         schema:
 *           type: string
 *       - in: query
 *         name: categoryId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Analytics overview fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
analyticsRouter.get(
  "/overview",
  validateQueryParams(analyticsOverviewQuerySchema),
  getAnalyticsOverviewHandler,
);

/**
 * @openapi
 * /api/v1/analytics/money-health:
 *   get:
 *     summary: Get weighted Financial Health Score (0-100) across savings, budgets, emergency runway, debt, and bills
 *     tags:
 *       - Analytics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *     responses:
 *       200:
 *         description: Money health score fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
analyticsRouter.get(
  "/money-health",
  validateQueryParams(moneyHealthQuerySchema),
  getMoneyHealthHandler,
);

/**
 * @openapi
 * /api/v1/analytics/cashflow-forecast:
 *   get:
 *     summary: Get forward-looking cashflow forecast, safe daily spend, and runway projection
 *     tags:
 *       - Analytics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: days
 *         schema:
 *           type: integer
 *           minimum: 7
 *           maximum: 90
 *           default: 30
 *     responses:
 *       200:
 *         description: Cashflow forecast fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
analyticsRouter.get(
  "/cashflow-forecast",
  validateQueryParams(cashflowForecastQuerySchema),
  getCashflowForecastHandler,
);

/**
 * @openapi
 * /api/v1/analytics/unusual-spending:
 *   get:
 *     summary: Detect unusual category spending spikes and outlier transactions against 3-month baseline
 *     tags:
 *       - Analytics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *       - in: query
 *         name: thresholdPct
 *         schema:
 *           type: number
 *           minimum: 10
 *           maximum: 500
 *           default: 35
 *     responses:
 *       200:
 *         description: Unusual spending insights fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
analyticsRouter.get(
  "/unusual-spending",
  validateQueryParams(unusualSpendingQuerySchema),
  getUnusualSpendingHandler,
);

/**
 * @openapi
 * /api/v1/analytics/monthly-report:
 *   get:
 *     summary: Get structured monthly financial statement for reports and exports
 *     tags:
 *       - Analytics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *     responses:
 *       200:
 *         description: Monthly report fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
analyticsRouter.get(
  "/monthly-report",
  validateQueryParams(monthlyReportQuerySchema),
  getMonthlyReportHandler,
);

export default analyticsRouter;
