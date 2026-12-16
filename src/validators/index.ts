import { NextFunction, Request, Response } from 'express';
import { ZodTypeAny } from 'zod';
import logger from '../config/logger.config';

export const validateRequestBody = (schema: ZodTypeAny) => {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            logger.debug('Validating request body');
            req.body = await schema.parseAsync(req.body);
            next();
        } catch (error) {
            next(error);
        }
    };
};

export const validateQueryParams = (schema: ZodTypeAny) => {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            logger.debug('Validating query params');
            await schema.parseAsync(req.query);
            next();
        } catch (error) {
            next(error);
        }
    };
};

export const validateRequestParams = (schema: ZodTypeAny) => {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            logger.debug('Validating route params');
            req.params = (await schema.parseAsync(req.params)) as Request['params'];
            next();
        } catch (error) {
            next(error);
        }
    };
};

export const validateRequest = (schemas: {
    body?: ZodTypeAny;
    query?: ZodTypeAny;
    params?: ZodTypeAny;
}) => {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            if (schemas.params) {
                req.params = (await schemas.params.parseAsync(req.params)) as Request['params'];
            }
            if (schemas.query) {
                await schemas.query.parseAsync(req.query);
            }
            if (schemas.body) {
                req.body = await schemas.body.parseAsync(req.body);
            }
            next();
        } catch (error) {
            next(error);
        }
    };
};
