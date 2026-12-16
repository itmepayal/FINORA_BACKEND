import express from 'express';
import {
    createAccountHandler,
    deleteAccountHandler,
    getAccountsSummaryHandler,
    listAccountsHandler,
    transferAccountsHandler,
    updateAccountHandler,
} from '../../controllers/account.controller';
import { authenticateJwt } from '../../middlewares/auth.middleware';
import {
    validateQueryParams,
    validateRequestBody,
    validateRequestParams,
} from '../../validators';
import {
    createAccountSchema,
    listAccountsQuerySchema,
    objectIdParamSchema,
    transferAccountSchema,
    updateAccountSchema,
} from '../../validators/account.validator';

const accountRouter = express.Router();

accountRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/accounts/summary:
 *   get:
 *     summary: Get integer-paise aggregated account balances, liabilities, and net worth
 *     tags:
 *       - Accounts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: includeArchived
 *         schema:
 *           type: string
 *           enum: [true, false]
 *     responses:
 *       200:
 *         description: Accounts summary with totalBalancePaise, totalOutstandingPaise, and netWorthPaise
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
accountRouter.get('/summary', validateQueryParams(listAccountsQuerySchema), getAccountsSummaryHandler);

/**
 * @openapi
 * /api/v1/accounts:
 *   get:
 *     summary: List authenticated user's financial accounts
 *     tags:
 *       - Accounts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: includeArchived
 *         schema:
 *           type: string
 *           enum: [true, false]
 *     responses:
 *       200:
 *         description: Accounts list and totalBalance returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
accountRouter.get('/', validateQueryParams(listAccountsQuerySchema), listAccountsHandler);

/**
 * @openapi
 * /api/v1/accounts:
 *   post:
 *     summary: Create a new financial account
 *     tags:
 *       - Accounts
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string, example: HDFC Savings }
 *               kind: { type: string, enum: [savings, wallet, cash], default: savings }
 *               openingBalance: { type: number, example: 50000 }
 *               balance: { type: number, example: 50000 }
 *               currency: { type: string, minLength: 3, maxLength: 3, default: INR }
 *               isPrimary: { type: boolean, default: false }
 *               icon: { type: string, default: landmark }
 *     responses:
 *       201:
 *         description: Account created
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       409:
 *         description: Duplicate account name
 */
accountRouter.post('/', validateRequestBody(createAccountSchema), createAccountHandler);

/**
 * @openapi
 * /api/v1/accounts/transfer:
 *   post:
 *     summary: Transfer funds atomically between two user accounts
 *     tags:
 *       - Accounts
 *     security:
 *       - bearerAuth: []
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
 *               occurredAt: { type: string, format: date-time }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       201:
 *         description: Transfer completed and transaction recorded
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
accountRouter.post('/transfer', validateRequestBody(transferAccountSchema), transferAccountsHandler);

/**
 * @openapi
 * /api/v1/accounts/{id}:
 *   patch:
 *     summary: Update a financial account
 *     tags:
 *       - Accounts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               kind: { type: string, enum: [savings, wallet, cash] }
 *               balance: { type: number }
 *               isPrimary: { type: boolean }
 *               icon: { type: string }
 *               isArchived: { type: boolean }
 *     responses:
 *       200:
 *         description: Account updated
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
accountRouter.patch(
    '/:id',
    validateRequestParams(objectIdParamSchema),
    validateRequestBody(updateAccountSchema),
    updateAccountHandler
);

/**
 * @openapi
 * /api/v1/accounts/{id}:
 *   delete:
 *     summary: Soft-delete a financial account
 *     tags:
 *       - Accounts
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
 *         description: Account deleted
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
accountRouter.delete('/:id', validateRequestParams(objectIdParamSchema), deleteAccountHandler);

export default accountRouter;
