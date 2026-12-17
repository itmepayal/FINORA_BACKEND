import { z } from 'zod';

export const objectIdParamSchema = z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid resource ID'),
});

export const listAccountsQuerySchema = z.object({
    includeArchived: z.enum(['true', 'false']).optional(),
});

const nonNegativeMoneyField = z.coerce
    .number()
    .finite()
    .min(0, 'Opening balance cannot be negative')
    .refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
        message: 'Amount cannot have more than 2 decimal places',
    });

export const createAccountSchema = z.object({
    name: z.string().trim().min(1, 'Account name is required').max(60),
    kind: z.enum(['savings', 'wallet', 'cash']).default('savings'),
    openingBalance: nonNegativeMoneyField.optional(),
    balance: nonNegativeMoneyField.optional(),
    currency: z.string().trim().length(3).toUpperCase().default('INR'),
    isPrimary: z.boolean().default(false),
    icon: z.string().trim().min(1).max(40).default('landmark'),
});

export const updateAccountSchema = z
    .object({
        name: z.string().trim().min(1).max(60).optional(),
        kind: z.enum(['savings', 'wallet', 'cash']).optional(),
        balance: z.coerce
            .number()
            .finite()
            .refine((val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6, {
                message: 'Balance cannot have more than 2 decimal places',
            })
            .optional(),
        reason: z.string().trim().max(200).optional(),
        currency: z.string().trim().length(3).toUpperCase().optional(),
        isPrimary: z.boolean().optional(),
        icon: z.string().trim().min(1).max(40).optional(),
        isArchived: z.boolean().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one field must be provided to update',
    });

export const transferAccountSchema = z
    .object({
        fromAccountId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid source account ID'),
        toAccountId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid destination account ID'),
        amount: z.coerce.number().positive('Transfer amount must be greater than 0').finite(),
        occurredAt: z.coerce.date().optional(),
        note: z.string().trim().max(200).optional(),
        idempotencyKey: z.string().trim().min(1).max(128).optional(),
    })
    .refine((data) => data.fromAccountId !== data.toAccountId, {
        message: 'Source and destination accounts must be different',
        path: ['toAccountId'],
    });

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type TransferAccountInput = z.infer<typeof transferAccountSchema>;
