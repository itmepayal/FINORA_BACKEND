import { getMessaging } from "firebase-admin/messaging";
import { getFirebaseAdmin } from "../config/firebase";
import logger from "../config/logger.config";
import { INotificationDevice, NotificationDeviceModel } from "../models";

export interface PushDispatchPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
  channelId?: string;
  ttlSeconds?: number;
  collapseKey?: string;
}

export function resolveCategoryTtlSeconds(category: string): number {
  switch (category) {
    case "security":
    case "verification":
      return 900; // 15 minutes
    case "transaction":
    case "transfer":
      return 21600; // 6 hours
    case "budget":
    case "goal":
      return 86400; // 24 hours
    case "bill":
      return 172800; // 48 hours
    default:
      return 43200; // 12 hours
  }
}

export interface PushDispatchResult {
  sentCount: number;
  failedCount: number;
  invalidTokens: string[];
  errors: string[];
}

const FCM_INVALID_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

async function deactivateInvalidTokens(tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  await NotificationDeviceModel.updateMany(
    { pushToken: { $in: tokens } },
    { $set: { isActive: false } },
  )
    .exec()
    .catch(() => undefined);
}

async function sendViaFcm(
  tokens: string[],
  payload: PushDispatchPayload,
): Promise<PushDispatchResult> {
  if (tokens.length === 0) {
    return { sentCount: 0, failedCount: 0, invalidTokens: [], errors: [] };
  }

  const app = getFirebaseAdmin();
  if (!app) {
    return {
      sentCount: 0,
      failedCount: tokens.length,
      invalidTokens: [],
      errors: ["Firebase Admin SDK is not initialized"],
    };
  }

  const ttlMs = (payload.ttlSeconds ?? 43200) * 1000;
  const messaging = getMessaging(app);
  const response = await messaging.sendEachForMulticast({
    tokens,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: payload.data ?? {},
    android: {
      priority: "high",
      ttl: ttlMs,
      ...(payload.collapseKey ? { collapseKey: payload.collapseKey } : {}),
      notification: {
        channelId: payload.channelId ?? "finora_default",
        sound: "default",
      },
    },
  });

  const invalidTokens: string[] = [];
  const errors: string[] = [];

  response.responses.forEach((resp, idx) => {
    if (!resp.success && resp.error) {
      const code = resp.error.code;
      if (code && FCM_INVALID_CODES.has(code)) {
        invalidTokens.push(tokens[idx]);
      }
      errors.push(resp.error.message || code || "FCM delivery error");
    }
  });

  await deactivateInvalidTokens(invalidTokens);

  return {
    sentCount: response.successCount,
    failedCount: response.failureCount,
    invalidTokens,
    errors,
  };
}

async function sendViaExpoPush(
  tokens: string[],
  payload: PushDispatchPayload,
): Promise<PushDispatchResult> {
  if (tokens.length === 0) {
    return { sentCount: 0, failedCount: 0, invalidTokens: [], errors: [] };
  }

  const messages = tokens.map((to) => ({
    to,
    sound: "default",
    title: payload.title,
    body: payload.body,
    data: payload.data ?? {},
    priority: "high",
    channelId: payload.channelId ?? "finora_default",
  }));

  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return {
        sentCount: 0,
        failedCount: tokens.length,
        invalidTokens: [],
        errors: [`Expo Push HTTP ${res.status}`],
      };
    }

    const body = (await res.json().catch(() => null)) as {
      data?: Array<{
        status?: string;
        message?: string;
        details?: { error?: string };
      }>;
    } | null;

    let sentCount = 0;
    let failedCount = 0;
    const invalidTokens: string[] = [];
    const errors: string[] = [];

    (body?.data ?? []).forEach((ticket, idx) => {
      if (ticket.status === "ok") {
        sentCount += 1;
      } else {
        failedCount += 1;
        if (ticket.details?.error === "DeviceNotRegistered") {
          invalidTokens.push(tokens[idx]);
        }
        if (ticket.message) errors.push(ticket.message);
      }
    });

    await deactivateInvalidTokens(invalidTokens);

    return { sentCount, failedCount, invalidTokens, errors };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Expo push failed";
    logger.warn("Expo push delivery failed", { error: msg });
    return {
      sentCount: 0,
      failedCount: tokens.length,
      invalidTokens: [],
      errors: [msg],
    };
  }
}

export async function sendPushToDevices(
  devices: Pick<INotificationDevice, "pushToken" | "provider">[],
  payload: PushDispatchPayload,
): Promise<PushDispatchResult> {
  const fcmTokens = devices
    .filter((d) => d.provider === "fcm")
    .map((d) => d.pushToken);
  const expoTokens = devices
    .filter((d) => d.provider === "expo")
    .map((d) => d.pushToken);

  const [fcmRes, expoRes] = await Promise.all([
    sendViaFcm(fcmTokens, payload),
    sendViaExpoPush(expoTokens, payload),
  ]);

  return {
    sentCount: fcmRes.sentCount + expoRes.sentCount,
    failedCount: fcmRes.failedCount + expoRes.failedCount,
    invalidTokens: [...fcmRes.invalidTokens, ...expoRes.invalidTokens],
    errors: [...fcmRes.errors, ...expoRes.errors],
  };
}
