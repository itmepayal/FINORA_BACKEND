import { env, ValidatedEnv } from './env';

type ServerConfig = {
    PORT: number;
    NODE_ENV: string;
    APP_NAME: string;
};

export const serverConfig: ServerConfig = {
    PORT: env.port,
    NODE_ENV: env.nodeEnv,
    APP_NAME: env.appName,
};

export { env, ValidatedEnv };
export { connectDatabase, disconnectDatabase, getDatabaseStatus } from './database';
export {
    getRedisClient,
    connectRedis,
    pingRedis,
    disconnectRedis,
    getRedisStatus,
} from './redis';
export {
    cloudinary,
    verifyCloudinaryConnection,
    getCloudinaryStatus,
    uploadImageBuffer,
    deleteCloudinaryResource,
    createImageUploadMiddleware,
} from './cloudinary';
export {
    initFirebase,
    getFirebaseAdmin,
    getFirebaseStatus,
    verifyFirebaseIdToken,
} from './firebase';
export {
    jwtConfig,
    signAccessToken,
    signRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    revokeToken,
    isTokenRevoked,
} from './jwt';
export { swaggerSpec } from './swagger.config';
