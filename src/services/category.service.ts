import { TransactionCategoryModel } from '../models';
import { ApiError } from '../utils/ApiError';
import {
    CreateCategoryInput,
    UpdateCategoryInput,
} from '../validators/category.validator';

export async function listCategories(userId: string, kind?: string) {
    const filter: Record<string, unknown> = {
        $or: [{ userId: null }, { userId }],
    };
    if (kind && kind !== 'all') {
        filter.kind = { $in: [kind, 'all'] };
    }

    const categories = await TransactionCategoryModel.find(filter)
        .sort({ userId: 1, name: 1 })
        .exec();

    return { categories };
}

export async function createCategory(userId: string, input: CreateCategoryInput) {
    const duplicate = await TransactionCategoryModel.findOne({
        userId,
        name: new RegExp(`^${input.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    }).exec();

    if (duplicate) {
        throw new ApiError(409, 'Category with this name already exists', 'DUPLICATE_CATEGORY');
    }

    const category = await TransactionCategoryModel.create({
        userId,
        name: input.name,
        icon: input.icon,
        kind: input.kind,
    });

    return { category };
}

export async function updateCategory(
    userId: string,
    categoryId: string,
    input: UpdateCategoryInput
) {
    const existing = await TransactionCategoryModel.findById(categoryId).exec();
    if (!existing) {
        throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
    }
    if (!existing.userId || existing.userId.toString() !== userId) {
        throw ApiError.forbidden('You can only modify your own custom categories', 'FORBIDDEN');
    }

    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.icon !== undefined) updates.icon = input.icon;
    if (input.kind !== undefined) updates.kind = input.kind;

    const category = await TransactionCategoryModel.findOneAndUpdate(
        { _id: categoryId, userId },
        { $set: updates },
        { new: true, runValidators: true }
    ).exec();

    return { category };
}

export async function deleteCategory(userId: string, categoryId: string) {
    const existing = await TransactionCategoryModel.findById(categoryId).exec();
    if (!existing) {
        throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
    }
    if (!existing.userId || existing.userId.toString() !== userId) {
        throw ApiError.forbidden('You can only delete your own custom categories', 'FORBIDDEN');
    }

    await TransactionCategoryModel.deleteOne({ _id: categoryId, userId }).exec();
}
