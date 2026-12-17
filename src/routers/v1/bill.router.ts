import express from "express";
import {
  createBillHandler,
  deleteBillHandler,
  getBillByIdHandler,
  getBillHistoryHandler,
  getDeletedBillsHandler,
  getOverdueBillsHandler,
  getUpcomingBillsHandler,
  listBillsHandler,
  markBillPaidHandler,
  pauseSubscriptionHandler,
  resumeSubscriptionHandler,
  cancelSubscriptionHandler,
  restoreBillHandler,
  snoozeBillHandler,
  undoBillPaymentHandler,
  updateBillHandler,
} from "../../controllers/bill.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import { objectIdParamSchema } from "../../validators/account.validator";
import {
  cancelSubscriptionSchema,
  createBillSchema,
  listBillsQuerySchema,
  payBillSchema,
  snoozeBillSchema,
  upcomingBillsQuerySchema,
  updateBillSchema,
} from "../../validators/bill.validator";
import { paginationQuerySchema } from "../../utils/pagination";

const billRouter = express.Router();

billRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/bills/upcoming:
 *   get:
 *     summary: Get upcoming bills within the next N days
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: days
 *         schema: { type: integer, minimum: 1, maximum: 365, default: 30 }
 *     responses:
 *       200:
 *         description: Upcoming bills fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
billRouter.get(
  "/upcoming",
  validateQueryParams(upcomingBillsQuerySchema),
  getUpcomingBillsHandler,
);

/**
 * @openapi
 * /api/v1/bills/overdue:
 *   get:
 *     summary: Get overdue unpaid bills
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Overdue bills fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
billRouter.get("/overdue", getOverdueBillsHandler);

/**
 * @openapi
 * /api/v1/bills/history:
 *   get:
 *     summary: Get paginated paid bill history
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *     responses:
 *       200:
 *         description: Bill payment history fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
billRouter.get(
  "/history",
  validateQueryParams(paginationQuerySchema),
  getBillHistoryHandler,
);

billRouter.get(
  "/deleted",
  validateQueryParams(paginationQuerySchema),
  getDeletedBillsHandler,
);

/**
 * @openapi
 * /api/v1/bills:
 *   get:
 *     summary: List user bills and recurring payments with filtering, sorting, and summary
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [upcoming, paid] }
 *       - in: query
 *         name: recurrence
 *         schema: { type: string, enum: [monthly, weekly, yearly, once] }
 *       - in: query
 *         name: isSubscription
 *         schema: { type: string, enum: [true, false] }
 *       - in: query
 *         name: overdue
 *         schema: { type: string, enum: [true, false] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: sortBy
 *         schema: { type: string, enum: [dueDate, amount, createdAt] }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc] }
 *     responses:
 *       200:
 *         description: Bills fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
billRouter.get("/", validateQueryParams(listBillsQuerySchema), listBillsHandler);

/**
 * @openapi
 * /api/v1/bills:
 *   post:
 *     summary: Create a new bill or recurring subscription
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, amount, dueDate]
 *             properties:
 *               name: { type: string, example: Internet Fiber }
 *               amount: { type: number, example: 999 }
 *               currency: { type: string, default: INR }
 *               dueDate: { type: string, format: date-time }
 *               recurrence: { type: string, enum: [monthly, weekly, yearly, once], default: monthly }
 *               isSubscription: { type: boolean, default: false }
 *               reminderDays: { type: integer, default: 3 }
 *               accountId: { type: string, nullable: true }
 *     responses:
 *       201:
 *         description: Bill created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
billRouter.post("/", validateRequestBody(createBillSchema), createBillHandler);

/**
 * @openapi
 * /api/v1/bills/{id}:
 *   get:
 *     summary: Get single bill details
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Bill fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Bill not found
 */
billRouter.get(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  getBillByIdHandler,
);

/**
 * @openapi
 * /api/v1/bills/{id}:
 *   patch:
 *     summary: Update an existing bill
 *     tags:
 *       - Bills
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
 *               amount: { type: number }
 *               dueDate: { type: string, format: date-time }
 *               recurrence: { type: string, enum: [monthly, weekly, yearly, once] }
 *               isSubscription: { type: boolean }
 *               reminderDays: { type: integer }
 *               accountId: { type: string, nullable: true }
 *     responses:
 *       200:
 *         description: Bill updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Bill not found
 */
billRouter.patch(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(updateBillSchema),
  updateBillHandler,
);

/**
 * @openapi
 * /api/v1/bills/{id}/pay:
 *   post:
 *     summary: Mark a bill as paid, post an expense ledger transaction, and schedule next recurrence
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         description: Optional idempotency key for safe payment retries
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accountId: { type: string }
 *               paidAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       200:
 *         description: Bill marked as paid (or idempotent replay returned)
 *       400:
 *         description: Validation error, insufficient available balance, or currency mismatch
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Bill or account not found
 *       409:
 *         description: Bill already paid without matching idempotency key
 */
billRouter.post(
  "/:id/pay",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(payBillSchema),
  markBillPaidHandler,
);

billRouter.post(
  "/:id/pause",
  validateRequestParams(objectIdParamSchema),
  pauseSubscriptionHandler,
);

billRouter.post(
  "/:id/resume",
  validateRequestParams(objectIdParamSchema),
  resumeSubscriptionHandler,
);

billRouter.post(
  "/:id/cancel",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(cancelSubscriptionSchema),
  cancelSubscriptionHandler,
);

billRouter.post(
  "/:id/restore",
  validateRequestParams(objectIdParamSchema),
  restoreBillHandler,
);

billRouter.post(
  "/:id/snooze",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(snoozeBillSchema),
  snoozeBillHandler,
);

billRouter.post(
  "/:id/undo-payment",
  validateRequestParams(objectIdParamSchema),
  undoBillPaymentHandler,
);

/**
 * @openapi
 * /api/v1/bills/{id}:
 *   delete:
 *     summary: Soft-delete a bill
 *     tags:
 *       - Bills
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Bill deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Bill not found
 */
billRouter.delete(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  deleteBillHandler,
);

export default billRouter;
