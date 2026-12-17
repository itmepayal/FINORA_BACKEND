import { z } from "zod";

export const updatePreferencesSchema = z
  .object({
    notifications: z.boolean().optional(),
    upiTracking: z.boolean().optional(),
    appLock: z.boolean().optional(),
    hideBalance: z.boolean().optional(),
    cloudBackup: z.boolean().optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .length(3, "Currency must be a 3-letter ISO code")
      .optional(),
    language: z.enum(["en", "hi"]).optional(),
    minBuffer: z.number().finite().min(0, "minBuffer cannot be negative").nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one preference field must be provided",
  });

export const listAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  resourceType: z
    .enum([
      "account",
      "transfer",
      "liability",
      "verification",
      "budget",
      "goal",
      "bill",
    ])
    .optional(),
  action: z.string().trim().min(1).max(80).optional(),
});

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
