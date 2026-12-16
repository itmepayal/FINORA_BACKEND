import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const attachmentIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "id must be a valid ObjectId"),
});

export const listAttachmentsQuerySchema = z.object({
  transactionId: z
    .string()
    .regex(objectIdRegex, "transactionId must be a valid ObjectId")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createAttachmentBodySchema = z.object({
  transactionId: z
    .string()
    .regex(objectIdRegex, "transactionId must be a valid ObjectId"),
});

export type ListAttachmentsQuery = z.infer<typeof listAttachmentsQuerySchema>;
export type CreateAttachmentBody = z.infer<typeof createAttachmentBodySchema>;
