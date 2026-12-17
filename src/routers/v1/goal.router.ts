import express from "express";
import {
  contributeGoalHandler,
  createGoalHandler,
  deleteGoalContributionHandler,
  deleteGoalHandler,
  getGoalByIdHandler,
  getGoalProgressHandler,
  listGoalContributionsHandler,
  listGoalsHandler,
  updateGoalHandler,
  updateGoalStatusHandler,
} from "../../controllers/goal.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import { objectIdParamSchema } from "../../validators/account.validator";
import {
  contributeGoalSchema,
  createGoalSchema,
  goalContributionParamSchema,
  listGoalContributionsQuerySchema,
  listGoalsQuerySchema,
  updateGoalSchema,
  updateGoalStatusSchema,
} from "../../validators/goal.validator";

const goalRouter = express.Router();

goalRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/goals:
 *   get:
 *     summary: List authenticated user's financial goals with pagination and summary
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, completed, archived]
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum: [createdAt, targetAmount, progress]
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *     responses:
 *       200:
 *         description: Financial goals fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
goalRouter.get("/", validateQueryParams(listGoalsQuerySchema), listGoalsHandler);

/**
 * @openapi
 * /api/v1/goals:
 *   post:
 *     summary: Create a new financial savings goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, targetAmount]
 *             properties:
 *               name: { type: string, example: Emergency Fund }
 *               targetAmount: { type: number, example: 100000 }
 *               currency: { type: string, default: INR }
 *               monthlyContribution: { type: number, nullable: true, example: 10000 }
 *               targetDate: { type: string, format: date-time, nullable: true }
 *               icon: { type: string, default: target }
 *     responses:
 *       201:
 *         description: Financial goal created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
goalRouter.post("/", validateRequestBody(createGoalSchema), createGoalHandler);

/**
 * @openapi
 * /api/v1/goals/{id}:
 *   get:
 *     summary: Get financial goal details and recent contributions
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Financial goal fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.get(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  getGoalByIdHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}:
 *   patch:
 *     summary: Update an existing financial goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               targetAmount: { type: number }
 *               monthlyContribution: { type: number, nullable: true }
 *               targetDate: { type: string, format: date-time, nullable: true }
 *               icon: { type: string }
 *     responses:
 *       200:
 *         description: Financial goal updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.patch(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(updateGoalSchema),
  updateGoalHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}:
 *   delete:
 *     summary: Soft-delete a financial goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Financial goal deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.delete(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  deleteGoalHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}/contributions:
 *   post:
 *     summary: Allocate or release funds for a financial goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accountId, amount]
 *             properties:
 *               accountId: { type: string }
 *               amount: { type: number, example: 5000 }
 *               direction: { type: string, enum: [allocate, release], default: allocate }
 *               note: { type: string, nullable: true }
 *     responses:
 *       201:
 *         description: Goal contribution recorded successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Goal or account not found
 */
goalRouter.post(
  "/:id/contributions",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(contributeGoalSchema),
  contributeGoalHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}/contributions/{contributionId}:
 *   delete:
 *     summary: Void a goal contribution and recalculate goal and reserved account balance
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: contributionId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Goal contribution voided and balances recalculated
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Goal or contribution not found
 */
goalRouter.delete(
  "/:id/contributions/:contributionId",
  validateRequestParams(goalContributionParamSchema),
  deleteGoalContributionHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}/contributions:
 *   get:
 *     summary: Get paginated contribution history for a financial goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - in: query
 *         name: direction
 *         schema:
 *           type: string
 *           enum: [allocate, release]
 *     responses:
 *       200:
 *         description: Goal contributions fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.get(
  "/:id/contributions",
  validateRequestParams(objectIdParamSchema),
  validateQueryParams(listGoalContributionsQuerySchema),
  listGoalContributionsHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}/progress:
 *   get:
 *     summary: Get progress percentage, remaining amount, and estimated months left for a goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Goal progress fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.get(
  "/:id/progress",
  validateRequestParams(objectIdParamSchema),
  getGoalProgressHandler,
);

/**
 * @openapi
 * /api/v1/goals/{id}/status:
 *   patch:
 *     summary: Complete, archive, or reactivate a financial goal
 *     tags:
 *       - Goals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [active, completed, archived]
 *     responses:
 *       200:
 *         description: Goal status updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Financial goal not found
 */
goalRouter.patch(
  "/:id/status",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(updateGoalStatusSchema),
  updateGoalStatusHandler,
);

export default goalRouter;
