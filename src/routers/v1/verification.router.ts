import express from "express";
import {
  cashfreeWebhookHandler,
  initiateRpdHandler,
  pollRpdStatusHandler,
} from "../../controllers/verification.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateRequestBody, validateRequestParams } from "../../validators";
import {
  initiateRpdSchema,
  verificationIdParamSchema,
} from "../../services/verification/verification.service";

const verificationRouter = express.Router();

/**
 * @openapi
 * /api/v1/verify/webhook/cashfree:
 *   post:
 *     summary: Receive Cashfree V2 Reverse Penny Drop webhook notifications
 *     tags:
 *       - Verification
 *     security: []
 *     responses:
 *       200:
 *         description: Webhook verified and processed idempotently
 *       401:
 *         description: Invalid Cashfree webhook signature
 */
verificationRouter.post("/webhook/cashfree", cashfreeWebhookHandler);

/**
 * @openapi
 * /api/v1/verify/reverse-penny-drop:
 *   post:
 *     summary: Initiate a Cashfree V2 Reverse Penny Drop (₹1 UPI) bank verification
 *     tags:
 *       - Verification
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accountId]
 *             properties:
 *               accountId: { type: string }
 *     responses:
 *       201:
 *         description: Reverse Penny Drop initiated with upiLink and verificationId
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         description: Daily verification limit exceeded
 */
verificationRouter.post(
  "/reverse-penny-drop",
  authenticateJwt,
  validateRequestBody(initiateRpdSchema),
  initiateRpdHandler,
);

/**
 * @openapi
 * /api/v1/verify/reverse-penny-drop/{verificationId}/status:
 *   get:
 *     summary: Poll Cashfree V2 Reverse Penny Drop verification status
 *     tags:
 *       - Verification
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: verificationId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Current verification status and masked bank metadata
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
verificationRouter.get(
  "/reverse-penny-drop/:verificationId/status",
  authenticateJwt,
  validateRequestParams(verificationIdParamSchema),
  pollRpdStatusHandler,
);

export default verificationRouter;
