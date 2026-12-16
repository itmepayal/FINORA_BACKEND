import { Request, Response } from 'express';
import logger from '../config/logger.config';
import { ApiResponse } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const pingHandler = asyncHandler(async (_req: Request, res: Response) => {
    logger.info('Ping request received');
    return ApiResponse.ok({ message: 'Pong!' }, 'Pong!').send(res);
});
