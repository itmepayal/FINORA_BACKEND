import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import { executeTransfer } from "../services/transfer.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";

export const createTransferHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const idempotencyKey = req.header("Idempotency-Key") ?? "";
    const result = await executeTransfer(req.user.id, idempotencyKey, req.body);

    if (result.replay) {
      res.setHeader("Idempotent-Replay", "true");
      return ApiResponse.ok(
        {
          transfer: result.transfer,
          accounts: result.accounts,
          summary: result.summary,
        },
        "Transfer replayed idempotently",
      ).send(res);
    }

    return ApiResponse.created(
      {
        transfer: result.transfer,
        accounts: result.accounts,
        summary: result.summary,
      },
      "Transfer completed successfully",
    ).send(res);
  },
);
