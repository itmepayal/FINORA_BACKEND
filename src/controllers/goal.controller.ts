import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as goalService from "../services/goal.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  ListGoalContributionsQuery,
  ListGoalsQuery,
} from "../validators/goal.validator";

export const createGoalHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.createGoal(req.user.id, req.body);
    return ApiResponse.created(data, "Financial goal created successfully").send(res);
  },
);

export const listGoalsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.listGoals(
      req.user.id,
      req.query as unknown as ListGoalsQuery,
    );
    return ApiResponse.ok(data, "Financial goals fetched successfully").send(res);
  },
);

export const getGoalByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.getGoalById(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Financial goal fetched successfully").send(res);
  },
);

export const updateGoalHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.updateGoal(
      req.user.id,
      req.params.id as string,
      req.body,
    );
    return ApiResponse.updated(data, "Financial goal updated successfully").send(res);
  },
);

export const deleteGoalHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    await goalService.deleteGoal(req.user.id, req.params.id as string);
    return ApiResponse.deleted("Financial goal deleted successfully").send(res);
  },
);

export const contributeGoalHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key") ?? req.header("idempotency-key");
    const data = await goalService.contributeToGoal(
      req.user.id,
      req.params.id as string,
      {
        ...req.body,
        ...(headerKey && !req.body?.idempotencyKey ? { idempotencyKey: headerKey } : {}),
      },
    );
    return ApiResponse.created(data, "Goal contribution recorded successfully").send(res);
  },
);

export const deleteGoalContributionHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.deleteGoalContribution(
      req.user.id,
      req.params.id as string,
      req.params.contributionId as string,
    );
    return ApiResponse.ok(data, "Goal contribution deleted successfully").send(res);
  },
);

export const listGoalContributionsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.listGoalContributions(
      req.user.id,
      req.params.id as string,
      req.query as unknown as ListGoalContributionsQuery,
    );
    return ApiResponse.ok(data, "Goal contributions fetched successfully").send(res);
  },
);

export const getGoalProgressHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.getGoalProgress(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Goal progress fetched successfully").send(res);
  },
);

export const updateGoalStatusHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await goalService.updateGoalStatus(
      req.user.id,
      req.params.id as string,
      req.body,
    );
    return ApiResponse.updated(data, "Goal status updated successfully").send(res);
  },
);
