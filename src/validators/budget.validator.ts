import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const moneySchema = z
  .number()
  .finite("Amount must be a finite number")
  .positive("Budget limitAmount must be greater than 0")
  .refine(
    (val) => Math.round(val * 100) === Number((val * 100).toFixed(6)),
    "Amount can have at most 2 decimal places",
  );

const periodEnum = z.enum([
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
  "custom",
]);

const isoDateString = z
  .string()
  .datetime({ offset: true })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

export const createBudgetSchema = z
  .object({
    scopeType: z.enum(["categories", "all"]).optional(),
    categoryIds: z
      .array(z.string().regex(objectIdRegex, "Invalid categoryId format"))
      .optional(),
    categoryId: z
      .string()
      .regex(objectIdRegex, "Invalid categoryId format")
      .nullable()
      .optional(),
    name: z.string().trim().min(1).max(80).nullable().optional(),
    limitAmount: moneySchema,
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
      .default("INR"),
    period: periodEnum.default("monthly"),
    alertThresholdPercent: z.number().int().min(1).max(100).default(80),
    alertThresholds: z
      .array(z.number().int().min(1).max(200))
      .min(1)
      .max(10)
      .default([50, 75, 90, 100]),
    isActive: z.boolean().default(true),
    startDate: isoDateString.nullable().optional(),
    endDate: isoDateString.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.scopeType === "categories" &&
      (!data.categoryIds || data.categoryIds.length === 0) &&
      !data.categoryId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select at least one category for category-scoped budgets",
        path: ["categoryIds"],
      });
    }
    if (data.period === "custom" && (!data.startDate || !data.endDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "startDate and endDate are required for custom period budgets",
        path: ["startDate"],
      });
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate);
      const end = new Date(data.endDate);
      if (
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        end < start
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "endDate must be on or after startDate",
          path: ["endDate"],
        });
      }
    }
  });

export const updateBudgetSchema = z
  .object({
    scopeType: z.enum(["categories", "all"]).optional(),
    categoryIds: z
      .array(z.string().regex(objectIdRegex, "Invalid categoryId format"))
      .optional(),
    categoryId: z
      .string()
      .regex(objectIdRegex, "Invalid categoryId format")
      .nullable()
      .optional(),
    name: z.string().trim().min(1).max(80).nullable().optional(),
    limitAmount: moneySchema.optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
      .optional(),
    period: periodEnum.optional(),
    alertThresholdPercent: z.number().int().min(1).max(100).optional(),
    alertThresholds: z
      .array(z.number().int().min(1).max(200))
      .min(1)
      .max(10)
      .optional(),
    isActive: z.boolean().optional(),
    startDate: isoDateString.nullable().optional(),
    endDate: isoDateString.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update",
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate);
      const end = new Date(data.endDate);
      if (
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        end < start
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "endDate must be on or after startDate",
          path: ["endDate"],
        });
      }
    }
  });

export const listBudgetsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  period: periodEnum.optional(),
  categoryId: z
    .string()
    .regex(objectIdRegex, "Invalid categoryId format")
    .optional(),
  status: z.enum(["ok", "warning", "exceeded"]).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  search: z.string().trim().max(80).optional(),
  sortBy: z
    .enum(["createdAt", "limitAmount", "utilization"])
    .default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).optional(),
});

export const budgetSummaryQuerySchema = z.object({
  period: periodEnum.optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).optional(),
});

export const budgetTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  startDate: isoDateString.optional(),
  endDate: isoDateString.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export type CreateBudgetInput = z.infer<typeof createBudgetSchema>;
export type UpdateBudgetInput = z.infer<typeof updateBudgetSchema>;
export type ListBudgetsQuery = z.infer<typeof listBudgetsQuerySchema>;
export type BudgetSummaryQuery = z.infer<typeof budgetSummaryQuerySchema>;
export type BudgetTransactionsQuery = z.infer<
  typeof budgetTransactionsQuerySchema
>;
