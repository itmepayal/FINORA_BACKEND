import { Request, Response } from 'express';
import mongoose from 'mongoose';
import {
    env,
    getCloudinaryStatus,
    getDatabaseStatus,
    getFirebaseStatus,
    pingRedis,
    verifyCloudinaryConnection,
} from '../config';
import { ApiResponse } from '../utils/ApiResponse';
import { asyncHandler } from '../middlewares/asyncHandler';

async function pingMongoDb(timeoutMs = 1500): Promise<boolean> {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        return false;
    }

    try {
        await Promise.race([
            mongoose.connection.db.admin().ping(),
            new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('MongoDB ping timeout')), timeoutMs)
            ),
        ]);
        return true;
    } catch {
        return false;
    }
}

async function checkCloudinaryWithTimeout(timeoutMs = 1500): Promise<boolean> {
    try {
        const res = await Promise.race([
            verifyCloudinaryConnection(),
            new Promise<{ ok: boolean }>((resolve) =>
                setTimeout(() => resolve({ ok: false }), timeoutMs)
            ),
        ]);
        return res.ok;
    } catch {
        return false;
    }
}

export const healthCheckHandler = asyncHandler(async (req: Request, res: Response) => {
    const db = getDatabaseStatus();
    const firebase = getFirebaseStatus();
    const cloudinary = getCloudinaryStatus();
    const checkCloudinaryReachable = req.query.verify === 'true';

    const [mongoPingOk, redisPing, cloudinaryReachable] = await Promise.all([
        pingMongoDb(),
        pingRedis(),
        cloudinary.configured && checkCloudinaryReachable
            ? checkCloudinaryWithTimeout()
            : Promise.resolve(undefined),
    ]);

    const mongoConnected = db.status === 'connected' && mongoPingOk;
    const redisConnected = redisPing.ok;
    const firebaseInitialized = firebase.status === 'initialized';

    const allRequiredHealthy = mongoConnected && redisConnected && firebaseInitialized;
    const overallStatus: 'healthy' | 'degraded' = allRequiredHealthy ? 'healthy' : 'degraded';
    const httpStatus = allRequiredHealthy ? 200 : 503;

    const payload = {
        status: overallStatus,
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        environment: env.nodeEnv,
        services: {
            api: {
                status: 'healthy',
            },
            mongodb: {
                status: mongoConnected
                    ? 'connected'
                    : db.status === 'error'
                      ? 'error'
                      : 'disconnected',
                pingOk: mongoPingOk,
            },
            redis: {
                status: redisConnected ? 'connected' : 'disconnected',
                pingOk: redisPing.ok,
                ...(typeof redisPing.latencyMs === 'number'
                    ? { latencyMs: redisPing.latencyMs }
                    : {}),
            },
            firebase: {
                status: firebaseInitialized
                    ? 'initialized'
                    : firebase.status === 'error'
                      ? 'error'
                      : 'not_initialized',
            },
            cloudinary: {
                status: cloudinary.configured ? 'configured' : 'not_configured',
                ...(typeof cloudinaryReachable === 'boolean'
                    ? { reachable: cloudinaryReachable }
                    : {}),
            },
        },
    };

    return new ApiResponse(httpStatus, payload, 'Finora API health status').send(res);
});
