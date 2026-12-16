import { z } from "zod";

export const dashboardOverviewQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be in YYYY-MM format")
    .optional(),
  recentLimit: z.coerce.number().int().min(1).max(20).default(5),
  upcomingDays: z.coerce.number().int().min(1).max(90).default(7),
});

export const dashboardCashflowQuerySchema = z.object({
  range: z.enum(["1W", "1M", "3M", "6M", "1Y"]).default("1M"),
});

export type DashboardOverviewQuery = z.infer<typeof dashboardOverviewQuerySchema>;
export type DashboardCashflowQuery = z.infer<typeof dashboardCashflowQuerySchema>;
