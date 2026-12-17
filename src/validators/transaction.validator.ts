import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const listTransactionsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    type: z.enum(['expense', 'income', 'transfer']).optional(),
    categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
    accountId: z.string().regex(objectIdRegex, 'Invalid accountId').optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    search: z.string().trim().max(100).optional(),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const transactionSummaryQuerySchema = z.object({
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
});

export const createTransactionSchema = z.object({
    accountId: z.string().regex(objectIdRegex, 'Invalid accountId').nullable().optional(),
    toAccountId: z.string().regex(objectIdRegex, 'Invalid toAccountId').nullable().optional(),
    categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId'),
    type: z.enum(['expense', 'income', 'transfer']),
    amount: z.coerce
        .number()
        .positive('Transaction amount must be greater than 0')
        .finite()
        .refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
            message: 'Amount cannot have more than 2 decimal places',
        }),
    currency: z.string().trim().length(3).toUpperCase().default('INR'),
    name: z.string().trim().min(1, 'Transaction title is required').max(120),
    occurredAt: z.coerce.date().default(() => new Date()),
    paymentMethod: z.string().trim().max(40).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const updateTransactionSchema = z
    .object({
        accountId: z.string().regex(objectIdRegex, 'Invalid accountId').nullable().optional(),
        toAccountId: z.string().regex(objectIdRegex, 'Invalid toAccountId').nullable().optional(),
        categoryId: z.string().regex(objectIdRegex, 'Invalid categoryId').optional(),
        type: z.enum(['expense', 'income', 'transfer']).optional(),
        amount: z.coerce
            .number()
            .positive('Transaction amount must be greater than 0')
            .finite()
            .refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
                message: 'Amount cannot have more than 2 decimal places',
            })
            .optional(),
        currency: z.string().trim().length(3).toUpperCase().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        occurredAt: z.coerce.date().optional(),
        paymentMethod: z.string().trim().max(40).nullable().optional(),
        note: z.string().trim().max(500).nullable().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one field must be provided to update',
    });

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;
