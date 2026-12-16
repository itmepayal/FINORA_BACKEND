import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;
const objectIdSchema = z.string().regex(objectIdRegex, "Must be a valid ObjectId");

export const groupIdParamSchema = z.object({
  groupId: objectIdSchema,
});

export const groupParticipantParamSchema = z.object({
  groupId: objectIdSchema,
  userId: objectIdSchema,
});

export const expenseIdParamSchema = z.object({
  expenseId: objectIdSchema,
});

export const settlementIdParamSchema = z.object({
  settlementId: objectIdSchema,
});

export const listGroupsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["active", "archived", "all"]).default("active"),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, "Group name is required").max(100),
  description: z.string().trim().max(300).optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .default("INR"),
  participantUserIds: z.array(objectIdSchema).max(50).optional(),
});

export const updateGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(300).optional(),
    status: z.enum(["active", "archived"]).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const addParticipantsSchema = z
  .object({
    userId: objectIdSchema.optional(),
    userIds: z.array(objectIdSchema).min(1).max(50).optional(),
  })
  .refine((d) => Boolean(d.userId) || (Array.isArray(d.userIds) && d.userIds.length > 0), {
    message: "userId or userIds is required",
  });

const allocationInputSchema = z.object({
  userId: objectIdSchema,
  amount: z.coerce.number().finite().min(0).optional(),
  percentage: z.coerce.number().finite().min(0).max(100).optional(),
  shares: z.coerce.number().finite().positive().optional(),
});

export const createGroupExpenseSchema = z.object({
  description: z.string().trim().min(1, "Description is required").max(200),
  amount: z.coerce.number().finite().gt(0, "amount must be greater than 0"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  paidByUserId: objectIdSchema.optional(),
  splitMethod: z.enum(["equal", "exact", "percentage", "shares"]).default("equal"),
  expenseDate: z.string().datetime().optional(),
  notes: z.string().trim().max(500).optional(),
  attachmentId: objectIdSchema.nullable().optional(),
  allocations: z.array(allocationInputSchema).min(1).max(50),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const updateGroupExpenseSchema = z
  .object({
    description: z.string().trim().min(1).max(200).optional(),
    amount: z.coerce.number().finite().gt(0).optional(),
    paidByUserId: objectIdSchema.optional(),
    splitMethod: z.enum(["equal", "exact", "percentage", "shares"]).optional(),
    expenseDate: z.string().datetime().optional(),
    notes: z.string().trim().max(500).optional(),
    attachmentId: objectIdSchema.nullable().optional(),
    allocations: z.array(allocationInputSchema).min(1).max(50).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const listGroupExpensesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["active", "voided", "all"]).default("active"),
});

export const createSettlementSchema = z.object({
  fromUserId: objectIdSchema.optional(),
  toUserId: objectIdSchema,
  amount: z.coerce.number().finite().gt(0, "amount must be greater than 0"),
  note: z.string().trim().max(250).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const listSettlementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["pending", "confirmed", "rejected", "cancelled", "all"]).default("all"),
});

export const rejectSettlementSchema = z.object({
  reason: z.string().trim().max(250).optional(),
});

export const groupReportQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
});

export const groupActivityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListGroupsQuery = z.infer<typeof listGroupsQuerySchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type AddParticipantsInput = z.infer<typeof addParticipantsSchema>;
export type CreateGroupExpenseInput = z.infer<typeof createGroupExpenseSchema>;
export type UpdateGroupExpenseInput = z.infer<typeof updateGroupExpenseSchema>;
export type ListGroupExpensesQuery = z.infer<typeof listGroupExpensesQuerySchema>;
export type CreateSettlementInput = z.infer<typeof createSettlementSchema>;
export type ListSettlementsQuery = z.infer<typeof listSettlementsQuerySchema>;
export type RejectSettlementInput = z.infer<typeof rejectSettlementSchema>;
export type GroupReportQuery = z.infer<typeof groupReportQuerySchema>;
export type GroupActivityQuery = z.infer<typeof groupActivityQuerySchema>;
