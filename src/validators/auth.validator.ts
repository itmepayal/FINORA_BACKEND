import { z } from 'zod';

export const registerSchema = z
    .object({
        name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
        email: z.string().trim().email('Invalid email address').max(254).toLowerCase(),
        password: z
            .string()
            .min(8, 'Password must be at least 8 characters')
            .max(128)
            .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
            .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
            .regex(/[0-9]/, 'Password must contain at least one number'),
        confirmPassword: z.string().optional(),
        deviceId: z.string().trim().min(1).max(128).optional(),
    })
    .strict()
    .refine(
        (data) => data.confirmPassword === undefined || data.password === data.confirmPassword,
        {
            message: 'Passwords do not match',
            path: ['confirmPassword'],
        }
    );

export const loginSchema = z
    .object({
        email: z.string().trim().email('Invalid email address').max(254).toLowerCase(),
        password: z.string().min(1, 'Password is required').max(128),
        deviceId: z.string().trim().min(1).max(128).optional(),
    })
    .strict();

export const googleAuthSchema = z
    .object({
        idToken: z.string().trim().min(1, 'idToken is required'),
        deviceId: z.string().trim().min(1).max(128).optional(),
    })
    .strict();

export const firebaseLoginSchema = z.object({
    deviceId: z.string().trim().min(1).max(128).optional(),
});

export const refreshTokenSchema = z.object({
    refreshToken: z.string().trim().min(1, 'refreshToken is required'),
    deviceId: z.string().trim().min(1).max(128).optional(),
});

export const logoutSchema = z.object({
    refreshToken: z.string().trim().min(1).optional(),
});

export const forgotPasswordSchema = z
    .object({
        email: z.string().trim().email('Invalid email address').max(254).toLowerCase(),
    })
    .strict();

export const resetPasswordSchema = z
    .object({
        token: z.string().trim().min(1, 'Reset token is required'),
        password: z
            .string()
            .min(8, 'Password must be at least 8 characters')
            .max(128)
            .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
            .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
            .regex(/[0-9]/, 'Password must contain at least one number'),
    })
    .strict();

export const changePasswordSchema = z
    .object({
        currentPassword: z.string().min(1, 'Current password is required').max(128),
        newPassword: z
            .string()
            .min(8, 'New password must be at least 8 characters')
            .max(128)
            .regex(/[A-Z]/, 'New password must contain at least one uppercase letter')
            .regex(/[a-z]/, 'New password must contain at least one lowercase letter')
            .regex(/[0-9]/, 'New password must contain at least one number'),
    })
    .strict();

export const sessionIdParamSchema = z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid session ID'),
});

export const updateProfileSchema = z
    .object({
        name: z.string().trim().min(2).max(80).optional(),
        displayName: z.string().trim().min(1).max(80).optional(),
        avatarUrl: z.string().trim().url().optional(),
        openingBalance: z.number().finite().optional(),
        preferences: z
            .object({
                notifications: z.boolean().optional(),
                upiTracking: z.boolean().optional(),
                appLock: z.boolean().optional(),
                hideBalance: z.boolean().optional(),
                cloudBackup: z.boolean().optional(),
                currency: z.string().trim().length(3).toUpperCase().optional(),
                language: z.enum(['en', 'hi']).optional(),
            })
            .strict()
            .optional(),
    })
    .strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
