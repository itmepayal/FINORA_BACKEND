import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getFirebaseAdmin, getFirebaseStatus, verifyFirebaseIdToken } from "../config/firebase";
import {
  isTokenRevoked,
  jwtConfig,
  revokeToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../config/jwt";
import {
  PasswordResetTokenModel,
  UserModel,
  UserPreferencesModel,
  UserSessionModel,
} from "../models";
import { ApiError } from "../utils/ApiError";

const BCRYPT_ROUNDS = 12;

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getRefreshExpiryDate(token: string): Date {
  const decoded = jwt.decode(token) as { exp?: number } | null;
  if (decoded?.exp) {
    return new Date(decoded.exp * 1000);
  }
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
}

export async function issueAuthSession(params: {
  userId: string;
  email?: string;
  role: string;
  firebaseUid?: string;
  deviceId?: string;
}) {
  const user = await UserModel.findOne({
    _id: params.userId,
    deletedAt: null,
  }).exec();
  if (!user || !user.isActive) {
    throw ApiError.unauthorized(
      "User account is unavailable",
      "ACCOUNT_UNAVAILABLE",
    );
  }

  const preferences = await UserPreferencesModel.findOneAndUpdate(
    { userId: user._id },
    { $setOnInsert: { userId: user._id } },
    { upsert: true, new: true },
  ).exec();

  const access = signAccessToken({
    sub: user._id.toString(),
    email: user.email,
    role: user.role,
    firebaseUid: user.firebaseUid,
  });
  const refresh = signRefreshToken({
    sub: user._id.toString(),
    email: user.email,
    role: user.role,
    firebaseUid: user.firebaseUid,
  });

  await UserSessionModel.create({
    userId: user._id,
    tokenHash: hashToken(refresh.token),
    deviceId: params.deviceId ?? null,
    expiresAt: getRefreshExpiryDate(refresh.token),
  });

  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name ?? user.displayName ?? null,
      displayName: user.displayName ?? null,
      avatarUrl: user.avatarUrl ?? null,
      authProvider: user.authProvider,
      isEmailVerified: user.isEmailVerified,
      openingBalance: user.openingBalance,
      role: user.role,
    },
    preferences,
    tokens: {
      accessToken: access.token,
      refreshToken: refresh.token,
      accessExpiresIn: jwtConfig.accessExpiresIn,
      refreshExpiresIn: jwtConfig.refreshExpiresIn,
    },
  };
}

/**
 * FLOW 1: Normal Email/Password Registration (Express + MongoDB + bcrypt + JWT).
 */
export async function registerLocalUser(params: {
  name: string;
  email: string;
  password: string;
  deviceId?: string;
}) {
  const normalizedEmail = params.email.toLowerCase().trim();
  const existing = await UserModel.findOne({
    email: normalizedEmail,
    deletedAt: null,
  }).exec();
  if (existing) {
    throw ApiError.conflict("An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(params.password, BCRYPT_ROUNDS);

  const created = await UserModel.create({
    name: params.name.trim(),
    displayName: params.name.trim(),
    email: normalizedEmail,
    passwordHash,
    authProvider: "local",
    isEmailVerified: false,
    role: "user",
    isActive: true,
  });

  return issueAuthSession({
    userId: created._id.toString(),
    email: created.email,
    role: created.role,
    deviceId: params.deviceId,
  });
}

/**
 * FLOW 1: Normal Email/Password Login (Express + MongoDB + bcrypt + JWT).
 * Does NOT call Firebase Authentication.
 */
export async function loginLocalUser(params: {
  email: string;
  password: string;
  deviceId?: string;
}) {
  const normalizedEmail = params.email.toLowerCase().trim();
  const user = await UserModel.findOne({
    email: normalizedEmail,
    deletedAt: null,
  })
    .select("+passwordHash")
    .exec();

  if (!user) {
    throw ApiError.unauthorized(
      "Invalid email or password",
      "INVALID_CREDENTIALS",
    );
  }

  if (!user.isActive) {
    throw ApiError.forbidden("User account is deactivated", "ACCOUNT_DISABLED");
  }

  if (!user.passwordHash) {
    throw ApiError.unauthorized(
      "Invalid email or password",
      "INVALID_CREDENTIALS",
    );
  }

  const isMatch = await bcrypt.compare(params.password, user.passwordHash);
  if (!isMatch) {
    throw ApiError.unauthorized(
      "Invalid email or password",
      "INVALID_CREDENTIALS",
    );
  }

  return issueAuthSession({
    userId: user._id.toString(),
    email: user.email,
    role: user.role,
    firebaseUid: user.firebaseUid,
    deviceId: params.deviceId,
  });
}

/**
 * FLOW 2: Google Login ONLY via Firebase Authentication + Firebase Admin SDK.
 */
export async function loginWithGoogleFirebase(params: {
  idToken: string;
  deviceId?: string;
}) {
  let fbStatus = getFirebaseStatus();
  if (fbStatus.status === "uninitialized") {
    getFirebaseAdmin();
    fbStatus = getFirebaseStatus();
  }
  if (fbStatus.status !== "initialized") {
    throw ApiError.firebaseUnavailable();
  }

  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(params.idToken, true);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "auth/id-token-expired") {
      throw ApiError.unauthorized("Firebase ID token has expired", "TOKEN_EXPIRED");
    }
    if (code === "auth/id-token-revoked") {
      throw ApiError.unauthorized("Firebase ID token has been revoked", "TOKEN_REVOKED");
    }
    throw ApiError.unauthorized("Invalid Firebase ID token", "INVALID_FIREBASE_TOKEN");
  }
  if (!decoded.uid || !decoded.email) {
    throw ApiError.unauthorized(
      "Firebase token does not contain a valid user identity",
      "INVALID_FIREBASE_IDENTITY",
    );
  }

  const normalizedEmail = decoded.email.toLowerCase().trim();
  const emailVerified = Boolean(decoded.email_verified);

  let user = await UserModel.findOne({
    firebaseUid: decoded.uid,
    deletedAt: null,
  }).exec();

  if (!user) {
    const existingByEmail = await UserModel.findOne({
      email: normalizedEmail,
      deletedAt: null,
    }).exec();

    if (existingByEmail) {
      if (!emailVerified) {
        throw ApiError.unauthorized(
          "Google email must be verified to link an existing account",
          "UNVERIFIED_EMAIL",
        );
      }
      existingByEmail.firebaseUid = decoded.uid;
      existingByEmail.isEmailVerified = true;
      if (!existingByEmail.displayName && decoded.name) {
        existingByEmail.displayName = decoded.name;
      }
      if (!existingByEmail.avatarUrl && decoded.picture) {
        existingByEmail.avatarUrl = decoded.picture;
      }
      user = await existingByEmail.save();
    } else {
      user = await UserModel.create({
        firebaseUid: decoded.uid,
        email: normalizedEmail,
        name: decoded.name || normalizedEmail.split("@")[0],
        displayName: decoded.name,
        avatarUrl: decoded.picture,
        authProvider: "google",
        isEmailVerified: emailVerified,
        role: "user",
        isActive: true,
      });
    }
  } else if (!user.isActive) {
    throw ApiError.forbidden("User account is deactivated", "ACCOUNT_DISABLED");
  }

  if (!user.isActive) {
    throw ApiError.forbidden("User account is deactivated", "ACCOUNT_DISABLED");
  }

  return issueAuthSession({
    userId: user._id.toString(),
    email: user.email,
    role: user.role,
    firebaseUid: user.firebaseUid,
    deviceId: params.deviceId,
  });
}

export async function refreshAuthSession(
  refreshToken: string,
  deviceId?: string,
) {
  const decoded = verifyRefreshToken(refreshToken);
  if (!decoded.sub || !decoded.jti) {
    throw ApiError.unauthorized(
      "Invalid refresh token payload",
      "INVALID_TOKEN",
    );
  }

  if (await isTokenRevoked(decoded.jti)) {
    throw ApiError.unauthorized(
      "Refresh token has been revoked",
      "TOKEN_REVOKED",
    );
  }

  const tokenHash = hashToken(refreshToken);
  const existingSession = await UserSessionModel.findOne({
    userId: decoded.sub,
    tokenHash,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).exec();

  if (!existingSession) {
    throw ApiError.unauthorized(
      "Session is invalid or expired",
      "SESSION_REVOKED",
    );
  }

  existingSession.revokedAt = new Date();
  await existingSession.save();
  await revokeToken(decoded.jti, decoded.exp);

  return issueAuthSession({
    userId: decoded.sub,
    email: decoded.email,
    role: decoded.role || "user",
    firebaseUid: decoded.firebaseUid,
    deviceId: deviceId ?? existingSession.deviceId ?? undefined,
  });
}

export async function logoutAuthSession(params: {
  userId: string;
  accessJti?: string;
  accessExp?: number;
  refreshToken?: string;
}) {
  if (params.accessJti) {
    await revokeToken(params.accessJti, params.accessExp);
  }

  if (params.refreshToken) {
    const tokenHash = hashToken(params.refreshToken);
    await UserSessionModel.updateOne(
      { userId: params.userId, tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    ).exec();

    try {
      const decoded = verifyRefreshToken(params.refreshToken);
      if (decoded.jti) {
        await revokeToken(decoded.jti, decoded.exp);
      }
    } catch {
      // Ignore malformed/expired refresh token on logout
    }
  }
}

export async function logoutAllAuthSessions(params: {
  userId: string;
  accessJti?: string;
  accessExp?: number;
}) {
  if (params.accessJti) {
    await revokeToken(params.accessJti, params.accessExp);
  }

  await UserSessionModel.updateMany(
    { userId: params.userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}

export async function listActiveSessions(userId: string) {
  return UserSessionModel.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select("_id deviceId expiresAt createdAt")
    .sort({ createdAt: -1 })
    .exec();
}

export async function revokeSessionById(userId: string, sessionId: string) {
  const updated = await UserSessionModel.findOneAndUpdate(
    { _id: sessionId, userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true },
  ).exec();

  if (!updated) {
    throw ApiError.notFound("Active session not found", "SESSION_NOT_FOUND");
  }
}

export async function requestPasswordReset(
  email: string,
): Promise<{ resetTokenIssued: boolean }> {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await UserModel.findOne({
    email: normalizedEmail,
    deletedAt: null,
  }).exec();
  if (!user || !user.isActive) {
    return { resetTokenIssued: false };
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  await PasswordResetTokenModel.create({
    userId: user._id,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });

  return { resetTokenIssued: true };
}

export async function resetPasswordWithToken(
  token: string,
  newPassword: string,
): Promise<void> {
  const tokenHash = hashToken(token.trim());
  const resetDoc = await PasswordResetTokenModel.findOne({
    tokenHash,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  }).exec();

  if (!resetDoc) {
    throw ApiError.unauthorized(
      "Reset token is invalid or expired",
      "INVALID_RESET_TOKEN",
    );
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await UserModel.updateOne(
    { _id: resetDoc.userId, deletedAt: null },
    { $set: { passwordHash } },
  ).exec();

  resetDoc.consumedAt = new Date();
  await resetDoc.save();

  await UserSessionModel.updateMany(
    { userId: resetDoc.userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}

export async function changeUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await UserModel.findOne({ _id: userId, deletedAt: null })
    .select("+passwordHash")
    .exec();

  if (!user || !user.isActive) {
    throw ApiError.notFound("User not found", "USER_NOT_FOUND");
  }

  if (!user.passwordHash) {
    throw ApiError.badRequest(
      "Password change is unavailable for social-only accounts without a local password",
    );
  }

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw ApiError.unauthorized(
      "Current password is incorrect",
      "INVALID_CREDENTIALS",
    );
  }

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await user.save();

  await UserSessionModel.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  ).exec();
}
