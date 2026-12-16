import { AppError, ErrorDetail } from './errors/app.error';

export type ApiErrorCode =
    | 'BAD_REQUEST'
    | 'VALIDATION_ERROR'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'CONFLICT'
    | 'RATE_LIMIT_EXCEEDED'
    | 'INTERNAL_SERVER_ERROR'
    | 'DATABASE_ERROR'
    | 'REDIS_UNAVAILABLE'
    | 'FIREBASE_UNAVAILABLE'
    | 'CLOUDINARY_ERROR'
    | string;

/**
 * Centralized operational API error class compatible with globalErrorHandler.
 */
export class ApiError extends AppError {
    public readonly success = false;
    public readonly errorCode: string;
    public readonly meta?: Record<string, unknown>;

    constructor(
        statusCode = 500,
        message = 'Something went wrong',
        errorCode: ApiErrorCode = 'INTERNAL_SERVER_ERROR',
        details: unknown[] | ErrorDetail[] = [],
        isOperational = true,
        meta?: Record<string, unknown>
    ) {
        super(message, statusCode, errorCode, isOperational, details);
        this.errorCode = errorCode;
        this.meta = meta;
    }

    static badRequest(message = 'Bad Request', details: ErrorDetail[] = []): ApiError {
        return new ApiError(400, message, 'BAD_REQUEST', details);
    }

    static validation(
        message = 'Validation failed',
        details: ErrorDetail[] = [],
        statusCode: 400 | 422 = 422
    ): ApiError {
        return new ApiError(statusCode, message, 'VALIDATION_ERROR', details);
    }

    static unauthorized(message = 'Authentication required', errorCode: ApiErrorCode = 'UNAUTHORIZED'): ApiError {
        return new ApiError(401, message, errorCode);
    }

    static forbidden(message = 'Forbidden', errorCode: ApiErrorCode = 'FORBIDDEN'): ApiError {
        return new ApiError(403, message, errorCode);
    }

    static notFound(message = 'Resource not found', errorCode: ApiErrorCode = 'NOT_FOUND'): ApiError {
        return new ApiError(404, message, errorCode);
    }

    static conflict(message = 'Resource conflict', details: ErrorDetail[] = []): ApiError {
        return new ApiError(409, message, 'CONFLICT', details);
    }

    static rateLimited(message = 'Too many requests, please try again later'): ApiError {
        return new ApiError(429, message, 'RATE_LIMIT_EXCEEDED');
    }

    static internal(message = 'Internal Server Error', isOperational = false): ApiError {
        return new ApiError(500, message, 'INTERNAL_SERVER_ERROR', [], isOperational);
    }

    static database(message = 'Database operation failed'): ApiError {
        return new ApiError(500, message, 'DATABASE_ERROR');
    }

    static redisUnavailable(message = 'Cache service temporarily unavailable'): ApiError {
        return new ApiError(503, message, 'REDIS_UNAVAILABLE');
    }

    static firebaseUnavailable(message = 'Firebase authentication service is unavailable'): ApiError {
        return new ApiError(503, message, 'FIREBASE_UNAVAILABLE');
    }

    static cloudinary(message = 'Media storage operation failed', statusCode = 502): ApiError {
        return new ApiError(statusCode, message, 'CLOUDINARY_ERROR');
    }
}
