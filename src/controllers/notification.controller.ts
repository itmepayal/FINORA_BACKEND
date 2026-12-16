import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as notificationService from "../services/notification.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import { ListNotificationsQuery } from "../validators/notification.validator";

export const listNotificationsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.listNotifications(
      req.user.id,
      req.query as unknown as ListNotificationsQuery,
    );
    return ApiResponse.ok(data, "Notifications fetched successfully").send(res);
  },
);

export const getNotificationByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.getNotificationById(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Notification fetched successfully").send(res);
  },
);

export const markNotificationReadHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.markNotificationRead(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.updated(data, "Notification marked as read").send(res);
  },
);

export const markAllNotificationsReadHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.markAllNotificationsRead(req.user.id);
    return ApiResponse.ok(data, "All notifications marked as read").send(res);
  },
);

export const deleteNotificationHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    await notificationService.deleteNotification(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.deleted("Notification deleted successfully").send(res);
  },
);

export const getNotificationPreferencesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.getNotificationPreferences(
      req.user.id,
    );
    return ApiResponse.ok(
      data,
      "Notification preferences fetched successfully",
    ).send(res);
  },
);

export const updateNotificationPreferencesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.updateNotificationPreferences(
      req.user.id,
      req.body,
    );
    return ApiResponse.updated(
      data,
      "Notification preferences updated successfully",
    ).send(res);
  },
);

export const getUnreadCountHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.getUnreadNotificationCount(req.user.id);
    return ApiResponse.ok(data, "Unread count fetched successfully").send(res);
  },
);

export const registerDeviceHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.registerNotificationDevice(
      req.user.id,
      req.body,
    );
    return ApiResponse.ok(data, "Device registered for push notifications").send(
      res,
    );
  },
);

export const listDevicesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.listNotificationDevices(req.user.id);
    return ApiResponse.ok(data, "Registered devices fetched successfully").send(
      res,
    );
  },
);

export const removeDeviceHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.removeNotificationDevice(
      req.user.id,
      req.params.deviceId as string,
    );
    return ApiResponse.ok(data, "Device unregistered successfully").send(res);
  },
);

export const sendTestNotificationHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await notificationService.sendTestNotification(
      req.user.id,
      req.body,
    );
    return ApiResponse.ok(data, "Test notification dispatched").send(res);
  },
);
