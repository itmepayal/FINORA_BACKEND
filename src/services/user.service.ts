import {
    deleteCloudinaryResource,
    getCloudinaryStatus,
    MAX_IMAGE_FILE_SIZE_BYTES,
    uploadImageBuffer,
} from '../config/cloudinary';
import logger from '../config/logger.config';
import { UserModel, UserPreferencesModel, UserSessionModel } from '../models';
import { ApiError } from '../utils/ApiError';
import { UpdateProfileInput } from '../validators/auth.validator';

export async function getMyProfile(userId: string) {
    const user = await UserModel.findOne({ _id: userId, deletedAt: null })
        .select('-passwordHash')
        .exec();

    if (!user) {
        throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }

    const preferences = await UserPreferencesModel.findOneAndUpdate(
        { userId: user._id },
        { $setOnInsert: { userId: user._id } },
        { upsert: true, new: true }
    ).exec();

    return { user, preferences };
}

export async function updateMyProfile(userId: string, input: UpdateProfileInput) {
    const userUpdates: Record<string, unknown> = {};
    if (input.name !== undefined) userUpdates.name = input.name;
    if (input.displayName !== undefined) userUpdates.displayName = input.displayName;
    if (input.avatarUrl !== undefined) userUpdates.avatarUrl = input.avatarUrl;
    if (input.openingBalance !== undefined) userUpdates.openingBalance = input.openingBalance;

    const user =
        Object.keys(userUpdates).length > 0
            ? await UserModel.findOneAndUpdate(
                  { _id: userId, deletedAt: null },
                  { $set: userUpdates },
                  { new: true, runValidators: true }
              )
                  .select('-passwordHash')
                  .exec()
            : await UserModel.findOne({ _id: userId, deletedAt: null })
                  .select('-passwordHash')
                  .exec();

    if (!user) {
        throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }

    const prefUpdates: Record<string, unknown> = {};
    if (input.preferences) {
        for (const [k, v] of Object.entries(input.preferences)) {
            if (v !== undefined) prefUpdates[k] = v;
        }
    }

    const preferences = await UserPreferencesModel.findOneAndUpdate(
        { userId: user._id },
        {
            $setOnInsert: { userId: user._id },
            ...(Object.keys(prefUpdates).length > 0 ? { $set: prefUpdates } : {}),
        },
        { upsert: true, new: true, runValidators: true }
    ).exec();

    return { user, preferences };
}

export async function softDeleteMyAccount(userId: string) {
    const user = await UserModel.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        { $set: { deletedAt: new Date(), isActive: false } },
        { new: true }
    ).exec();

    if (!user) {
        throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }

    await UserSessionModel.updateMany(
        { userId: user._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
    ).exec();
}

function detectImageMimeFromBytes(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }
    if (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return 'image/png';
    }
    if (
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
        return 'image/webp';
    }
    return null;
}

function extractOwnedAvatarPublicId(avatarUrl: string | undefined, userId: string): string | null {
    if (!avatarUrl || !avatarUrl.startsWith('https://res.cloudinary.com/')) {
        return null;
    }
    const match = avatarUrl.match(new RegExp(`/(finora/profiles/user_${userId}_[a-zA-Z0-9_-]+)(?:\\.[a-zA-Z0-9]+)?$`));
    return match ? match[1] : null;
}

export async function uploadMyAvatar(
    userId: string,
    file?: { buffer: Buffer; mimetype: string; size: number }
) {
    if (!file || !file.buffer || file.buffer.length === 0) {
        throw new ApiError(400, 'Image file is required', 'MISSING_FILE');
    }

    if (file.size > MAX_IMAGE_FILE_SIZE_BYTES || file.buffer.length > MAX_IMAGE_FILE_SIZE_BYTES) {
        throw new ApiError(400, 'Image size must not exceed 5 MB', 'FILE_TOO_LARGE');
    }

    const detectedMime = detectImageMimeFromBytes(file.buffer);
    if (!detectedMime) {
        throw new ApiError(
            400,
            'Invalid image content. Allowed formats: JPEG, PNG, WebP',
            'INVALID_FILE_TYPE'
        );
    }

    const cloudinaryStatus = getCloudinaryStatus();
    if (!cloudinaryStatus.configured) {
        throw new ApiError(502, 'Media storage is not configured', 'CLOUDINARY_ERROR');
    }

    const existing = await UserModel.findOne({ _id: userId, deletedAt: null })
        .select('-passwordHash')
        .exec();
    if (!existing) {
        throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }

    const previousPublicId = extractOwnedAvatarPublicId(existing.avatarUrl, userId);

    let uploadResult;
    try {
        uploadResult = await uploadImageBuffer(file.buffer, {
            folder: 'finora/profiles',
            publicId: `user_${userId}_${Date.now()}`,
            overwrite: false,
        });
    } catch (err) {
        logger.error('Cloudinary avatar upload failed', {
            userId,
            error: err instanceof Error ? err.message : 'Unknown error',
        });
        throw new ApiError(502, 'Failed to upload avatar image', 'CLOUDINARY_ERROR');
    }

    const updatedUser = await UserModel.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        { $set: { avatarUrl: uploadResult.secure_url } },
        { new: true, runValidators: true }
    )
        .select('-passwordHash')
        .exec();

    if (!updatedUser) {
        throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }

    if (previousPublicId && previousPublicId !== uploadResult.public_id) {
        try {
            await deleteCloudinaryResource(previousPublicId);
        } catch (cleanupErr) {
            logger.warn('Could not delete previous Cloudinary avatar', {
                userId,
                error: cleanupErr instanceof Error ? cleanupErr.message : 'Cleanup failed',
            });
        }
    }

    return { user: updatedUser };
}
