import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as accountService from "../services/account.service";
import { computeAccountsSummary } from "../services/accountBalance.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";

export const getAccountsSummaryHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const includeArchived = req.query.includeArchived === "true";
    const data = await computeAccountsSummary(req.user.id, includeArchived);
    return ApiResponse.ok(data, "Accounts summary fetched successfully").send(
      res,
    );
  },
);

export const listAccountsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const includeArchived = req.query.includeArchived === "true";
    const data = await accountService.listAccounts(
      req.user.id,
      includeArchived,
    );
    return ApiResponse.ok(data, "Accounts fetched successfully").send(res);
  },
);

export const createAccountHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await accountService.createAccount(req.user.id, req.body);
    return ApiResponse.created(data, "Account created successfully").send(res);
  },
);

export const updateAccountHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await accountService.updateAccount(
      req.user.id,
      req.params.id as string,
      req.body,
    );
    return ApiResponse.updated(data, "Account updated successfully").send(res);
  },
);

export const deleteAccountHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    await accountService.deleteAccount(req.user.id, req.params.id as string);
    return ApiResponse.deleted("Account deleted successfully").send(res);
  },
);

export const transferAccountsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await accountService.transferBetweenAccounts(
      req.user.id,
      req.body,
    );
    return ApiResponse.created(data, "Transfer completed successfully").send(
      res,
    );
  },
);
