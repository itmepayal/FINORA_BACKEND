import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import * as streakService from '../services/streak.service';
import { ApiError } from '../utils/ApiError';
import { ApiResponse } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getMyStreakHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) {
            throw ApiError.unauthorized('Authentication required');
        }
        const parsed = streakService.streakTimezoneSchema.parse(req.query);
        const summary = await streakService.getUserStreakSummary(
            req.user.id,
            parsed.timezoneOffsetMinutes
        );
        return ApiResponse.ok(summary, 'Day streak fetched successfully').send(res);
    }
);

export const checkInStreakHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) {
            throw ApiError.unauthorized('Authentication required');
        }
        const parsed = streakService.streakTimezoneSchema.parse(req.body ?? {});
        const summary = await streakService.recordUserDailyCheckIn(
            req.user.id,
            parsed.timezoneOffsetMinutes
        );
        return ApiResponse.ok(summary, 'Daily streak activity recorded').send(res);
    }
);
