import { z } from "zod";

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const updateNotificationPreferencesSchema = z.object({
  notifications: z.boolean(),
});

export const registerDeviceSchema = z.object({
  deviceId: z.string().trim().min(2).max(128),
  pushToken: z.string().trim().min(10).max(512),
  provider: z.enum(["fcm", "expo"]).default("expo"),
  platform: z.enum(["android", "ios", "web"]).default("android"),
  appVersion: z.string().trim().max(32).nullable().optional(),
});

export const deviceIdParamSchema = z.object({
  deviceId: z.string().trim().min(2).max(128),
});

export const testNotificationSchema = z.object({
  title: z.string().trim().min(1).max(120).default("Finora Test Alert"),
  body: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .default("Push notifications are connected and working."),
  route: z.string().trim().max(120).default("/screens/notifications"),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;
export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
export type TestNotificationInput = z.infer<typeof testNotificationSchema>;
