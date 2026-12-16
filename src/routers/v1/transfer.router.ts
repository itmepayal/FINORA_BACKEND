import express from "express";
import rateLimit from "express-rate-limit";
import { createTransferHandler } from "../../controllers/transfer.controller";
import { authenticateJwt, type AuthenticatedRequest } from "../../middlewares/auth.middleware";
import { validateRequestBody } from "../../validators";
import { createTransferSchema } from "../../validators/transfer.validator";

const transferRouter = express.Router();

const transferRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as AuthenticatedRequest).user?.id || req.ip || "anonymous",
  message: {
    success: false,
    message: "Too many transfer requests. Please wait a minute and try again.",
    error: { code: "RATE_LIMIT_EXCEEDED", details: [] },
  },
});

transferRouter.use(authenticateJwt);
transferRouter.use(transferRateLimiter);

/**
 * @openapi
 * /api/v1/transfers:
 *   post:
 *     summary: Atomically transfer funds between two accounts or pay a liability
 *     tags:
 *       - Transfers
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, maxLength: 64 }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fromAccountId, toAccountId, amount]
 *             properties:
 *               fromAccountId: { type: string }
 *               toAccountId: { type: string }
 *               amount: { type: number, minimum: 0.01 }
 *               date: { type: string, format: date-time }
 *               note: { type: string, maxLength: 200 }
 *     responses:
 *       201:
 *         description: Transfer created
 *       200:
 *         description: Idempotent replay (Idempotent-Replay header set to true)
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       409:
 *         description: Idempotency-Key reused with different payload
 */
transferRouter.post("/", validateRequestBody(createTransferSchema), createTransferHandler);

export default transferRouter;
