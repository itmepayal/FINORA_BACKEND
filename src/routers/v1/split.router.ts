import express from "express";
import {
  createSplitHandler,
  deleteSplitHandler,
  getSplitByIdHandler,
  listSplitsHandler,
  settleSplitShareHandler,
  updateSplitHandler,
} from "../../controllers/split.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import splitGroupRouter from "./splitGroup.router";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import {
  createSplitSchema,
  listSplitsQuerySchema,
  settleShareSchema,
  splitIdParamSchema,
  splitShareParamSchema,
  updateSplitSchema,
} from "../../validators/split.validator";

const splitRouter = express.Router();

splitRouter.use(authenticateJwt);
splitRouter.use(splitGroupRouter);

/**
 * @openapi
 * /api/v1/splits:
 *   get:
 *     summary: List paginated shared expenses (Split / Udhaar) with shares and net balance summary
 *     tags:
 *       - Splits
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [all, unsettled, settled], default: all }
 *       - in: query
 *         name: direction
 *         schema: { type: string, enum: [all, receive, pay], default: all }
 *     responses:
 *       200:
 *         description: Shared expenses fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
splitRouter.get(
  "/",
  validateQueryParams(listSplitsQuerySchema),
  listSplitsHandler,
);

/**
 * @openapi
 * /api/v1/splits/{id}:
 *   get:
 *     summary: Get a single shared expense with its participant shares
 *     tags:
 *       - Splits
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Shared expense fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
splitRouter.get(
  "/:id",
  validateRequestParams(splitIdParamSchema),
  getSplitByIdHandler,
);

/**
 * @openapi
 * /api/v1/splits:
 *   post:
 *     summary: Create a shared expense and split shares (equal, custom, or percentage)
 *     tags:
 *       - Splits
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title, totalAmount, shares]
 *             properties:
 *               title: { type: string, example: "Dinner at Mainland China" }
 *               totalAmount: { type: number, example: 2400 }
 *               currency: { type: string, example: "INR" }
 *               splitMode: { type: string, enum: [equal, custom, percentage], default: equal }
 *               expenseDate: { type: string, format: date-time }
 *               accountId: { type: string, nullable: true, description: "Optional Finora account if the user paid totalAmount directly" }
 *               idempotencyKey: { type: string }
 *               shares:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [participantName]
 *                   properties:
 *                     participantName: { type: string, example: "Rahul" }
 *                     amount: { type: number, example: 1200 }
 *                     percentage: { type: number, example: 50 }
 *                     direction: { type: string, enum: [receive, pay], default: receive }
 *                     settled: { type: boolean, default: false }
 *     responses:
 *       201:
 *         description: Shared expense created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
splitRouter.post(
  "/",
  validateRequestBody(createSplitSchema),
  createSplitHandler,
);

/**
 * @openapi
 * /api/v1/splits/{id}:
 *   patch:
 *     summary: Update a shared expense and optionally replace its shares
 *     tags:
 *       - Splits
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
 *               title: { type: string }
 *               totalAmount: { type: number }
 *               splitMode: { type: string, enum: [equal, custom, percentage] }
 *               expenseDate: { type: string, format: date-time }
 *               shares:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Shared expense updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
splitRouter.patch(
  "/:id",
  validateRequestParams(splitIdParamSchema),
  validateRequestBody(updateSplitSchema),
  updateSplitHandler,
);

/**
 * @openapi
 * /api/v1/splits/{id}/shares/{shareId}/settle:
 *   patch:
 *     summary: Mark an individual split share as settled or unsettled
 *     tags:
 *       - Splits
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: shareId
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               settled: { type: boolean, default: true, description: "true to settle (full or partial), false to reverse" }
 *               amount: { type: number, description: "Optional partial settlement amount" }
 *               accountId: { type: string, nullable: true, description: "Optional Finora account to debit/credit via split_settlement_out/in" }
 *               settledAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       200:
 *         description: Split share updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
splitRouter.patch(
  "/:id/shares/:shareId/settle",
  validateRequestParams(splitShareParamSchema),
  validateRequestBody(settleShareSchema),
  settleSplitShareHandler,
);

/**
 * @openapi
 * /api/v1/splits/{id}:
 *   delete:
 *     summary: Soft-delete a shared expense
 *     tags:
 *       - Splits
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Shared expense deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
splitRouter.delete(
  "/:id",
  validateRequestParams(splitIdParamSchema),
  deleteSplitHandler,
);

export default splitRouter;
