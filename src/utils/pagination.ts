import { z } from 'zod';

export interface PaginationMeta {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
}

export interface ParsedPagination {
    page: number;
    limit: number;
    skip: number;
}

export const paginationQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Validates and normalizes pagination query parameters (page, limit, skip).
 */
export function parsePaginationParams(
    query: Record<string, unknown>,
    defaults: { page?: number; limit?: number; maxLimit?: number } = {}
): ParsedPagination {
    const maxLimit = defaults.maxLimit ?? 100;
    const schema = z.object({
        page: z.coerce.number().int().min(1).default(defaults.page ?? 1),
        limit: z.coerce.number().int().min(1).max(maxLimit).default(defaults.limit ?? 20),
    });

    const parsed = schema.parse(query);
    return {
        page: parsed.page,
        limit: parsed.limit,
        skip: (parsed.page - 1) * parsed.limit,
    };
}

/**
 * Builds standardized pagination metadata from total item count, page, and limit.
 */
export function buildPaginationMeta(
    total: number,
    page: number,
    limit: number
): PaginationMeta {
    const safeTotal = Math.max(0, Math.floor(total));
    const safeLimit = Math.max(1, Math.floor(limit));
    const safePage = Math.max(1, Math.floor(page));
    const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / safeLimit);

    return {
        page: safePage,
        limit: safeLimit,
        total: safeTotal,
        totalPages,
        hasNextPage: totalPages > 0 && safePage < totalPages,
        hasPreviousPage: totalPages > 0 && safePage > 1,
    };
}
