import { NextFunction, Request, Response } from "express";
import { DecodedIdToken } from "firebase-admin/auth";
import {
  getFirebaseStatus,
  isTokenRevoked,
  verifyAccessToken,
  verifyFirebaseIdToken,
} from "../config";
import { UserModel, IUser } from "../models/user.model";
import {
  AuthenticationError,
  AuthorizationError,
  ServiceUnavailableError,
} from "../utils/errors/app.error";
import { asyncHandler } from "./asyncHandler";

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email?: string;
    role: string;
    firebaseUid?: string;
    jti?: string;
  };
  firebaseUser?: DecodedIdToken;
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AuthenticationError(
      "Missing or malformed Authorization header",
      "MISSING_TOKEN",
    );
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new AuthenticationError(
      "Authentication token is empty",
      "MISSING_TOKEN",
    );
  }
  return token;
}

export const authenticateFirebaseToken = asyncHandler(
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const fbStatus = getFirebaseStatus();
    if (fbStatus.status !== "initialized") {
      throw new ServiceUnavailableError(
        "Firebase authentication service is not initialized",
        "FIREBASE_UNAVAILABLE",
      );
    }

    const idToken = extractBearerToken(req);
    const decoded = await verifyFirebaseIdToken(idToken, true);

    if (!decoded.uid || !decoded.email) {
      throw new AuthenticationError(
        "Firebase token does not contain a valid user identity",
        "INVALID_FIREBASE_IDENTITY",
      );
    }

    const normalizedEmail = decoded.email.toLowerCase().trim();

    const user = (await UserModel.findOneAndUpdate(
      { $or: [{ firebaseUid: decoded.uid }, { email: normalizedEmail }] },
      {
        $setOnInsert: {
          email: normalizedEmail,
          role: "user",
          isActive: true,
        },
        $set: {
          firebaseUid: decoded.uid,
          ...(decoded.name ? { displayName: decoded.name } : {}),
          ...(decoded.picture ? { avatarUrl: decoded.picture } : {}),
        },
      },
      { upsert: true, new: true },
    ).exec()) as IUser;

    if (!user.isActive) {
      throw new AuthorizationError(
        "User account is deactivated",
        "ACCOUNT_DISABLED",
      );
    }

    req.firebaseUser = decoded;
    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      firebaseUid: decoded.uid,
    };

    next();
  },
);

export const authenticateJwt = asyncHandler(
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    const decoded = verifyAccessToken(token);

    if (!decoded.sub || !decoded.jti) {
      throw new AuthenticationError("Invalid token payload", "INVALID_TOKEN");
    }

    const revoked = await isTokenRevoked(decoded.jti);
    if (revoked) {
      throw new AuthenticationError("Token has been revoked", "TOKEN_REVOKED");
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role || "user",
      firebaseUid: decoded.firebaseUid,
      jti: decoded.jti,
    };

    next();
  },
);

export function requireRole(...allowedRoles: string[]) {
  return (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!req.user) {
      return next(new AuthenticationError("Authentication required"));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AuthorizationError("Insufficient permissions"));
    }
    next();
  };
}
