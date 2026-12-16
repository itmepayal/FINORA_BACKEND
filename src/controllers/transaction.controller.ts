import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import * as transactionService from '../services/transaction.service';
import { ApiError } from '../utils/ApiError';
import { ApiResponse } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const listTransactionsHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const { items, pagination } = await transactionService.listTransactions(
            req.user.id,
            req.query as Record<string, unknown>
        );
        return ApiResponse.paginated(items, pagination, 'Transactions fetched successfully').send(res);
    }
);

export const getTransactionSummaryHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const startDate = req.query.startDate ? new Date(String(req.query.startDate)) : undefined;
        const endDate = req.query.endDate ? new Date(String(req.query.endDate)) : undefined;
        const summary = await transactionService.getTransactionSummary(
            req.user.id,
            startDate,
            endDate
        );
        return ApiResponse.ok(summary, 'Transaction summary fetched successfully').send(res);
    }
);

export const getTransactionByIdHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const data = await transactionService.getTransactionById(
            req.user.id,
            req.params.id as string
        );
        return ApiResponse.ok(data, 'Transaction fetched successfully').send(res);
    }
);

export const createTransactionHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const data = await transactionService.createTransaction(req.user.id, req.body);
        return ApiResponse.created(data, 'Transaction recorded successfully').send(res);
    }
);

export const updateTransactionHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const data = await transactionService.updateTransaction(
            req.user.id,
            req.params.id as string,
            req.body
        );
        return ApiResponse.updated(data, 'Transaction updated successfully').send(res);
    }
);

export const deleteTransactionHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        await transactionService.deleteTransaction(req.user.id, req.params.id as string);
        return ApiResponse.deleted('Transaction deleted successfully').send(res);
    }
);
