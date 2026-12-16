import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import * as attachmentService from "../services/attachment.service";
import { ApiError } from "../utils/ApiError";
import { ApiResponse } from "../utils/ApiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import {
  CreateAttachmentBody,
  ListAttachmentsQuery,
} from "../validators/attachment.validator";

export const listAttachmentsHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await attachmentService.listAttachments(
      req.user.id,
      req.query as unknown as ListAttachmentsQuery,
    );
    return ApiResponse.ok(data, "Attachments fetched successfully").send(res);
  },
);

export const getAttachmentByIdHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await attachmentService.getAttachmentById(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Attachment fetched successfully").send(res);
  },
);

export const uploadAttachmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const body = req.body as CreateAttachmentBody;
    const data = await attachmentService.uploadTransactionAttachment(
      req.user.id,
      body.transactionId,
      req.file,
    );
    return ApiResponse.created(data, "Attachment uploaded successfully").send(
      res,
    );
  },
);

export const deleteAttachmentHandler = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Authentication required");
    const data = await attachmentService.deleteAttachment(
      req.user.id,
      String(req.params.id),
    );
    return ApiResponse.ok(data, "Attachment deleted successfully").send(res);
  },
);
