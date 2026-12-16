import express from "express";
import {
  createBudgetHandler,
  deleteBudgetHandler,
  getBudgetAlertsHandler,
  getBudgetByIdHandler,
  getBudgetProgressHandler,
  getBudgetSummaryHandler,
  getBudgetTransactionsHandler,
  listBudgetsHandler,
  updateBudgetHandler,
} from "../../controllers/budget.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import { objectIdParamSchema } from "../../validators/account.validator";
import {
  budgetSummaryQuerySchema,
  budgetTransactionsQuerySchema,
  createBudgetSchema,
  listBudgetsQuerySchema,
  updateBudgetSchema,
} from "../../validators/budget.validator";

const budgetRouter = express.Router();

budgetRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/budgets/summary:
 *   get:
 *     summary: Get overall budget summary, monthly overview, category utilization, and alerts
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [weekly, monthly, quarterly, yearly, custom]
 *       - in: query
 *         name: month
 *         schema:
 *           type: string
 *           example: "2026-12"
 *         description: Optional target month in YYYY-MM format for monthly budgets
 *     responses:
 *       200:
 *         description: Budget summary fetched successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Budget summary fetched successfully
 *               data:
 *                 totalBudgets: 2
 *                 activeBudgets: 2
 *                 exceededBudgets: 0
 *                 approachingBudgets: 1
 *                 totalBudgetAmount: 15000
 *                 totalSpentAmount: 6200
 *                 totalRemainingAmount: 8800
 *                 overallUtilizationPercent: 41.33
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
budgetRouter.get(
  "/summary",
  validateQueryParams(budgetSummaryQuerySchema),
  getBudgetSummaryHandler,
);

/**
 * @openapi
 * /api/v1/budgets/alerts:
 *   get:
 *     summary: Get budget threshold alerts (approaching limit, warning, and exceeded budgets)
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Budget alerts fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
budgetRouter.get("/alerts", getBudgetAlertsHandler);

/**
 * @openapi
 * /api/v1/budgets:
 *   get:
 *     summary: List user budgets with live spending progress, search, filtering, and pagination
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [weekly, monthly, quarterly, yearly, custom]
 *       - in: query
 *         name: categoryId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ok, warning, exceeded]
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: [true, false]
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum: [createdAt, limitAmount, utilization]
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *     responses:
 *       200:
 *         description: Budgets fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
budgetRouter.get(
  "/",
  validateQueryParams(listBudgetsQuerySchema),
  listBudgetsHandler,
);

/**
 * @openapi
 * /api/v1/budgets:
 *   post:
 *     summary: Create a new budget
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [limitAmount]
 *             properties:
 *               categoryId:
 *                 type: string
 *                 nullable: true
 *               name:
 *                 type: string
 *                 example: Monthly Groceries
 *               limitAmount:
 *                 type: number
 *                 example: 8000
 *               currency:
 *                 type: string
 *                 default: INR
 *               period:
 *                 type: string
 *                 enum: [weekly, monthly, quarterly, yearly, custom]
 *                 default: monthly
 *               alertThresholdPercent:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 100
 *                 default: 80
 *               alertThresholds:
 *                 type: array
 *                 items: { type: integer }
 *                 default: [50, 75, 90, 100]
 *               isActive:
 *                 type: boolean
 *                 default: true
 *               startDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               endDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *     responses:
 *       201:
 *         description: Budget created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Category not found
 *       409:
 *         description: Duplicate budget for this category and period
 */
budgetRouter.post(
  "/",
  validateRequestBody(createBudgetSchema),
  createBudgetHandler,
);

/**
 * @openapi
 * /api/v1/budgets/{id}:
 *   get:
 *     summary: Get a single budget by ID with spending progress and recent matching expenses
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Budget fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Budget not found
 */
budgetRouter.get(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  getBudgetByIdHandler,
);

/**
 * @openapi
 * /api/v1/budgets/{id}/progress:
 *   get:
 *     summary: Get detailed spending progress, daily average, and threshold alert status for a budget
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Budget progress fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Budget not found
 */
budgetRouter.get(
  "/:id/progress",
  validateRequestParams(objectIdParamSchema),
  getBudgetProgressHandler,
);

/**
 * @openapi
 * /api/v1/budgets/{id}/transactions:
 *   get:
 *     summary: Get paginated expense transactions contributing to a budget
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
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
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *     responses:
 *       200:
 *         description: Budget transactions fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Budget not found
 */
budgetRouter.get(
  "/:id/transactions",
  validateRequestParams(objectIdParamSchema),
  validateQueryParams(budgetTransactionsQuerySchema),
  getBudgetTransactionsHandler,
);

/**
 * @openapi
 * /api/v1/budgets/{id}:
 *   patch:
 *     summary: Update an existing budget
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               limitAmount: { type: number }
 *               period: { type: string, enum: [weekly, monthly, quarterly, yearly, custom] }
 *               alertThresholdPercent: { type: integer, minimum: 1, maximum: 100 }
 *               alertThresholds: { type: array, items: { type: integer } }
 *               isActive: { type: boolean }
 *     responses:
 *       200:
 *         description: Budget updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Budget not found
 *       409:
 *         description: Duplicate budget for this category and period
 */
budgetRouter.patch(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(updateBudgetSchema),
  updateBudgetHandler,
);

/**
 * @openapi
 * /api/v1/budgets/{id}:
 *   delete:
 *     summary: Soft-delete a budget (transactions are preserved)
 *     tags:
 *       - Budgets
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Budget deleted successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Budget not found
 */
budgetRouter.delete(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  deleteBudgetHandler,
);

export default budgetRouter;
