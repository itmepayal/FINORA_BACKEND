import express from "express";
import {
  exportUserBackupHandler,
  getSyncStatusHandler,
  pullSyncDeltaHandler,
  recordSyncCheckpointHandler,
} from "../../controllers/sync.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateQueryParams, validateRequestBody } from "../../validators";
import {
  syncCheckpointBodySchema,
  syncPullQuerySchema,
  syncStatusQuerySchema,
} from "../../validators/sync.validator";

const syncRouter = express.Router();

syncRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/sync/status:
 *   get:
 *     summary: Get cloud sync status, registered devices, and server record counts
 *     tags:
 *       - Sync
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: deviceId
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Cloud sync status fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
syncRouter.get(
  "/status",
  validateQueryParams(syncStatusQuerySchema),
  getSyncStatusHandler,
);

/**
 * @openapi
 * /api/v1/sync/pull:
 *   get:
 *     summary: Pull incremental or full financial data snapshot for a device
 *     tags:
 *       - Sync
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: deviceId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: since
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 500, default: 200 }
 *     responses:
 *       200:
 *         description: Cloud sync data pulled successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
syncRouter.get(
  "/pull",
  validateQueryParams(syncPullQuerySchema),
  pullSyncDeltaHandler,
);

/**
 * @openapi
 * /api/v1/sync/checkpoint:
 *   post:
 *     summary: Record a device cloud sync checkpoint timestamp
 *     tags:
 *       - Sync
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [deviceId]
 *             properties:
 *               deviceId: { type: string, example: "android-pixel-8" }
 *               syncedAt: { type: string, format: date-time }
 *     responses:
 *       200:
 *         description: Sync checkpoint recorded successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
syncRouter.post(
  "/checkpoint",
  validateRequestBody(syncCheckpointBodySchema),
  recordSyncCheckpointHandler,
);

/**
 * @openapi
 * /api/v1/sync/export:
 *   get:
 *     summary: Export full structured JSON backup of user's financial data
 *     tags:
 *       - Sync
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User financial backup exported successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
syncRouter.get("/export", exportUserBackupHandler);

export default syncRouter;
