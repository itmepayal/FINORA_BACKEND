import express from "express";
import {
  createAssetHandler,
  createInvestmentHandler,
  createLiabilityHandler,
  deleteAssetHandler,
  deleteInvestmentHandler,
  deleteLiabilityHandler,
  disposeAssetHandler,
  getWealthSummaryHandler,
  listAssetsHandler,
  listInvestmentsHandler,
  listLiabilitiesHandler,
  repayLiabilityHandler,
  sellInvestmentHandler,
  updateAssetHandler,
  updateInvestmentHandler,
  updateLiabilityHandler,
} from "../../controllers/wealth.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { validateRequestBody, validateRequestParams } from "../../validators";
import {
  createLiabilitySchema,
  createWealthItemSchema,
  disposeAssetSchema,
  repayLiabilitySchema,
  sellInvestmentSchema,
  updateLiabilitySchema,
  updateWealthItemSchema,
  wealthIdParamSchema,
} from "../../validators/wealth.validator";

const wealthRouter = express.Router();

wealthRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/wealth/summary:
 *   get:
 *     summary: Get unified Net Worth, asset allocation, investments, physical assets, and liabilities
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Wealth summary fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.get("/summary", getWealthSummaryHandler);

/**
 * @openapi
 * /api/v1/wealth/investments:
 *   get:
 *     summary: List authenticated user's investments
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Investments fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.get("/investments", listInvestmentsHandler);

/**
 * @openapi
 * /api/v1/wealth/investments:
 *   post:
 *     summary: Create a new investment record
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, assetType, value]
 *             properties:
 *               name: { type: string, example: "Nifty 50 Index Fund" }
 *               assetType: { type: string, example: "Mutual Fund" }
 *               value: { type: number, example: 150000 }
 *               valuedAt: { type: string, format: date-time }
 *               accountId: { type: string, nullable: true, description: "Optional cash account to debit via investment_purchase" }
 *               quantity: { type: number, example: 10 }
 *               costBasis: { type: number, example: 150000 }
 *               currency: { type: string, example: "INR" }
 *               idempotencyKey: { type: string }
 *     responses:
 *       201:
 *         description: Investment record created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.post(
  "/investments",
  validateRequestBody(createWealthItemSchema),
  createInvestmentHandler,
);

/**
 * @openapi
 * /api/v1/wealth/investments/{id}:
 *   patch:
 *     summary: Update an investment record
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               assetType: { type: string }
 *               value: { type: number }
 *               valuedAt: { type: string, format: date-time }
 *     responses:
 *       200:
 *         description: Investment record updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.patch(
  "/investments/:id",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(updateWealthItemSchema),
  updateInvestmentHandler,
);

/**
 * @openapi
 * /api/v1/wealth/investments/{id}:
 *   delete:
 *     summary: Soft-delete an investment record
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Investment record deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.delete(
  "/investments/:id",
  validateRequestParams(wealthIdParamSchema),
  deleteInvestmentHandler,
);

/**
 * @openapi
 * /api/v1/wealth/investments/{id}/sell:
 *   post:
 *     summary: Sell or redeem an investment holding and credit cash proceeds to an account
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accountId, proceeds]
 *             properties:
 *               accountId: { type: string }
 *               proceeds: { type: number, example: 25000 }
 *               quantity: { type: number }
 *               soldAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       200:
 *         description: Investment sold and cash proceeds credited
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       409:
 *         description: Investment already sold
 */
wealthRouter.post(
  "/investments/:id/sell",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(sellInvestmentSchema),
  sellInvestmentHandler,
);

/**
 * @openapi
 * /api/v1/wealth/assets:
 *   get:
 *     summary: List authenticated user's wealth assets
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Wealth assets fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.get("/assets", listAssetsHandler);

/**
 * @openapi
 * /api/v1/wealth/assets:
 *   post:
 *     summary: Create a new wealth asset
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, assetType, value]
 *             properties:
 *               name: { type: string, example: "Gold Coins" }
 *               assetType: { type: string, example: "Gold" }
 *               value: { type: number, example: 85000 }
 *               valuedAt: { type: string, format: date-time }
 *     responses:
 *       201:
 *         description: Wealth asset created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.post(
  "/assets",
  validateRequestBody(createWealthItemSchema),
  createAssetHandler,
);

/**
 * @openapi
 * /api/v1/wealth/assets/{id}/dispose:
 *   post:
 *     summary: Dispose of a wealth asset and optionally credit sale proceeds to an account
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accountId: { type: string, nullable: true }
 *               proceeds: { type: number, example: 50000 }
 *               disposedAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       200:
 *         description: Wealth asset disposed
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.post(
  "/assets/:id/dispose",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(disposeAssetSchema),
  disposeAssetHandler,
);

/**
 * @openapi
 * /api/v1/wealth/assets/{id}:
 *   patch:
 *     summary: Update a wealth asset
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               assetType: { type: string }
 *               value: { type: number }
 *               valuedAt: { type: string, format: date-time }
 *     responses:
 *       200:
 *         description: Wealth asset updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.patch(
  "/assets/:id",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(updateWealthItemSchema),
  updateAssetHandler,
);

/**
 * @openapi
 * /api/v1/wealth/assets/{id}:
 *   delete:
 *     summary: Soft-delete a wealth asset
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Wealth asset deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.delete(
  "/assets/:id",
  validateRequestParams(wealthIdParamSchema),
  deleteAssetHandler,
);

/**
 * @openapi
 * /api/v1/wealth/liabilities:
 *   get:
 *     summary: List authenticated user's liabilities (credit cards & loans)
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Liabilities fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.get("/liabilities", listLiabilitiesHandler);

/**
 * @openapi
 * /api/v1/wealth/liabilities:
 *   post:
 *     summary: Create a new liability (credit card or loan)
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, liabilityType, balance]
 *             properties:
 *               type: { type: string, enum: [credit_card, loan], default: credit_card }
 *               name: { type: string, example: "HDFC Millennia Card" }
 *               liabilityType: { type: string, example: "Credit Card" }
 *               balance: { type: number, example: 12500 }
 *               emi: { type: number, example: 0 }
 *               minDue: { type: number, example: 1250 }
 *               dueDate: { type: string, format: date-time }
 *               linkedAccountId: { type: string }
 *               disburseToAccountId: { type: string, nullable: true, description: "Optional cash account to credit via loan_disbursement" }
 *               currency: { type: string, example: "INR" }
 *               interestRatePct: { type: number, example: 9.5 }
 *               termMonths: { type: integer, example: 24 }
 *               lender: { type: string, example: "HDFC Bank" }
 *               idempotencyKey: { type: string }
 *     responses:
 *       201:
 *         description: Liability created successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
wealthRouter.post(
  "/liabilities",
  validateRequestBody(createLiabilitySchema),
  createLiabilityHandler,
);

/**
 * @openapi
 * /api/v1/wealth/liabilities/{id}:
 *   patch:
 *     summary: Update a liability record
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type: { type: string, enum: [credit_card, loan] }
 *               name: { type: string }
 *               liabilityType: { type: string }
 *               balance: { type: number }
 *               emi: { type: number, nullable: true }
 *               minDue: { type: number, nullable: true }
 *               dueDate: { type: string, format: date-time, nullable: true }
 *               linkedAccountId: { type: string, nullable: true }
 *     responses:
 *       200:
 *         description: Liability updated successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.patch(
  "/liabilities/:id",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(updateLiabilitySchema),
  updateLiabilityHandler,
);

/**
 * @openapi
 * /api/v1/wealth/liabilities/{id}:
 *   delete:
 *     summary: Soft-delete a liability record
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Liability deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
wealthRouter.delete(
  "/liabilities/:id",
  validateRequestParams(wealthIdParamSchema),
  deleteLiabilityHandler,
);

/**
 * @openapi
 * /api/v1/wealth/liabilities/{id}/repay:
 *   post:
 *     summary: Record a loan or liability repayment (principal, interest, and/or fee) via the central ledger
 *     tags:
 *       - Wealth
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accountId]
 *             properties:
 *               accountId: { type: string }
 *               principal: { type: number, example: 10000 }
 *               interest: { type: number, example: 2000 }
 *               fee: { type: number, example: 0 }
 *               paidAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       200:
 *         description: Liability repayment recorded successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       409:
 *         description: Concurrent modification
 */
wealthRouter.post(
  "/liabilities/:id/repay",
  validateRequestParams(wealthIdParamSchema),
  validateRequestBody(repayLiabilitySchema),
  repayLiabilityHandler,
);

export default wealthRouter;
