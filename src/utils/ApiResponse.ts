import { Response } from 'express';
import { buildPaginationMeta, PaginationMeta } from './pagination';

export interface ApiResponseMeta {
    pagination?: PaginationMeta;
    [key: string]: unknown;
}

export class ApiResponse<T = unknown> {
    public readonly success = true;
    public readonly statusCode: number;
    public readonly message: string;
    public readonly data: T;
    public readonly meta: ApiResponseMeta | null;

    constructor(
        statusCode = 200,
        data: T = null as T,
        message = 'Operation completed successfully',
        meta: ApiResponseMeta | null = null
    ) {
        this.statusCode = statusCode;
        this.data = data;
        this.message = message;
        this.meta = meta;
    }

    toJSON() {
        return {
            success: this.success,
            message: this.message,
            data: this.data,
            meta: this.meta,
        };
    }

    send(res: Response): Response {
        if (this.statusCode === 204) {
            return res.status(204).send();
        }
        return res.status(this.statusCode).json(this.toJSON());
    }

    static ok<T>(
        data: T,
        message = 'Operation completed successfully',
        meta: ApiResponseMeta | null = null
    ): ApiResponse<T> {
        return new ApiResponse<T>(200, data, message, meta);
    }

    static created<T>(
        data: T,
        message = 'Resource created successfully',
        meta: ApiResponseMeta | null = null
    ): ApiResponse<T> {
        return new ApiResponse<T>(201, data, message, meta);
    }

    static updated<T>(
        data: T,
        message = 'Resource updated successfully',
        meta: ApiResponseMeta | null = null
    ): ApiResponse<T> {
        return new ApiResponse<T>(200, data, message, meta);
    }

    static deleted<T = null>(
        message = 'Resource deleted successfully',
        data: T = null as T,
        meta: ApiResponseMeta | null = null
    ): ApiResponse<T> {
        return new ApiResponse<T>(200, data, message, meta);
    }

    static paginated<T>(
        data: T[],
        pagination: { total: number; page: number; limit: number },
        message = 'Resources fetched successfully',
        extraMeta: Record<string, unknown> = {}
    ): ApiResponse<T[]> {
        return new ApiResponse<T[]>(200, data, message, {
            ...extraMeta,
            pagination: buildPaginationMeta(pagination.total, pagination.page, pagination.limit),
        });
    }

    static noContent(res: Response): Response {
        return res.status(204).send();
    }
}
