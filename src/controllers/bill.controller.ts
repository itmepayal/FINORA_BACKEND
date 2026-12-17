import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as billService from "../services/bill.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import { parsePaginationParams } from "../utils/pagination";
import {
  ListBillsQuery,
  UpcomingBillsQuery,
} from "../validators/bill.validator";

export const createBillHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.createBill(req.user.id, req.body);
    return ApiResponse.created(data, "Bill created successfully").send(res);
  },
);

export const listBillsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.listBills(
      req.user.id,
      req.query as unknown as ListBillsQuery,
    );
    return ApiResponse.ok(data, "Bills fetched successfully").send(res);
  },
);

export const getUpcomingBillsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.getUpcomingBills(
      req.user.id,
      req.query as unknown as UpcomingBillsQuery,
    );
    return ApiResponse.ok(data, "Upcoming bills fetched successfully").send(
      res,
    );
  },
);

export const getOverdueBillsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.getOverdueBills(req.user.id);
    return ApiResponse.ok(data, "Overdue bills fetched successfully").send(res);
  },
);

export const getBillHistoryHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const { page, limit } = parsePaginationParams(
      req.query as Record<string, unknown>,
    );
    const data = await billService.getBillHistory(req.user.id, page, limit);
    return ApiResponse.ok(
      data,
      "Bill payment history fetched successfully",
    ).send(res);
  },
);

export const getDeletedBillsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const { page, limit } = parsePaginationParams(
      req.query as Record<string, unknown>,
    );
    const data = await billService.getDeletedBills(req.user.id, page, limit);
    return ApiResponse.ok(
      data,
      "Deleted bills fetched successfully",
    ).send(res);
  },
);

export const getBillByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.getBillById(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Bill fetched successfully").send(res);
  },
);

export const updateBillHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.updateBill(
      req.user.id,
      req.params.id as string,
      req.body,
    );
    return ApiResponse.updated(data, "Bill updated successfully").send(res);
  },
);

export const markBillPaidHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const headerKey = req.header("Idempotency-Key");
    const data = await billService.markBillPaid(
      req.user.id,
      req.params.id as string,
      {
        ...req.body,
        ...(headerKey ? { idempotencyKey: headerKey } : {}),
      },
    );
    return ApiResponse.ok(data, "Bill marked as paid").send(res);
  },
);

export const deleteBillHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    await billService.deleteBill(req.user.id, req.params.id as string);
    return ApiResponse.deleted("Bill deleted successfully").send(res);
  },
);

export const pauseSubscriptionHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.pauseSubscription(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Subscription paused").send(res);
  },
);

export const resumeSubscriptionHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.resumeSubscription(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Subscription resumed").send(res);
  },
);

export const cancelSubscriptionHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.cancelSubscription(
      req.user.id,
      req.params.id as string,
      req.body?.reason ?? null,
    );
    return ApiResponse.ok(data, "Subscription cancelled").send(res);
  },
);

export const restoreBillHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.restoreBill(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Bill restored").send(res);
  },
);

export const snoozeBillHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.snoozeBill(
      req.user.id,
      req.params.id as string,
      req.body?.snoozeDays ?? 1,
    );
    return ApiResponse.ok(data, "Bill reminder snoozed").send(res);
  },
);

export const undoBillPaymentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await billService.undoBillPayment(
      req.user.id,
      req.params.id as string,
    );
    return ApiResponse.ok(data, "Bill payment undone").send(res);
  },
);
