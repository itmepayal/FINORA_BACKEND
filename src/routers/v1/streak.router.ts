import express from 'express';
import { checkInStreakHandler, getMyStreakHandler } from '../../controllers/streak.controller';
import { authenticateJwt } from '../../middlewares/auth.middleware';
import { validateQueryParams, validateRequestBody } from '../../validators';
import { streakTimezoneSchema } from '../../services/streak.service';

const streakRouter = express.Router();

streakRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/streaks/me:
 *   get:
 *     summary: Get current user's day streak summary and history
 *     tags:
 *       - Streaks
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: timezoneOffsetMinutes
 *         schema:
 *           type: integer
 *           minimum: -720
 *           maximum: 840
 *         required: false
 *         description: Client UTC offset in minutes (from Date.getTimezoneOffset())
 *     responses:
 *       200:
 *         description: Day streak summary fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
streakRouter.get('/me', validateQueryParams(streakTimezoneSchema), getMyStreakHandler);

/**
 * @openapi
 * /api/v1/streaks/check-in:
 *   post:
 *     summary: Record today's qualifying daily streak activity
 *     tags:
 *       - Streaks
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               timezoneOffsetMinutes:
 *                 type: integer
 *                 minimum: -720
 *                 maximum: 840
 *     responses:
 *       200:
 *         description: Daily streak activity recorded
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
streakRouter.post('/check-in', validateRequestBody(streakTimezoneSchema), checkInStreakHandler);

export default streakRouter;
