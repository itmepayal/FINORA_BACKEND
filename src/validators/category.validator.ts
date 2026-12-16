import { z } from 'zod';

export const listCategoriesQuerySchema = z.object({
    kind: z.enum(['expense', 'income', 'transfer', 'all']).optional(),
});

export const createCategorySchema = z.object({
    name: z.string().trim().min(1, 'Category name is required').max(40),
    icon: z.string().trim().min(1).max(40).default('circle-help'),
    kind: z.enum(['expense', 'income', 'transfer', 'all']).default('expense'),
});

export const updateCategorySchema = z
    .object({
        name: z.string().trim().min(1).max(40).optional(),
        icon: z.string().trim().min(1).max(40).optional(),
        kind: z.enum(['expense', 'income', 'transfer', 'all']).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one field must be provided to update',
    });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
