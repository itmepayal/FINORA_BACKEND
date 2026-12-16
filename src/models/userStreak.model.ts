import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IUserStreak extends Document {
    userId: Types.ObjectId;
    activeDates: string[];
    dailyActivityCounts: Map<string, number>;
    longestStreak: number;
    lastActivityAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const userStreakSchema = new Schema<IUserStreak>(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
        },
        activeDates: {
            type: [String],
            default: [],
        },
        dailyActivityCounts: {
            type: Map,
            of: Number,
            default: {},
        },
        longestStreak: {
            type: Number,
            default: 0,
            min: 0,
        },
        lastActivityAt: {
            type: Date,
            default: null,
        },
    },
    {
        collection: 'user_streaks',
        timestamps: true,
        versionKey: false,
    }
);

export const UserStreakModel =
    (mongoose.models.UserStreak as mongoose.Model<IUserStreak>) ||
    mongoose.model<IUserStreak>('UserStreak', userStreakSchema);
