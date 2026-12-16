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

const recurrenceEnum = z.enum(["monthly", "weekly", "yearly", "once"]);

export const createBillSchema = z.object({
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
  isSubscription: z.boolean().default(false),
  reminderDays: z.number().int().min(0).max(60).default(3),
  accountId: z
    .string()
    .regex(objectIdRegex, "Invalid accountId format")
    .nullable()
    .optional(),
});

export const updateBillSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    amount: positiveMoneySchema.optional(),
    dueDate: isoDateString.optional(),
    recurrence: recurrenceEnum.optional(),
    isSubscription: z.boolean().optional(),
    reminderDays: z.number().int().min(0).max(60).optional(),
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

export type CreateBillInput = z.infer<typeof createBillSchema>;
export type UpdateBillInput = z.infer<typeof updateBillSchema>;
export type ListBillsQuery = z.infer<typeof listBillsQuerySchema>;
export type UpcomingBillsQuery = z.infer<typeof upcomingBillsQuerySchema>;
export type PayBillInput = z.infer<typeof payBillSchema>;
