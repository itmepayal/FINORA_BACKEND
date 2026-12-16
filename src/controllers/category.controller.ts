import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import * as categoryService from '../services/category.service';
import { ApiError } from '../utils/ApiError';
import { ApiResponse } from '../utils/ApiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const listCategoriesHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
        const data = await categoryService.listCategories(req.user.id, kind);
        return ApiResponse.ok(data, 'Categories fetched successfully').send(res);
    }
);

export const createCategoryHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const data = await categoryService.createCategory(req.user.id, req.body);
        return ApiResponse.created(data, 'Category created successfully').send(res);
    }
);

export const updateCategoryHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        const data = await categoryService.updateCategory(
            req.user.id,
            req.params.id as string,
            req.body
        );
        return ApiResponse.updated(data, 'Category updated successfully').send(res);
    }
);

export const deleteCategoryHandler = asyncHandler(
    async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) throw ApiError.unauthorized('Authentication required');
        await categoryService.deleteCategory(req.user.id, req.params.id as string);
        return ApiResponse.deleted('Category deleted successfully').send(res);
    }
);
