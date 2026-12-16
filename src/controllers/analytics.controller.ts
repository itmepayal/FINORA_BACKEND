import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as analyticsService from "../services/analytics.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  AnalyticsOverviewQuery,
  CashflowForecastQuery,
  MoneyHealthQuery,
  MonthlyReportQuery,
  UnusualSpendingQuery,
} from "../validators/analytics.validator";

export const getAnalyticsOverviewHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await analyticsService.getAnalyticsOverview(
      req.user.id,
      req.query as unknown as AnalyticsOverviewQuery,
    );
    return ApiResponse.ok(data, "Analytics overview fetched successfully").send(
      res,
    );
  },
);

export const getMoneyHealthHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await analyticsService.getMoneyHealth(
      req.user.id,
      req.query as unknown as MoneyHealthQuery,
    );
    return ApiResponse.ok(data, "Money health score fetched successfully").send(
      res,
    );
  },
);

export const getCashflowForecastHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await analyticsService.getCashflowForecast(
      req.user.id,
      req.query as unknown as CashflowForecastQuery,
    );
    return ApiResponse.ok(data, "Cashflow forecast fetched successfully").send(
      res,
    );
  },
);

export const getUnusualSpendingHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await analyticsService.getUnusualSpending(
      req.user.id,
      req.query as unknown as UnusualSpendingQuery,
    );
    return ApiResponse.ok(
      data,
      "Unusual spending insights fetched successfully",
    ).send(res);
  },
);

export const getMonthlyReportHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await analyticsService.getMonthlyReport(
      req.user.id,
      req.query as unknown as MonthlyReportQuery,
    );
    return ApiResponse.ok(data, "Monthly report fetched successfully").send(
      res,
    );
  },
);
