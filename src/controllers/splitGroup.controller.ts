import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as splitGroupService from "../services/splitGroup.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import type {
  AddParticipantsInput,
  CreateGroupExpenseInput,
  CreateGroupInput,
  CreateSettlementInput,
  GroupActivityQuery,
  GroupReportQuery,
  ListGroupExpensesQuery,
  ListGroupsQuery,
  ListSettlementsQuery,
  RejectSettlementInput,
  UpdateGroupExpenseInput,
  UpdateGroupInput,
} from "../validators/splitGroup.validator";

export const createGroupHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.createSplitGroup(
      req.user.id,
      req.body as CreateGroupInput,
    );
    return ApiResponse.created(data, "Split group created successfully").send(res);
  },
);

export const listGroupsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.listSplitGroups(
      req.user.id,
      req.query as unknown as ListGroupsQuery,
    );
    return ApiResponse.ok(data, "Split groups fetched successfully").send(res);
  },
);

export const getGroupDetailsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getSplitGroupDetails(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Split group fetched successfully").send(res);
  },
);

export const updateGroupHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.updateSplitGroup(
      String(req.params.groupId),
      req.user.id,
      req.body as UpdateGroupInput,
    );
    return ApiResponse.ok(data, "Split group updated successfully").send(res);
  },
);

export const archiveGroupHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.archiveSplitGroup(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Split group archived successfully").send(res);
  },
);

export const listParticipantsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.listGroupParticipants(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Group participants fetched successfully").send(res);
  },
);

export const addParticipantsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.addGroupParticipants(
      String(req.params.groupId),
      req.user.id,
      req.body as AddParticipantsInput,
    );
    return ApiResponse.ok(data, "Participants added successfully").send(res);
  },
);

export const removeParticipantHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.removeOrLeaveGroupParticipant(
      String(req.params.groupId),
      req.user.id,
      String(req.params.userId),
    );
    return ApiResponse.ok(data, "Participant updated successfully").send(res);
  },
);

export const createGroupExpenseHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const idempotencyHeader = req.header("Idempotency-Key");
    const body = req.body as CreateGroupExpenseInput;
    const data = await splitGroupService.createGroupExpense(
      String(req.params.groupId),
      req.user.id,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? idempotencyHeader ?? undefined,
      },
    );
    return ApiResponse.created(data, "Group expense created successfully").send(res);
  },
);

export const listGroupExpensesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.listGroupExpenses(
      String(req.params.groupId),
      req.user.id,
      req.query as unknown as ListGroupExpensesQuery,
    );
    return ApiResponse.ok(data, "Group expenses fetched successfully").send(res);
  },
);

export const getGroupExpenseByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupExpenseById(
      String(req.params.expenseId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Group expense fetched successfully").send(res);
  },
);

export const updateGroupExpenseHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.updateGroupExpense(
      String(req.params.expenseId),
      req.user.id,
      req.body as UpdateGroupExpenseInput,
    );
    return ApiResponse.ok(data, "Group expense updated successfully").send(res);
  },
);

export const voidGroupExpenseHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.voidGroupExpense(
      String(req.params.expenseId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Group expense voided successfully").send(res);
  },
);

export const getGroupBalancesHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupBalances(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Group balances fetched successfully").send(res);
  },
);

export const getGroupSummaryHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupSummary(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Group summary fetched successfully").send(res);
  },
);

export const getGroupSimplifiedSettlementsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupSimplifiedSettlements(
      String(req.params.groupId),
      req.user.id,
    );
    return ApiResponse.ok(
      data,
      "Simplified settlements calculated successfully",
    ).send(res);
  },
);

export const createSettlementHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const idempotencyHeader = req.header("Idempotency-Key");
    const body = req.body as CreateSettlementInput;
    const data = await splitGroupService.createGroupSettlement(
      String(req.params.groupId),
      req.user.id,
      {
        ...body,
        idempotencyKey: body.idempotencyKey ?? idempotencyHeader ?? undefined,
      },
    );
    return ApiResponse.created(data, "Settlement created successfully").send(res);
  },
);

export const listSettlementsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.listGroupSettlements(
      String(req.params.groupId),
      req.user.id,
      req.query as unknown as ListSettlementsQuery,
    );
    return ApiResponse.ok(data, "Group settlements fetched successfully").send(res);
  },
);

export const getSettlementByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getSettlementById(
      String(req.params.settlementId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Settlement fetched successfully").send(res);
  },
);

export const confirmSettlementHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.confirmGroupSettlement(
      String(req.params.settlementId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Settlement confirmed successfully").send(res);
  },
);

export const rejectSettlementHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.rejectGroupSettlement(
      String(req.params.settlementId),
      req.user.id,
      req.body as RejectSettlementInput,
    );
    return ApiResponse.ok(data, "Settlement rejected successfully").send(res);
  },
);

export const cancelSettlementHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.cancelGroupSettlement(
      String(req.params.settlementId),
      req.user.id,
    );
    return ApiResponse.ok(data, "Settlement cancelled successfully").send(res);
  },
);

export const getGroupReportsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupReports(
      String(req.params.groupId),
      req.user.id,
      req.query as unknown as GroupReportQuery,
    );
    return ApiResponse.ok(data, "Group reports fetched successfully").send(res);
  },
);

export const getGroupActivityHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await splitGroupService.getGroupActivity(
      String(req.params.groupId),
      req.user.id,
      req.query as unknown as GroupActivityQuery,
    );
    return ApiResponse.ok(data, "Group activity fetched successfully").send(res);
  },
);
