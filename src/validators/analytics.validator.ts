import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const analyticsOverviewQuerySchema = z
  .object({
    period: z.enum(["month", "6m", "year", "custom"]).default("6m"),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    accountId: z
      .string()
      .regex(objectIdRegex, "accountId must be a valid ObjectId")
      .optional(),
    categoryId: z
      .string()
      .regex(objectIdRegex, "categoryId must be a valid ObjectId")
      .optional(),
  })
  .refine(
    (data) =>
      data.period !== "custom" || (Boolean(data.startDate) && Boolean(data.endDate)),
    {
      message: "startDate and endDate are required when period is custom",
      path: ["startDate"],
    },
  )
  .refine(
    (data) => {
      if (!data.startDate || !data.endDate) return true;
      return new Date(data.startDate) <= new Date(data.endDate);
    },
    {
      message: "startDate must be before or equal to endDate",
      path: ["endDate"],
    },
  );

export const moneyHealthQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
});

export const cashflowForecastQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
});

export const unusualSpendingQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
  thresholdPct: z.coerce.number().min(10).max(500).default(35),
});

export const monthlyReportQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
});

export type AnalyticsOverviewQuery = z.infer<typeof analyticsOverviewQuerySchema>;
export type MoneyHealthQuery = z.infer<typeof moneyHealthQuerySchema>;
export type CashflowForecastQuery = z.infer<typeof cashflowForecastQuerySchema>;
export type UnusualSpendingQuery = z.infer<typeof unusualSpendingQuerySchema>;
export type MonthlyReportQuery = z.infer<typeof monthlyReportQuerySchema>;
