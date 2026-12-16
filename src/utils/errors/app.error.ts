export interface ErrorDetail {
    field?: string;
    message: string;
}

/**
 * Base operational application error.
 */
export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: string;
    public readonly isOperational: boolean;
    public readonly details?: unknown;

    constructor(
        message: string,
        statusCode = 500,
        code = 'INTERNAL_SERVER_ERROR',
        isOperational = true,
        details?: unknown
    ) {
        super(message);
        this.name = this.constructor.name;
        this.statusCode = statusCode;
        this.code = code;
        this.isOperational = isOperational;
        this.details = details;
        Object.setPrototypeOf(this, new.target.prototype);
        Error.captureStackTrace(this, this.constructor);
    }
}

export class InternalServerError extends AppError {
    constructor(message = 'Internal Server Error', details?: unknown) {
        super(message, 500, 'INTERNAL_SERVER_ERROR', true, details);
    }
}

export class BadRequestError extends AppError {
    constructor(message = 'Bad Request', code = 'BAD_REQUEST', details?: unknown) {
        super(message, 400, code, true, details);
    }
}

export class ValidationError extends AppError {
    constructor(message = 'Validation failed', details: ErrorDetail[] = []) {
        super(message, 400, 'VALIDATION_ERROR', true, details);
    }
}

export class AuthenticationError extends AppError {
    constructor(message = 'Authentication required', code = 'AUTHENTICATION_ERROR', details?: unknown) {
        super(message, 401, code, true, details);
    }
}

export class UnauthorizedError extends AuthenticationError {
    constructor(message = 'Unauthorized', code = 'UNAUTHORIZED', details?: unknown) {
        super(message, code, details);
    }
}

export class AuthorizationError extends AppError {
    constructor(message = 'Forbidden', code = 'FORBIDDEN', details?: unknown) {
        super(message, 403, code, true, details);
    }
}

export class ForbiddenError extends AuthorizationError {
    constructor(message = 'Forbidden', code = 'FORBIDDEN', details?: unknown) {
        super(message, code, details);
    }
}

export class NotFoundError extends AppError {
    constructor(message = 'Resource not found', code = 'NOT_FOUND', details?: unknown) {
        super(message, 404, code, true, details);
    }
}

export class ConflictError extends AppError {
    constructor(message = 'Resource conflict', code = 'CONFLICT', details?: unknown) {
        super(message, 409, code, true, details);
    }
}

export class TooManyRequestsError extends AppError {
    constructor(message = 'Too many requests, please try again later', details?: unknown) {
        super(message, 429, 'RATE_LIMIT_EXCEEDED', true, details);
    }
}

export class ServiceUnavailableError extends AppError {
    constructor(message = 'Service temporarily unavailable', code = 'SERVICE_UNAVAILABLE', details?: unknown) {
        super(message, 503, code, true, details);
    }
}

export class NotImplementedError extends AppError {
    constructor(message = 'Not implemented') {
        super(message, 501, 'NOT_IMPLEMENTED', true);
    }
}
