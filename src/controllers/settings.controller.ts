import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as settingsService from "../services/settings.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  ListAuditLogsQuery,
  UpdatePreferencesInput,
} from "../validators/settings.validator";

export const getUserPreferencesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await settingsService.getUserPreferences(req.user.id);
    return ApiResponse.ok(data, "User preferences fetched successfully").send(
      res,
    );
  },
);

export const updateUserPreferencesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await settingsService.updateUserPreferences(
      req.user.id,
      req.body as UpdatePreferencesInput,
    );
    return ApiResponse.ok(data, "User preferences updated successfully").send(
      res,
    );
  },
);

export const listAuditLogsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await settingsService.listAuditLogs(
      req.user.id,
      req.query as unknown as ListAuditLogsQuery,
    );
    return ApiResponse.ok(data, "Security audit logs fetched successfully").send(
      res,
    );
  },
);
