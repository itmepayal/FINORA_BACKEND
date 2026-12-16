import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as syncService from "../services/sync.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  SyncCheckpointBody,
  SyncPullQuery,
  SyncStatusQuery,
} from "../validators/sync.validator";

export const getSyncStatusHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await syncService.getSyncStatus(
      req.user.id,
      req.query as unknown as SyncStatusQuery,
    );
    return ApiResponse.ok(data, "Cloud sync status fetched successfully").send(
      res,
    );
  },
);

export const pullSyncDeltaHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await syncService.pullSyncDelta(
      req.user.id,
      req.query as unknown as SyncPullQuery,
    );
    return ApiResponse.ok(data, "Cloud sync data pulled successfully").send(
      res,
    );
  },
);

export const recordSyncCheckpointHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await syncService.recordSyncCheckpoint(
      req.user.id,
      req.body as SyncCheckpointBody,
    );
    return ApiResponse.ok(data, "Sync checkpoint recorded successfully").send(
      res,
    );
  },
);

export const exportUserBackupHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await syncService.exportUserBackup(req.user.id);
    return ApiResponse.ok(data, "User financial backup exported successfully").send(
      res,
    );
  },
);
