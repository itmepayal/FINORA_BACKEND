import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as dashboardService from "../services/dashboard.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  DashboardCashflowQuery,
  DashboardOverviewQuery,
} from "../validators/dashboard.validator";

export const getDashboardOverviewHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await dashboardService.getDashboardOverview(
      req.user.id,
      req.query as unknown as DashboardOverviewQuery,
    );
    return ApiResponse.ok(data, "Dashboard overview fetched successfully").send(
      res,
    );
  },
);

export const getDashboardCashflowHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await dashboardService.getDashboardCashflow(
      req.user.id,
      req.query as unknown as DashboardCashflowQuery,
    );
    return ApiResponse.ok(data, "Dashboard cashflow fetched successfully").send(
      res,
    );
  },
);
