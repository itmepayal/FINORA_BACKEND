import { NextFunction, Request, Response } from "express";
import { NotFoundError } from "../utils/errors/app.error";

export const notFoundMiddleware = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  next(
    new NotFoundError(
      `Route not found: ${req.method} ${req.originalUrl}`,
      "ROUTE_NOT_FOUND",
    ),
  );
};
