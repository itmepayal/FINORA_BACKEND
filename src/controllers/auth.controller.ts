import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as authService from "../services/auth.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";

export const registerHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const result = await authService.registerLocalUser({
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      deviceId: req.body.deviceId,
    });
    return ApiResponse.created(result, "Account registered successfully").send(
      res,
    );
  },
);

export const loginHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const result = await authService.loginLocalUser({
      email: req.body.email,
      password: req.body.password,
      deviceId: req.body.deviceId,
    });
    return ApiResponse.ok(result, "Login successful").send(res);
  },
);

export const googleLoginHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const result = await authService.loginWithGoogleFirebase({
      idToken: req.body.idToken,
      deviceId: req.body.deviceId,
    });
    return ApiResponse.ok(result, "Google authentication successful").send(res);
  },
);

export const firebaseLoginHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authenticated Firebase user missing");
    }

    const result = await authService.issueAuthSession({
      userId: req.user.id,
      email: req.user.email,
      role: req.user.role,
      firebaseUid: req.user.firebaseUid,
      deviceId: req.body?.deviceId,
    });

    return ApiResponse.ok(result, "Authentication successful").send(res);
  },
);

export const refreshTokenHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const result = await authService.refreshAuthSession(
      req.body.refreshToken,
      req.body.deviceId,
    );
    return ApiResponse.ok(result, "Token refreshed successfully").send(res);
  },
);

export const logoutHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    await authService.logoutAuthSession({
      userId: req.user.id,
      accessJti: req.user.jti,
      refreshToken: req.body?.refreshToken,
    });

    return ApiResponse.ok(null, "Logged out successfully").send(res);
  },
);

export const logoutAllHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    await authService.logoutAllAuthSessions({
      userId: req.user.id,
      accessJti: req.user.jti,
    });

    return ApiResponse.ok(
      null,
      "All active sessions revoked successfully",
    ).send(res);
  },
);

export const listSessionsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    const sessions = await authService.listActiveSessions(req.user.id);
    return ApiResponse.ok(
      { sessions },
      "Active sessions fetched successfully",
    ).send(res);
  },
);

export const revokeSessionHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    await authService.revokeSessionById(req.user.id, String(req.params.id));
    return ApiResponse.ok(null, "Session revoked successfully").send(res);
  },
);

export const forgotPasswordHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    await authService.requestPasswordReset(req.body.email);
    return ApiResponse.ok(
      null,
      "If an account is associated with that email, recovery instructions have been sent.",
    ).send(res);
  },
);

export const resetPasswordHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    await authService.resetPasswordWithToken(req.body.token, req.body.password);
    return ApiResponse.ok(null, "Password has been reset successfully").send(
      res,
    );
  },
);

export const changePasswordHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      throw ApiError.unauthorized("Authentication required");
    }

    await authService.changeUserPassword(
      req.user.id,
      req.body.currentPassword,
      req.body.newPassword,
    );
    return ApiResponse.ok(null, "Password changed successfully").send(res);
  },
);
