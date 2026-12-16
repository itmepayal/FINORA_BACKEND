import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as budgetService from "../services/budget.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  BudgetSummaryQuery,
  BudgetTransactionsQuery,
  ListBudgetsQuery,
} from "../validators/budget.validator";

export const createBudgetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.createBudget(req.user.id, req.body);
    return ApiResponse.created(data, "Budget created successfully").send(res);
  },
);

export const listBudgetsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.listBudgets(
      req.user.id,
      req.query as unknown as ListBudgetsQuery,
    );
    return ApiResponse.ok(data, "Budgets fetched successfully").send(res);
  },
);

export const getBudgetSummaryHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.getBudgetSummary(
      req.user.id,
      req.query as unknown as BudgetSummaryQuery,
    );
    return ApiResponse.ok(data, "Budget summary fetched successfully").send(
      res,
    );
  },
);

export const getBudgetAlertsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.getBudgetAlerts(req.user.id);
    return ApiResponse.ok(data, "Budget alerts fetched successfully").send(res);
  },
);

export const getBudgetByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.getBudgetById(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Budget fetched successfully").send(res);
  },
);

export const getBudgetProgressHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.getBudgetProgress(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Budget progress fetched successfully").send(
      res,
    );
  },
);

export const getBudgetTransactionsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.getBudgetTransactions(
      req.user.id,
      req.params.id as string,
      req.query as unknown as BudgetTransactionsQuery,
    );
    return ApiResponse.ok(
      data,
      "Budget transactions fetched successfully",
    ).send(res);
  },
);

export const updateBudgetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await budgetService.updateBudget(
      req.user.id,
      req.params.id as string,
      req.body,
    );
    return ApiResponse.updated(data, "Budget updated successfully").send(res);
  },
);

export const deleteBudgetHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    await budgetService.deleteBudget(req.user.id, req.params.id as string);
    return ApiResponse.deleted("Budget deleted successfully").send(res);
  },
);
