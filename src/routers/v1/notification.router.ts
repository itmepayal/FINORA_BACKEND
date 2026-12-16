import express from "express";
import {
  deleteNotificationHandler,
  getNotificationByIdHandler,
  getNotificationPreferencesHandler,
  getUnreadCountHandler,
  listDevicesHandler,
  listNotificationsHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  registerDeviceHandler,
  removeDeviceHandler,
  sendTestNotificationHandler,
  updateNotificationPreferencesHandler,
} from "../../controllers/notification.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import { objectIdParamSchema } from "../../validators/account.validator";
import {
  deviceIdParamSchema,
  listNotificationsQuerySchema,
  registerDeviceSchema,
  testNotificationSchema,
  updateNotificationPreferencesSchema,
} from "../../validators/notification.validator";

const notificationRouter = express.Router();

notificationRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/notifications/preferences:
 *   get:
 *     summary: Get notification preferences for the authenticated user
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notification preferences fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.get("/preferences", getNotificationPreferencesHandler);

/**
 * @openapi
 * /api/v1/notifications/preferences:
 *   patch:
 *     summary: Update notification preferences for the authenticated user
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [notifications]
 *             properties:
 *               notifications: { type: boolean, example: true }
 *     responses:
 *       200:
 *         description: Notification preferences updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.patch(
  "/preferences",
  validateRequestBody(updateNotificationPreferencesSchema),
  updateNotificationPreferencesHandler,
);

/**
 * @openapi
 * /api/v1/notifications/read-all:
 *   patch:
 *     summary: Mark all unread notifications as read
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: All notifications marked as read
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.patch("/read-all", markAllNotificationsReadHandler);

/**
 * @openapi
 * /api/v1/notifications/unread-count:
 *   get:
 *     summary: Get unread notification count
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Unread count fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.get("/unread-count", getUnreadCountHandler);

/**
 * @openapi
 * /api/v1/notifications/devices:
 *   get:
 *     summary: List active registered push devices for the authenticated user
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Registered devices fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.get("/devices", listDevicesHandler);

/**
 * @openapi
 * /api/v1/notifications/devices:
 *   post:
 *     summary: Register or rotate an FCM or Expo push notification token for a device
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [deviceId, pushToken]
 *             properties:
 *               deviceId: { type: string, example: android-pixel-8 }
 *               pushToken: { type: string }
 *               provider: { type: string, enum: [fcm, expo], default: expo }
 *               platform: { type: string, enum: [android, ios, web], default: android }
 *               appVersion: { type: string, example: "1.0.0" }
 *     responses:
 *       200:
 *         description: Device registered for push notifications
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.post(
  "/devices",
  validateRequestBody(registerDeviceSchema),
  registerDeviceHandler,
);

/**
 * @openapi
 * /api/v1/notifications/devices/{deviceId}:
 *   delete:
 *     summary: Deactivate/unregister a push device (e.g., on logout)
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: deviceId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Device unregistered successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Registered device not found
 */
notificationRouter.delete(
  "/devices/:deviceId",
  validateRequestParams(deviceIdParamSchema),
  removeDeviceHandler,
);

/**
 * @openapi
 * /api/v1/notifications/test:
 *   post:
 *     summary: Dispatch a test push notification to the authenticated user's registered devices
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string }
 *               body: { type: string }
 *               route: { type: string }
 *     responses:
 *       200:
 *         description: Test notification dispatched
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.post(
  "/test",
  validateRequestBody(testNotificationSchema),
  sendTestNotificationHandler,
);

/**
 * @openapi
 * /api/v1/notifications:
 *   get:
 *     summary: List paginated financial notifications and unread count
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - in: query
 *         name: unreadOnly
 *         schema: { type: string, enum: [true, false] }
 *     responses:
 *       200:
 *         description: Notifications fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
notificationRouter.get(
  "/",
  validateQueryParams(listNotificationsQuerySchema),
  listNotificationsHandler,
);

/**
 * @openapi
 * /api/v1/notifications/{id}:
 *   get:
 *     summary: Get a single notification by ID
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Notification fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Notification not found
 */
notificationRouter.get(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  getNotificationByIdHandler,
);

/**
 * @openapi
 * /api/v1/notifications/{id}/read:
 *   patch:
 *     summary: Mark a single notification as read
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Notification marked as read
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Notification not found
 */
notificationRouter.patch(
  "/:id/read",
  validateRequestParams(objectIdParamSchema),
  markNotificationReadHandler,
);

/**
 * @openapi
 * /api/v1/notifications/{id}:
 *   delete:
 *     summary: Delete a notification
 *     tags:
 *       - Notifications
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Notification deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Notification not found
 */
notificationRouter.delete(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  deleteNotificationHandler,
);

export default notificationRouter;
