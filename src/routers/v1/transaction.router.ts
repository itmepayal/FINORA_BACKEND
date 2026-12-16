import express from 'express';
import {
    createTransactionHandler,
    deleteTransactionHandler,
    getTransactionByIdHandler,
    getTransactionSummaryHandler,
    listTransactionsHandler,
    updateTransactionHandler,
} from '../../controllers/transaction.controller';
import { authenticateJwt } from '../../middlewares/auth.middleware';
import {
    validateQueryParams,
    validateRequestBody,
    validateRequestParams,
} from '../../validators';
import { objectIdParamSchema } from '../../validators/account.validator';
import {
    createTransactionSchema,
    listTransactionsQuerySchema,
    transactionSummaryQuerySchema,
    updateTransactionSchema,
} from '../../validators/transaction.validator';

const transactionRouter = express.Router();

transactionRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/transactions/summary:
 *   get:
 *     summary: Get income, expense, transfer, net cashflow, and category breakdown summary
 *     tags:
 *       - Transactions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: endDate
 *         schema: { type: string, format: date-time }
 *     responses:
 *       200:
 *         description: Summary returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
transactionRouter.get(
    '/summary',
    validateQueryParams(transactionSummaryQuerySchema),
    getTransactionSummaryHandler
);

/**
 * @openapi
 * /api/v1/transactions:
 *   get:
 *     summary: List paginated transactions with filtering and search
 *     tags:
 *       - Transactions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: type
 *         schema: { type: string, enum: [expense, income, transfer] }
 *       - in: query
 *         name: categoryId
 *         schema: { type: string }
 *       - in: query
 *         name: accountId
 *         schema: { type: string }
 *       - in: query
 *         name: startDate
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: endDate
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200:
 *         description: Paginated transactions list returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
transactionRouter.get(
    '/',
    validateQueryParams(listTransactionsQuerySchema),
    listTransactionsHandler
);

/**
 * @openapi
 * /api/v1/transactions/{id}:
 *   get:
 *     summary: Get a single transaction by ID
 *     tags:
 *       - Transactions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Transaction details returned
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
transactionRouter.get(
    '/:id',
    validateRequestParams(objectIdParamSchema),
    getTransactionByIdHandler
);

/**
 * @openapi
 * /api/v1/transactions:
 *   post:
 *     summary: Record a new income, expense, or transfer transaction
 *     tags:
 *       - Transactions
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [categoryId, type, amount, name]
 *             properties:
 *               accountId: { type: string, nullable: true }
 *               toAccountId: { type: string, nullable: true }
 *               categoryId: { type: string }
 *               type: { type: string, enum: [expense, income, transfer] }
 *               amount: { type: number, minimum: 0.01 }
 *               currency: { type: string, default: INR }
 *               name: { type: string, example: Grocery Store }
 *               occurredAt: { type: string, format: date-time }
 *               paymentMethod: { type: string, example: UPI }
 *               note: { type: string }
 *               idempotencyKey: { type: string }
 *     responses:
 *       201:
 *         description: Transaction created
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
transactionRouter.post(
    '/',
    validateRequestBody(createTransactionSchema),
    createTransactionHandler
);

/**
 * @openapi
 * /api/v1/transactions/{id}:
 *   patch:
 *     summary: Update a transaction and reconcile linked account balance
 *     tags:
 *       - Transactions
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
 *               accountId: { type: string, nullable: true }
 *               categoryId: { type: string }
 *               type: { type: string, enum: [expense, income, transfer] }
 *               amount: { type: number }
 *               name: { type: string }
 *               occurredAt: { type: string, format: date-time }
 *               paymentMethod: { type: string, nullable: true }
 *               note: { type: string, nullable: true }
 *     responses:
 *       200:
 *         description: Transaction updated
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
transactionRouter.patch(
    '/:id',
    validateRequestParams(objectIdParamSchema),
    validateRequestBody(updateTransactionSchema),
    updateTransactionHandler
);

/**
 * @openapi
 * /api/v1/transactions/{id}:
 *   delete:
 *     summary: Soft-delete a transaction and reverse its account balance impact
 *     tags:
 *       - Transactions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Transaction deleted
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
transactionRouter.delete(
    '/:id',
    validateRequestParams(objectIdParamSchema),
    deleteTransactionHandler
);

export default transactionRouter;
