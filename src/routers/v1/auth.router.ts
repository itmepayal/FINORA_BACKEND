import express from 'express';
import {
    changePasswordHandler,
    forgotPasswordHandler,
    googleLoginHandler,
    listSessionsHandler,
    loginHandler,
    logoutAllHandler,
    logoutHandler,
    refreshTokenHandler,
    registerHandler,
    resetPasswordHandler,
    revokeSessionHandler,
} from '../../controllers/auth.controller';
import { getMyProfileHandler } from '../../controllers/user.controller';
import { authenticateJwt } from '../../middlewares/auth.middleware';
import { authRateLimiter } from '../../middlewares/security.middleware';
import { validateRequestBody, validateRequestParams } from '../../validators';
import {
    changePasswordSchema,
    forgotPasswordSchema,
    googleAuthSchema,
    loginSchema,
    logoutSchema,
    refreshTokenSchema,
    registerSchema,
    resetPasswordSchema,
    sessionIdParamSchema,
} from '../../validators/auth.validator';

const authRouter = express.Router();

/**
 * @openapi
 * /api/v1/auth/register:
 *   post:
 *     summary: Register a new user account
 *     description: Creates a new user account and returns user details, preferences, and JWT tokens.
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password]
 *             properties:
 *               name:
 *                 type: string
 *                 minLength: 2
 *                 maxLength: 80
 *                 example: Tejash Kumar
 *               email:
 *                 type: string
 *                 format: email
 *                 maxLength: 254
 *                 example: tejash@finora.app
 *               password:
 *                 type: string
 *                 minLength: 8
 *                 maxLength: 128
 *                 description: Must contain at least one uppercase letter, one lowercase letter, and one number.
 *                 example: StrongPass123
 *               confirmPassword:
 *                 type: string
 *                 example: StrongPass123
 *               deviceId:
 *                 type: string
 *                 maxLength: 128
 *                 example: expo-ios-device-1
 *     responses:
 *       201:
 *         description: Account registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       409:
 *         description: Conflict — An account with this email already exists
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
authRouter.post(
    '/register',
    authRateLimiter,
    validateRequestBody(registerSchema),
    registerHandler
);

/**
 * @openapi
 * /api/v1/auth/login:
 *   post:
 *     summary: Sign in with email and password
 *     description: Authenticates a user with email and password and returns user details, preferences, and JWT tokens.
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 maxLength: 254
 *                 example: tejash@finora.app
 *               password:
 *                 type: string
 *                 maxLength: 128
 *                 example: StrongPass123
 *               deviceId:
 *                 type: string
 *                 maxLength: 128
 *                 example: expo-ios-device-1
 *     responses:
 *       200:
 *         description: Login successful
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         $ref: '#/components/responses/ForbiddenError'
 */
authRouter.post('/login', authRateLimiter, validateRequestBody(loginSchema), loginHandler);

/**
 * @openapi
 * /api/v1/auth/google:
 *   post:
 *     summary: Sign in with Google using a Firebase ID token
 *     description: Verifies a Firebase ID token with Firebase Admin SDK, links or creates the user account, and issues Finora JWT access and refresh tokens.
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [idToken]
 *             properties:
 *               idToken:
 *                 type: string
 *                 description: Verified Firebase ID token from Google Sign-In
 *               deviceId:
 *                 type: string
 *                 maxLength: 128
 *     responses:
 *       200:
 *         description: Google authentication successful
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Account disabled
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 *       503:
 *         description: Firebase Admin unavailable
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiError'
 */
authRouter.post('/google', authRateLimiter, validateRequestBody(googleAuthSchema), googleLoginHandler);

/**
 * @openapi
 * /api/v1/auth/refresh:
 *   post:
 *     summary: Rotate refresh token and issue new JWT pair
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken]
 *             properties:
 *               refreshToken:
 *                 type: string
 *               deviceId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.post(
    '/refresh',
    authRateLimiter,
    validateRequestBody(refreshTokenSchema),
    refreshTokenHandler
);

/**
 * @openapi
 * /api/v1/auth/logout:
 *   post:
 *     summary: Log out of the current session
 *     description: Revokes the current access token and optionally revokes the supplied refresh token session.
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Logged out successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.post('/logout', authenticateJwt, validateRequestBody(logoutSchema), logoutHandler);

/**
 * @openapi
 * /api/v1/auth/logout-all:
 *   post:
 *     summary: Revoke all active sessions for the authenticated user
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: All active sessions revoked
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.post('/logout-all', authenticateJwt, logoutAllHandler);

/**
 * @openapi
 * /api/v1/auth/me:
 *   get:
 *     summary: Get current authenticated user profile and preferences
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.get('/me', authenticateJwt, getMyProfileHandler);

/**
 * @openapi
 * /api/v1/auth/sessions:
 *   get:
 *     summary: List active sessions for the authenticated user
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Active sessions returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.get('/sessions', authenticateJwt, listSessionsHandler);

/**
 * @openapi
 * /api/v1/auth/sessions/{id}:
 *   delete:
 *     summary: Revoke a specific active session by ID
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session revoked
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
authRouter.delete(
    '/sessions/:id',
    authenticateJwt,
    validateRequestParams(sessionIdParamSchema),
    revokeSessionHandler
);

/**
 * @openapi
 * /api/v1/auth/forgot-password:
 *   post:
 *     summary: Request password reset token
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email: { type: string, format: email }
 *     responses:
 *       200:
 *         description: Generic recovery confirmation
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
authRouter.post(
    '/forgot-password',
    authRateLimiter,
    validateRequestBody(forgotPasswordSchema),
    forgotPasswordHandler
);

/**
 * @openapi
 * /api/v1/auth/reset-password:
 *   post:
 *     summary: Reset password using a recovery token
 *     tags:
 *       - Authentication
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token, password]
 *             properties:
 *               token: { type: string }
 *               password: { type: string, minLength: 8 }
 *     responses:
 *       200:
 *         description: Password reset successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.post(
    '/reset-password',
    authRateLimiter,
    validateRequestBody(resetPasswordSchema),
    resetPasswordHandler
);

/**
 * @openapi
 * /api/v1/auth/change-password:
 *   post:
 *     summary: Change password for authenticated local user
 *     tags:
 *       - Authentication
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword: { type: string }
 *               newPassword: { type: string, minLength: 8 }
 *     responses:
 *       200:
 *         description: Password changed successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
authRouter.post(
    '/change-password',
    authenticateJwt,
    validateRequestBody(changePasswordSchema),
    changePasswordHandler
);

export default authRouter;
