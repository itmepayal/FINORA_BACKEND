import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as splitService from "../services/split.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  CreateSplitInput,
  ListSplitsQuery,
  SettleShareInput,
  UpdateSplitInput,
} from "../validators/split.validator";

export const listSplitsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitService.listSplits(
      req.user.id,
      req.query as unknown as ListSplitsQuery,
    );
    return ApiResponse.ok(data, "Shared expenses fetched successfully").send(
      res,
    );
  },
);

export const getSplitByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitService.getSplitById(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Shared expense fetched successfully").send(
      res,
    );
  },
);

export const createSplitHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as CreateSplitInput;
    const data = await splitService.createSplit(req.user.id, {
      ...body,
      ...(headerKey && !body.idempotencyKey ? { idempotencyKey: headerKey } : {}),
    });
    return ApiResponse.created(data, "Shared expense created successfully").send(
      res,
    );
  },
);

export const updateSplitHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitService.updateSplit(
      req.user.id,
      String(req.params.id),
      req.body as UpdateSplitInput,
    );
    return ApiResponse.ok(data, "Shared expense updated successfully").send(
      res,
    );
  },
);

export const settleSplitShareHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as SettleShareInput;
    const data = await splitService.settleSplitShare(
      req.user.id,
      String(req.params.id),
      String(req.params.shareId),
      {
        ...body,
        ...(headerKey && !body.idempotencyKey ? { idempotencyKey: headerKey } : {}),
      },
    );
    return ApiResponse.ok(data, "Split share updated successfully").send(res);
  },
);

export const deleteSplitHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitService.deleteSplit(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Shared expense deleted successfully").send(
      res,
    );
  },
);
