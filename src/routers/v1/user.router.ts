import express, { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
    deleteMyAccountHandler,
    getMyProfileHandler,
    updateMyProfileHandler,
    uploadMyAvatarHandler,
} from '../../controllers/user.controller';
import { createImageUploadMiddleware, MAX_IMAGE_FILE_SIZE_BYTES } from '../../config/cloudinary';
import { authenticateJwt } from '../../middlewares/auth.middleware';
import { ApiError } from '../../utils/ApiError';
import { validateRequestBody } from '../../validators';
import { updateProfileSchema } from '../../validators/auth.validator';

const userRouter = express.Router();
const avatarUpload = createImageUploadMiddleware(MAX_IMAGE_FILE_SIZE_BYTES);

function handleAvatarUploadMiddleware(req: Request, res: Response, next: NextFunction) {
    avatarUpload.single('file')(req, res, (err: unknown) => {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new ApiError(400, 'Image size must not exceed 5 MB', 'FILE_TOO_LARGE'));
            }
            return next(new ApiError(400, err.message, 'INVALID_UPLOAD'));
        }
        const typed = err as { code?: string; message?: string };
        if (typed.code === 'INVALID_FILE_TYPE') {
            return next(new ApiError(400, typed.message || 'Unsupported image type', 'INVALID_FILE_TYPE'));
        }
        return next(err);
    });
}

userRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/users/me:
 *   get:
 *     summary: Get current authenticated user profile and preferences
 *     tags:
 *       - Users
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile and preferences returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
userRouter.get('/me', getMyProfileHandler);

/**
 * @openapi
 * /api/v1/users/me:
 *   patch:
 *     summary: Update current authenticated user profile and preferences
 *     tags:
 *       - Users
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               displayName:
 *                 type: string
 *               avatarUrl:
 *                 type: string
 *                 format: uri
 *               openingBalance:
 *                 type: number
 *               preferences:
 *                 type: object
 *                 properties:
 *                   notifications: { type: boolean }
 *                   upiTracking: { type: boolean }
 *                   appLock: { type: boolean }
 *                   hideBalance: { type: boolean }
 *                   cloudBackup: { type: boolean }
 *                   currency: { type: string, minLength: 3, maxLength: 3 }
 *                   language: { type: string, enum: [en, hi] }
 *     responses:
 *       200:
 *         description: Profile updated
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
userRouter.patch('/me', validateRequestBody(updateProfileSchema), updateMyProfileHandler);

/**
 * @openapi
 * /api/v1/users/me:
 *   delete:
 *     summary: Soft-delete current user account and revoke all active sessions
 *     tags:
 *       - Users
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Account deactivated
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
userRouter.delete('/me', deleteMyAccountHandler);

/**
 * @openapi
 * /api/v1/users/me/avatar:
 *   post:
 *     summary: Upload or replace the authenticated user's profile avatar
 *     tags:
 *       - Users
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: Profile image (JPEG, PNG, or WebP, max 5 MB)
 *     responses:
 *       200:
 *         description: Avatar updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       502:
 *         description: Media upload failed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
userRouter.post('/me/avatar', handleAvatarUploadMiddleware, uploadMyAvatarHandler);

export default userRouter;
