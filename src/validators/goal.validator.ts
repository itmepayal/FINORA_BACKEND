import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const positiveMoneySchema = z
  .number()
  .finite("Amount must be a finite number")
  .positive("Amount must be greater than 0")
  .refine(
    (val) => Math.round(val * 100) === Number((val * 100).toFixed(6)),
    "Amount can have at most 2 decimal places",
  );

const isoDateString = z
  .string()
  .datetime({ offset: true })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

export const createGoalSchema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(40),
  targetAmount: positiveMoneySchema,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .default("INR"),
  monthlyContribution: z
    .number()
    .finite()
    .min(0, "monthlyContribution cannot be negative")
    .nullable()
    .optional(),
  targetDate: isoDateString.nullable().optional(),
  icon: z.string().trim().min(1).max(40).default("target"),
});

export const updateGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    targetAmount: positiveMoneySchema.optional(),
    monthlyContribution: z.number().finite().min(0).nullable().optional(),
    targetDate: isoDateString.nullable().optional(),
    icon: z.string().trim().min(1).max(40).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update",
  });

export const listGoalsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["active", "completed", "archived"]).optional(),
  search: z.string().trim().max(40).optional(),
  sortBy: z.enum(["createdAt", "targetAmount", "progress"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).optional(),
});

export const goalContributionParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "Invalid goal ID"),
  contributionId: z.string().regex(objectIdRegex, "Invalid contribution ID"),
});

export const contributeGoalSchema = z.object({
  accountId: z.string().regex(objectIdRegex, "Invalid accountId format"),
  amount: positiveMoneySchema,
  direction: z.enum(["allocate", "release"]).default("allocate"),
  note: z.string().trim().max(200).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  confirmOverTarget: z.boolean().optional(),
});

export const listGoalContributionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  direction: z.enum(["allocate", "release"]).optional(),
});

export const updateGoalStatusSchema = z.object({
  status: z.enum(["active", "completed", "archived"]),
  archiveAction: z.enum(["release", "keep_reserved"]).optional(),
});

export type CreateGoalInput = z.infer<typeof createGoalSchema>;
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;
export type ListGoalsQuery = z.infer<typeof listGoalsQuerySchema>;
export type ContributeGoalInput = z.infer<typeof contributeGoalSchema>;
export type ListGoalContributionsQuery = z.infer<typeof listGoalContributionsQuerySchema>;
export type UpdateGoalStatusInput = z.infer<typeof updateGoalStatusSchema>;
