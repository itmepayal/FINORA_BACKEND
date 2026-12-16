import express from "express";
import {
  addParticipantsHandler,
  archiveGroupHandler,
  cancelSettlementHandler,
  confirmSettlementHandler,
  createGroupExpenseHandler,
  createGroupHandler,
  createSettlementHandler,
  getGroupActivityHandler,
  getGroupBalancesHandler,
  getGroupDetailsHandler,
  getGroupExpenseByIdHandler,
  getGroupReportsHandler,
  getGroupSimplifiedSettlementsHandler,
  getGroupSummaryHandler,
  getSettlementByIdHandler,
  listGroupExpensesHandler,
  listGroupsHandler,
  listParticipantsHandler,
  listSettlementsHandler,
  rejectSettlementHandler,
  removeParticipantHandler,
  updateGroupExpenseHandler,
  updateGroupHandler,
  voidGroupExpenseHandler,
} from "../../controllers/splitGroup.controller";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import {
  addParticipantsSchema,
  createGroupExpenseSchema,
  createGroupSchema,
  createSettlementSchema,
  expenseIdParamSchema,
  groupActivityQuerySchema,
  groupIdParamSchema,
  groupParticipantParamSchema,
  groupReportQuerySchema,
  listGroupExpensesQuerySchema,
  listGroupsQuerySchema,
  listSettlementsQuerySchema,
  rejectSettlementSchema,
  settlementIdParamSchema,
  updateGroupExpenseSchema,
  updateGroupSchema,
} from "../../validators/splitGroup.validator";

const splitGroupRouter = express.Router();

/**
 * @openapi
 * /api/v1/splits/groups:
 *   post:
 *     summary: Create a new split group
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string, example: "Goa Trip" }
 *               description: { type: string }
 *               currency: { type: string, default: "INR" }
 *               participantUserIds:
 *                 type: array
 *                 items: { type: string }
 *     responses:
 *       201:
 *         description: Split group created
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
splitGroupRouter.post(
  "/groups",
  validateRequestBody(createGroupSchema),
  createGroupHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups:
 *   get:
 *     summary: List authenticated user's split groups
 *     tags: [Splits]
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
 *         schema: { type: string, enum: [active, archived, all], default: active }
 *     responses:
 *       200:
 *         description: Split groups fetched
 */
splitGroupRouter.get(
  "/groups",
  validateQueryParams(listGroupsQuerySchema),
  listGroupsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}:
 *   get:
 *     summary: Get split group details with ledger balances and recent activity
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Split group fetched
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
splitGroupRouter.get(
  "/groups/:groupId",
  validateRequestParams(groupIdParamSchema),
  getGroupDetailsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}:
 *   patch:
 *     summary: Update split group metadata or status (admin only)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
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
 *               description: { type: string }
 *               status: { type: string, enum: [active, archived] }
 *     responses:
 *       200:
 *         description: Split group updated
 */
splitGroupRouter.patch(
  "/groups/:groupId",
  validateRequestParams(groupIdParamSchema),
  validateRequestBody(updateGroupSchema),
  updateGroupHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}:
 *   delete:
 *     summary: Archive a split group (admin only; preserves financial history)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Split group archived
 */
splitGroupRouter.delete(
  "/groups/:groupId",
  validateRequestParams(groupIdParamSchema),
  archiveGroupHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/participants:
 *   get:
 *     summary: List group participants with paid, owed, and net balance breakdown
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Participants fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/participants",
  validateRequestParams(groupIdParamSchema),
  listParticipantsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/participants:
 *   post:
 *     summary: Add registered users to a split group (admin only)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               userId: { type: string }
 *               userIds:
 *                 type: array
 *                 items: { type: string }
 *     responses:
 *       200:
 *         description: Participants added
 */
splitGroupRouter.post(
  "/groups/:groupId/participants",
  validateRequestParams(groupIdParamSchema),
  validateRequestBody(addParticipantsSchema),
  addParticipantsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/participants/{userId}:
 *   delete:
 *     summary: Remove a participant (admin) or leave group (self) if balance is settled
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: userId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Participant removed or left
 */
splitGroupRouter.delete(
  "/groups/:groupId/participants/:userId",
  validateRequestParams(groupParticipantParamSchema),
  removeParticipantHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/expenses:
 *   post:
 *     summary: Create a shared group expense using equal, exact, percentage, or shares split
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [description, amount, allocations]
 *             properties:
 *               description: { type: string }
 *               amount: { type: number }
 *               currency: { type: string }
 *               paidByUserId: { type: string }
 *               splitMethod: { type: string, enum: [equal, exact, percentage, shares] }
 *               expenseDate: { type: string, format: date-time }
 *               notes: { type: string }
 *               attachmentId: { type: string, nullable: true }
 *               allocations:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [userId]
 *                   properties:
 *                     userId: { type: string }
 *                     amount: { type: number }
 *                     percentage: { type: number }
 *                     shares: { type: number }
 *     responses:
 *       201:
 *         description: Group expense created
 */
splitGroupRouter.post(
  "/groups/:groupId/expenses",
  validateRequestParams(groupIdParamSchema),
  validateRequestBody(createGroupExpenseSchema),
  createGroupExpenseHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/expenses:
 *   get:
 *     summary: List paginated expenses for a split group
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [active, voided, all], default: active }
 *     responses:
 *       200:
 *         description: Group expenses fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/expenses",
  validateRequestParams(groupIdParamSchema),
  validateQueryParams(listGroupExpensesQuerySchema),
  listGroupExpensesHandler,
);

/**
 * @openapi
 * /api/v1/splits/expenses/{expenseId}:
 *   get:
 *     summary: Get single group expense details
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: expenseId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Group expense fetched
 */
splitGroupRouter.get(
  "/expenses/:expenseId",
  validateRequestParams(expenseIdParamSchema),
  getGroupExpenseByIdHandler,
);

/**
 * @openapi
 * /api/v1/splits/expenses/{expenseId}:
 *   patch:
 *     summary: Update a group expense (creator, payer, or admin)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: expenseId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Group expense updated
 */
splitGroupRouter.patch(
  "/expenses/:expenseId",
  validateRequestParams(expenseIdParamSchema),
  validateRequestBody(updateGroupExpenseSchema),
  updateGroupExpenseHandler,
);

/**
 * @openapi
 * /api/v1/splits/expenses/{expenseId}:
 *   delete:
 *     summary: Void a group expense (preserves audit trail)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: expenseId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Group expense voided
 */
splitGroupRouter.delete(
  "/expenses/:expenseId",
  validateRequestParams(expenseIdParamSchema),
  voidGroupExpenseHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/balances:
 *   get:
 *     summary: Get ledger-derived group and participant balances
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Group balances fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/balances",
  validateRequestParams(groupIdParamSchema),
  getGroupBalancesHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/summary:
 *   get:
 *     summary: Get split group balance overview and user net position
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Group summary fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/summary",
  validateRequestParams(groupIdParamSchema),
  getGroupSummaryHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/simplified-settlements:
 *   get:
 *     summary: Calculate minimum-transfer suggested settlements preserving net balances
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Simplified settlement suggestions fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/simplified-settlements",
  validateRequestParams(groupIdParamSchema),
  getGroupSimplifiedSettlementsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/settlements:
 *   post:
 *     summary: Create a pending settlement request between participants
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [toUserId, amount]
 *             properties:
 *               fromUserId: { type: string }
 *               toUserId: { type: string }
 *               amount: { type: number }
 *               note: { type: string }
 *     responses:
 *       201:
 *         description: Pending settlement created
 */
splitGroupRouter.post(
  "/groups/:groupId/settlements",
  validateRequestParams(groupIdParamSchema),
  validateRequestBody(createSettlementSchema),
  createSettlementHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/settlements:
 *   get:
 *     summary: List paginated settlements for a split group
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [pending, confirmed, rejected, cancelled, all], default: all }
 *     responses:
 *       200:
 *         description: Settlements fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/settlements",
  validateRequestParams(groupIdParamSchema),
  validateQueryParams(listSettlementsQuerySchema),
  listSettlementsHandler,
);

/**
 * @openapi
 * /api/v1/splits/settlements/{settlementId}:
 *   get:
 *     summary: Get settlement details
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: settlementId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Settlement fetched
 */
splitGroupRouter.get(
  "/settlements/:settlementId",
  validateRequestParams(settlementIdParamSchema),
  getSettlementByIdHandler,
);

/**
 * @openapi
 * /api/v1/splits/settlements/{settlementId}/confirm:
 *   patch:
 *     summary: Confirm receipt of a pending settlement (receiver only)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: settlementId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Settlement confirmed
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 *       409:
 *         description: Invalid settlement state transition
 */
splitGroupRouter.patch(
  "/settlements/:settlementId/confirm",
  validateRequestParams(settlementIdParamSchema),
  confirmSettlementHandler,
);

/**
 * @openapi
 * /api/v1/splits/settlements/{settlementId}/reject:
 *   patch:
 *     summary: Reject a disputed pending settlement (receiver only)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: settlementId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason: { type: string }
 *     responses:
 *       200:
 *         description: Settlement rejected
 */
splitGroupRouter.patch(
  "/settlements/:settlementId/reject",
  validateRequestParams(settlementIdParamSchema),
  validateRequestBody(rejectSettlementSchema),
  rejectSettlementHandler,
);

/**
 * @openapi
 * /api/v1/splits/settlements/{settlementId}/cancel:
 *   patch:
 *     summary: Cancel a pending settlement (payer, creator, or admin)
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: settlementId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Settlement cancelled
 */
splitGroupRouter.patch(
  "/settlements/:settlementId/cancel",
  validateRequestParams(settlementIdParamSchema),
  cancelSettlementHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/reports:
 *   get:
 *     summary: Get group expense summary, monthly breakdown, and pending dues
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: month
 *         schema: { type: string, example: "2026-12" }
 *     responses:
 *       200:
 *         description: Group report fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/reports",
  validateRequestParams(groupIdParamSchema),
  validateQueryParams(groupReportQuerySchema),
  getGroupReportsHandler,
);

/**
 * @openapi
 * /api/v1/splits/groups/{groupId}/activity:
 *   get:
 *     summary: Get paginated audit activity log for a split group
 *     tags: [Splits]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *     responses:
 *       200:
 *         description: Group activity fetched
 */
splitGroupRouter.get(
  "/groups/:groupId/activity",
  validateRequestParams(groupIdParamSchema),
  validateQueryParams(groupActivityQuerySchema),
  getGroupActivityHandler,
);

export default splitGroupRouter;
