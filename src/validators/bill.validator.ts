import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const positiveMoneySchema = z
  .number()
  .finite("Amount must be a finite number")
  .positive("Bill amount must be greater than 0")
  .refine(
    (val) => Math.round(val * 100) === Number((val * 100).toFixed(6)),
    "Amount can have at most 2 decimal places",
  );

const isoDateString = z
  .string()
  .datetime({ offset: true })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));

export const MAX_BILL_REMINDER_DAYS = 60;

const recurrenceEnum = z.enum([
  "monthly",
  "weekly",
  "biweekly",
  "quarterly",
  "half_yearly",
  "yearly",
  "custom",
  "once",
]);

export const createBillSchema = z
  .object({
    name: z.string().trim().min(1, "Bill name is required").max(120),
    amount: positiveMoneySchema,
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
      .default("INR"),
    dueDate: isoDateString,
    recurrence: recurrenceEnum.default("monthly"),
    intervalDays: z.number().int().min(1).max(3650).nullable().optional(),
    intervalMonths: z.number().int().min(1).max(120).nullable().optional(),
    endOfMonth: z.boolean().optional(),
    maxOccurrences: z.number().int().min(1).max(1000).nullable().optional(),
    endDate: isoDateString.nullable().optional(),
    trialEndsAt: isoDateString.nullable().optional(),
    isSubscription: z.boolean().default(false),
    reminderDays: z.number().int().min(0).max(MAX_BILL_REMINDER_DAYS).default(3),
    vendor: z.string().trim().max(100).nullable().optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    icon: z.string().trim().max(40).nullable().optional(),
    category: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    accountId: z
      .string()
      .regex(objectIdRegex, "Invalid accountId format")
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      data.recurrence !== "custom" ||
      (typeof data.intervalDays === "number" && data.intervalDays > 0) ||
      (typeof data.intervalMonths === "number" && data.intervalMonths > 0),
    {
      message: "Custom recurrence requires intervalDays or intervalMonths",
    },
  );

export const updateBillSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    amount: positiveMoneySchema.optional(),
    dueDate: isoDateString.optional(),
    recurrence: recurrenceEnum.optional(),
    intervalDays: z.number().int().min(1).max(3650).nullable().optional(),
    intervalMonths: z.number().int().min(1).max(120).nullable().optional(),
    endOfMonth: z.boolean().optional(),
    maxOccurrences: z.number().int().min(1).max(1000).nullable().optional(),
    endDate: isoDateString.nullable().optional(),
    trialEndsAt: isoDateString.nullable().optional(),
    isSubscription: z.boolean().optional(),
    reminderDays: z.number().int().min(0).max(MAX_BILL_REMINDER_DAYS).optional(),
    vendor: z.string().trim().max(100).nullable().optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    icon: z.string().trim().max(40).nullable().optional(),
    category: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    accountId: z
      .string()
      .regex(objectIdRegex, "Invalid accountId format")
      .nullable()
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update",
  });

export const listBillsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["upcoming", "paid"]).optional(),
  recurrence: recurrenceEnum.optional(),
  isSubscription: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  subscriptionStatus: z.enum(["active", "paused", "cancelled"]).optional(),
  overdue: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(["dueDate", "amount", "createdAt"]).default("dueDate"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export const upcomingBillsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const payBillSchema = z.object({
  accountId: z
    .string()
    .regex(objectIdRegex, "Invalid accountId format")
    .optional(),
  paidAt: isoDateString.optional(),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const snoozeBillSchema = z.object({
  snoozeDays: z.number().int().min(1).max(30).default(1),
});

export const cancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(200).nullable().optional(),
});

export type CreateBillInput = z.infer<typeof createBillSchema>;
export type UpdateBillInput = z.infer<typeof updateBillSchema>;
export type ListBillsQuery = z.infer<typeof listBillsQuerySchema>;
export type UpcomingBillsQuery = z.infer<typeof upcomingBillsQuerySchema>;
export type PayBillInput = z.infer<typeof payBillSchema>;
