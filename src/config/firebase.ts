import crypto from "crypto";
import { App, cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { DecodedIdToken, getAuth } from "firebase-admin/auth";
import { env } from "./env";
import logger from "./logger.config";

export interface FirebaseStatus {
  status: "initialized" | "error" | "uninitialized";
  projectId: string;
  error?: string;
}

let firebaseInitError: string | undefined;
let initialized = false;

export function initFirebase(): App | null {
  if (getApps().length > 0) {
    initialized = true;
    firebaseInitError = undefined;
    return getApp();
  }

  try {
    crypto.createPrivateKey(env.firebase.privateKey);

    const app = initializeApp({
      credential: cert({
        projectId: env.firebase.projectId,
        clientEmail: env.firebase.clientEmail,
        privateKey: env.firebase.privateKey,
      }),
      projectId: env.firebase.projectId,
    });

    initialized = true;
    firebaseInitError = undefined;
    logger.info("Firebase Admin SDK initialized", {
      projectId: env.firebase.projectId,
    });
    return app;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Firebase Admin initialization failed";
    firebaseInitError = message;
    initialized = false;
    logger.error("Firebase Admin SDK initialization failed", {
      projectId: env.firebase.projectId,
      error: message,
    });
    return null;
  }
}

export function getFirebaseAdmin(): App | null {
  if (getApps().length === 0) {
    return initFirebase();
  }
  return getApp();
}

export function getFirebaseStatus(): FirebaseStatus {
  if (initialized && getApps().length > 0) {
    return {
      status: "initialized",
      projectId: env.firebase.projectId,
    };
  }

  if (firebaseInitError) {
    return {
      status: "error",
      projectId: env.firebase.projectId,
      error: firebaseInitError,
    };
  }

  return {
    status: "uninitialized",
    projectId: env.firebase.projectId,
  };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  checkRevoked = true,
): Promise<DecodedIdToken> {
  const app = getFirebaseAdmin();
  if (!app) {
    throw new Error(
      firebaseInitError || "Firebase Admin SDK is not initialized",
    );
  }

  return getAuth(app).verifyIdToken(idToken, checkRevoked);
}
