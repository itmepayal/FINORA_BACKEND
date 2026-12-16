import express from "express";
import {
  getUserPreferencesHandler,
  listAuditLogsHandler,
  updateUserPreferencesHandler,
} from "../../controllers/settings.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateQueryParams, validateRequestBody } from "../../validators";
import {
  listAuditLogsQuerySchema,
  updatePreferencesSchema,
} from "../../validators/settings.validator";

const settingsRouter = express.Router();

settingsRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/settings/preferences:
 *   get:
 *     summary: Get authenticated user's app, privacy, and localization preferences
 *     tags:
 *       - Settings
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User preferences fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
settingsRouter.get("/preferences", getUserPreferencesHandler);

/**
 * @openapi
 * /api/v1/settings/preferences:
 *   patch:
 *     summary: Update authenticated user's preferences (appLock, hideBalance, upiTracking, cloudBackup, notifications, currency, language)
 *     tags:
 *       - Settings
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notifications: { type: boolean }
 *               upiTracking: { type: boolean }
 *               appLock: { type: boolean }
 *               hideBalance: { type: boolean }
 *               cloudBackup: { type: boolean }
 *               currency: { type: string, example: "INR" }
 *               language: { type: string, enum: [en, hi] }
 *     responses:
 *       200:
 *         description: User preferences updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
settingsRouter.patch(
  "/preferences",
  validateRequestBody(updatePreferencesSchema),
  updateUserPreferencesHandler,
);

/**
 * @openapi
 * /api/v1/settings/audit-logs:
 *   get:
 *     summary: List paginated security & financial audit logs for the authenticated user
 *     tags:
 *       - Settings
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 25 }
 *       - in: query
 *         name: resourceType
 *         schema:
 *           type: string
 *           enum: [account, transfer, liability, verification, budget, goal, bill]
 *       - in: query
 *         name: action
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Security audit logs fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
settingsRouter.get(
  "/audit-logs",
  validateQueryParams(listAuditLogsQuerySchema),
  listAuditLogsHandler,
);

export default settingsRouter;
