import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as wealthService from "../services/wealth.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  CreateLiabilityInput,
  CreateWealthItemInput,
  DisposeAssetInput,
  RepayLiabilityInput,
  SellInvestmentInput,
  UpdateLiabilityInput,
  UpdateWealthItemInput,
} from "../validators/wealth.validator";

export const getWealthSummaryHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.getWealthSummary(req.user.id);
    return ApiResponse.ok(data, "Wealth summary fetched successfully").send(
      res,
    );
  },
);

export const listInvestmentsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.listInvestments(req.user.id);
    return ApiResponse.ok(data, "Investments fetched successfully").send(res);
  },
);

export const createInvestmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as CreateWealthItemInput;
    const data = await wealthService.createInvestment(req.user.id, {
      ...body,
      ...(headerKey && !body.idempotencyKey
        ? { idempotencyKey: headerKey }
        : {}),
    });
    return ApiResponse.created(
      data,
      "Investment record created successfully",
    ).send(res);
  },
);

export const sellInvestmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as SellInvestmentInput;
    const data = await wealthService.sellInvestment(
      req.user.id,
      String(req.params.id),
      {
        ...body,
        ...(headerKey && !body.idempotencyKey
          ? { idempotencyKey: headerKey }
          : {}),
      },
    );
    return ApiResponse.ok(data, "Investment sold successfully").send(res);
  },
);

export const updateInvestmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.updateInvestment(
      req.user.id,
      String(req.params.id),
      req.body as UpdateWealthItemInput,
    );
    return ApiResponse.ok(data, "Investment record updated successfully").send(
      res,
    );
  },
);

export const deleteInvestmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.deleteInvestment(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Investment record deleted successfully").send(
      res,
    );
  },
);

export const listAssetsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.listAssets(req.user.id);
    return ApiResponse.ok(data, "Wealth assets fetched successfully").send(res);
  },
);

export const createAssetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as CreateWealthItemInput;
    const data = await wealthService.createAsset(req.user.id, {
      ...body,
      ...(headerKey && !body.idempotencyKey
        ? { idempotencyKey: headerKey }
        : {}),
    });
    return ApiResponse.created(data, "Wealth asset created successfully").send(
      res,
    );
  },
);

export const disposeAssetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as DisposeAssetInput;
    const data = await wealthService.disposeAsset(
      req.user.id,
      String(req.params.id),
      {
        ...body,
        ...(headerKey && !body.idempotencyKey
          ? { idempotencyKey: headerKey }
          : {}),
      },
    );
    return ApiResponse.ok(data, "Wealth asset disposed successfully").send(res);
  },
);

export const updateAssetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.updateAsset(
      req.user.id,
      String(req.params.id),
      req.body as UpdateWealthItemInput,
    );
    return ApiResponse.ok(data, "Wealth asset updated successfully").send(res);
  },
);

export const deleteAssetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.deleteAsset(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Wealth asset deleted successfully").send(res);
  },
);

export const listLiabilitiesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.listLiabilities(req.user.id);
    return ApiResponse.ok(data, "Liabilities fetched successfully").send(res);
  },
);

export const createLiabilityHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as CreateLiabilityInput;
    const data = await wealthService.createLiability(req.user.id, {
      ...body,
      ...(headerKey && !body.idempotencyKey
        ? { idempotencyKey: headerKey }
        : {}),
    });
    return ApiResponse.created(data, "Liability created successfully").send(
      res,
    );
  },
);

export const repayLiabilityHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const body = req.body as RepayLiabilityInput;
    const data = await wealthService.repayLiability(
      req.user.id,
      String(req.params.id),
      {
        ...body,
        ...(headerKey && !body.idempotencyKey
          ? { idempotencyKey: headerKey }
          : {}),
      },
    );
    return ApiResponse.ok(
      data,
      "Liability repayment recorded successfully",
    ).send(res);
  },
);

export const updateLiabilityHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.updateLiability(
      req.user.id,
      String(req.params.id),
      req.body as UpdateLiabilityInput,
    );
    return ApiResponse.ok(data, "Liability updated successfully").send(res);
  },
);

export const deleteLiabilityHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await wealthService.deleteLiability(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Liability deleted successfully").send(res);
  },
);
