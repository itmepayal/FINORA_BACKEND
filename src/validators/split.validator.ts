import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const splitIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "id must be a valid ObjectId"),
});

export const splitShareParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "id must be a valid ObjectId"),
  shareId: z.string().regex(objectIdRegex, "shareId must be a valid ObjectId"),
});

export const listSplitsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["all", "unsettled", "settled"]).default("all"),
  direction: z.enum(["all", "receive", "pay"]).default("all"),
});

const shareInputSchema = z.object({
  participantName: z
    .string()
    .trim()
    .min(1, "Participant name is required")
    .max(80),
  amount: z.coerce.number().finite().min(0).optional(),
  percentage: z.coerce.number().finite().min(0).max(100).optional(),
  direction: z.enum(["receive", "pay"]).default("receive"),
  settled: z.boolean().optional(),
});

export const createSplitSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  totalAmount: z.coerce
    .number()
    .finite()
    .gt(0, "totalAmount must be greater than 0"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  splitMode: z.enum(["equal", "custom", "percentage"]).default("equal"),
  expenseDate: z.string().datetime().optional(),
  accountId: z
    .string()
    .regex(objectIdRegex, "accountId must be a valid ObjectId")
    .nullable()
    .optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  shares: z
    .array(shareInputSchema)
    .min(1, "At least one participant share is required")
    .max(50),
});

export const updateSplitSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    totalAmount: z.coerce.number().finite().gt(0).optional(),
    splitMode: z.enum(["equal", "custom", "percentage"]).optional(),
    expenseDate: z.string().datetime().optional(),
    shares: z.array(shareInputSchema).min(1).max(50).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const settleShareSchema = z.object({
  settled: z.boolean().default(true),
  amount: z.coerce
    .number()
    .finite()
    .positive("Settlement amount must be greater than 0")
    .optional(),
  accountId: z
    .string()
    .regex(objectIdRegex, "accountId must be a valid ObjectId")
    .nullable()
    .optional(),
  settledAt: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export type ListSplitsQuery = z.infer<typeof listSplitsQuerySchema>;
export type CreateSplitInput = z.infer<typeof createSplitSchema>;
export type UpdateSplitInput = z.infer<typeof updateSplitSchema>;
export type SettleShareInput = z.infer<typeof settleShareSchema>;
