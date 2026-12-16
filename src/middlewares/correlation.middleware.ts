import { NextFunction, Request, Response } from 'express';
import { v4 as uuidV4 } from 'uuid';
import { asyncLocalStorage } from '../utils/helpers/request.helpers';

export const attachCorrelationIdMiddleware = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    const incomingId = req.headers['x-request-id'] || req.headers['x-correlation-id'];
    const correlationId =
        typeof incomingId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId)
            ? incomingId
            : uuidV4();

    req.headers['x-correlation-id'] = correlationId;
    res.setHeader('X-Request-Id', correlationId);

    asyncLocalStorage.run({ correlationId }, () => {
        next();
    });
};
