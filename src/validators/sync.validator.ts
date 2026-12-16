import { z } from "zod";

export const syncStatusQuerySchema = z.object({
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export const syncPullQuerySchema = z.object({
  deviceId: z.string().trim().min(1, "deviceId is required").max(128),
  since: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const syncCheckpointBodySchema = z.object({
  deviceId: z.string().trim().min(1, "deviceId is required").max(128),
  syncedAt: z.string().datetime().optional(),
});

export type SyncStatusQuery = z.infer<typeof syncStatusQuerySchema>;
export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;
export type SyncCheckpointBody = z.infer<typeof syncCheckpointBodySchema>;
