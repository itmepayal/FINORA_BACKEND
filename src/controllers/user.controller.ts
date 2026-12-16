import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as userService from "../services/user.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";

export const getMyProfileHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    const profile = await userService.getMyProfile(req.user.id);
    return ApiResponse.ok(profile, "User profile fetched successfully").send(
      res,
    );
  },
);

export const updateMyProfileHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    const updated = await userService.updateMyProfile(req.user.id, req.body);
    return ApiResponse.updated(
      updated,
      "User profile updated successfully",
    ).send(res);
  },
);

export const deleteMyAccountHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    await userService.softDeleteMyAccount(req.user.id);
    return ApiResponse.deleted("Account deactivated successfully").send(res);
  },
);

export const uploadMyAvatarHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    const result = await userService.uploadMyAvatar(req.user.id, req.file);
    return ApiResponse.ok(result, "Avatar updated successfully").send(res);
  },
);
