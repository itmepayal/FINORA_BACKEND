import { Request, Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as verificationService from "../services/verification/verification.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";

export const initiateRpdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await verificationService.initiateReversePennyDrop(
      req.user.id,
      req.body.accountId,
    );
    return ApiResponse.created(data, "Reverse Penny Drop initiated").send(res);
  },
);

export const pollRpdStatusHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await verificationService.pollReversePennyDropStatus(
      req.user.id,
      req.params.verificationId as string,
    );
    return ApiResponse.ok(data, "Verification status fetched").send(res);
  },
);

export const cashfreeWebhookHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const rawBody =
      (req as Request & { rawBody?: string }).rawBody ??
      JSON.stringify(req.body ?? {});
    const timestamp = String(req.headers["x-webhook-timestamp"] || "");
    const signature = String(req.headers["x-webhook-signature"] || "");

    const data = await verificationService.handleCashfreeWebhook({
      rawBody,
      timestamp,
      signature,
      payload: (req.body ?? {}) as Record<string, unknown>,
    });

    return ApiResponse.ok(data, "Webhook processed").send(res);
  },
);
