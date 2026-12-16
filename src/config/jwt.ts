import jwt, { SignOptions } from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import { env } from "./env";
import { getRedisClient } from "./redis";
import logger from "./logger.config";

export interface JwtTokenPayload {
  sub: string;
  email?: string;
  role?: string;
  firebaseUid?: string;
  jti: string;
  type: "access" | "refresh";
  iat?: number;
  exp?: number;
}

export type SignTokenInput = {
  sub: string;
  email?: string;
  role?: string;
  firebaseUid?: string;
};

const memoryRevokedJtis = new Map<string, number>();

export const jwtConfig = {
  issuer: env.appName,
  audience: "finora-mobile",
  accessExpiresIn: env.jwt.accessExpiresIn,
  refreshExpiresIn: env.jwt.refreshExpiresIn,
};

export function signAccessToken(input: SignTokenInput): {
  token: string;
  jti: string;
} {
  const jti = uuidv4();
  const payload = { ...input, jti, type: "access" as const };
  const options: SignOptions = {
    expiresIn: env.jwt.accessExpiresIn as SignOptions["expiresIn"],
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience,
  };

  const token = jwt.sign(payload, env.jwt.accessSecret, options);
  return { token, jti };
}

export function signRefreshToken(input: SignTokenInput): {
  token: string;
  jti: string;
} {
  const jti = uuidv4();
  const payload = { ...input, jti, type: "refresh" as const };
  const options: SignOptions = {
    expiresIn: env.jwt.refreshExpiresIn as SignOptions["expiresIn"],
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience,
  };

  const token = jwt.sign(payload, env.jwt.refreshSecret, options);
  return { token, jti };
}

export function verifyAccessToken(token: string): JwtTokenPayload {
  const decoded = jwt.verify(token, env.jwt.accessSecret, {
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience,
  }) as JwtTokenPayload;

  if (decoded.type !== "access") {
    throw new jwt.JsonWebTokenError("Invalid token type");
  }
  return decoded;
}

export function verifyRefreshToken(token: string): JwtTokenPayload {
  const decoded = jwt.verify(token, env.jwt.refreshSecret, {
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience,
  }) as JwtTokenPayload;

  if (decoded.type !== "refresh") {
    throw new jwt.JsonWebTokenError("Invalid token type");
  }
  return decoded;
}

export async function revokeToken(
  jti: string,
  expUnixSeconds?: number,
): Promise<void> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ttlSeconds = expUnixSeconds
    ? Math.max(expUnixSeconds - nowSeconds, 60)
    : 7 * 24 * 3600;

  const redis = getRedisClient();
  if (redis.status === "ready") {
    await redis.set(
      `${env.redis.keyPrefix}revoked:${jti}`,
      "1",
      "EX",
      ttlSeconds,
    );
    return;
  }

  if (env.isProduction) {
    logger.error("Redis unavailable for token revocation in production");
    throw new Error("Token revocation store unavailable");
  }

  memoryRevokedJtis.set(jti, Date.now() + ttlSeconds * 1000);
}

export async function isTokenRevoked(jti: string): Promise<boolean> {
  const redis = getRedisClient();
  if (redis.status === "ready") {
    const val = await redis.get(`${env.redis.keyPrefix}revoked:${jti}`);
    return val === "1";
  }

  if (env.isProduction) {
    logger.error("Redis unavailable for token revocation check in production");
    throw new Error("Token revocation store unavailable");
  }

  const expiresAt = memoryRevokedJtis.get(jti);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    memoryRevokedJtis.delete(jti);
    return false;
  }
  return true;
}
