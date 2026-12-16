import { z } from 'zod';
import { TransactionModel, UserStreakModel } from '../models';

export const MILESTONE_TARGETS = [3, 7, 14, 30, 60, 100] as const;

export const streakTimezoneSchema = z.object({
    timezoneOffsetMinutes: z.coerce.number().int().min(-720).max(840).default(0),
});

export function toDateKey(date: Date, timezoneOffsetMinutes = 0): string {
    const shifted = new Date(date.getTime() - timezoneOffsetMinutes * 60_000);
    return shifted.toISOString().slice(0, 10);
}

export function addDaysToKey(dateKey: string, deltaDays: number): string {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
}

export type CalendarDayStatus = 'completed' | 'pending' | 'missed' | 'future';

export function getDateStatus(
    dateKey: string,
    todayKey: string,
    activeSet: Set<string>
): CalendarDayStatus {
    if (dateKey > todayKey) return 'future';
    if (activeSet.has(dateKey)) return 'completed';
    if (dateKey === todayKey) return 'pending';
    return 'missed';
}

export function computeStreakMetrics(
    rawDateKeys: string[],
    todayKey: string,
    storedLongest = 0
) {
    const uniqueSorted = Array.from(
        new Set(rawDateKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= todayKey))
    ).sort();

    const dateSet = new Set(uniqueSorted);
    const todayCompleted = dateSet.has(todayKey);
    const yesterdayKey = addDaysToKey(todayKey, -1);

    let currentStreak = 0;
    let cursor = todayCompleted ? todayKey : dateSet.has(yesterdayKey) ? yesterdayKey : null;
    while (cursor && dateSet.has(cursor)) {
        currentStreak += 1;
        cursor = addDaysToKey(cursor, -1);
    }

    let computedLongest = 0;
    let run = 0;
    let prevKey: string | null = null;
    for (const key of uniqueSorted) {
        if (prevKey && addDaysToKey(prevKey, 1) === key) {
            run += 1;
        } else {
            run = 1;
        }
        if (run > computedLongest) computedLongest = run;
        prevKey = key;
    }

    const longestStreak = Math.max(computedLongest, storedLongest, currentStreak);
    const nextMilestone =
        MILESTONE_TARGETS.find((target) => target > currentStreak) ??
        MILESTONE_TARGETS[MILESTONE_TARGETS.length - 1];

    const milestones = MILESTONE_TARGETS.map((days) => ({
        days,
        achieved: longestStreak >= days,
        progress: Math.min(1, currentStreak / days),
    }));

    return {
        currentStreak,
        longestStreak,
        todayCompleted,
        todayKey,
        totalActiveDays: uniqueSorted.length,
        activeDates: uniqueSorted.slice(-90),
        nextMilestone,
        milestones,
    };
}

export async function getUserStreakSummary(userId: string, timezoneOffsetMinutes = 0) {
    const todayKey = toDateKey(new Date(), timezoneOffsetMinutes);

    const [streakDoc, txDocs] = await Promise.all([
        UserStreakModel.findOne({ userId }).exec(),
        TransactionModel.find({ userId, deletedAt: null })
            .select('occurredAt')
            .lean()
            .exec(),
    ]);

    const txDateKeys = txDocs.map((tx) => toDateKey(new Date(tx.occurredAt), timezoneOffsetMinutes));
    const storedDates = streakDoc?.activeDates ?? [];
    const combinedDates = [...storedDates, ...txDateKeys];

    const metrics = computeStreakMetrics(
        combinedDates,
        todayKey,
        streakDoc?.longestStreak ?? 0
    );

    // Automatically persist newly detected qualifying transaction dates without duplicates
    if (txDateKeys.length > 0 && streakDoc) {
        const missingTxDates = Array.from(new Set(txDateKeys)).filter(
            (k) => !storedDates.includes(k) && k <= todayKey
        );
        if (missingTxDates.length > 0 || metrics.longestStreak > (streakDoc.longestStreak ?? 0)) {
            await UserStreakModel.updateOne(
                { userId },
                {
                    ...(missingTxDates.length > 0
                        ? { $addToSet: { activeDates: { $each: missingTxDates } } }
                        : {}),
                    $set: { longestStreak: metrics.longestStreak },
                }
            ).exec();
        }
    }

    const todayActivityCount =
        (streakDoc?.dailyActivityCounts?.get(todayKey) ?? 0) +
        txDateKeys.filter((k) => k === todayKey).length;

    return {
        ...metrics,
        todayActivityCount,
    };
}

export async function recordUserDailyCheckIn(userId: string, timezoneOffsetMinutes = 0) {
    const now = new Date();
    const todayKey = toDateKey(now, timezoneOffsetMinutes);

    const doc = await UserStreakModel.findOneAndUpdate(
        { userId },
        {
            $setOnInsert: { userId },
            $addToSet: { activeDates: todayKey },
            $inc: { [`dailyActivityCounts.${todayKey}`]: 1 },
            $set: { lastActivityAt: now },
        },
        { upsert: true, new: true }
    ).exec();

    const summary = await getUserStreakSummary(userId, timezoneOffsetMinutes);
    if (summary.longestStreak > (doc.longestStreak ?? 0)) {
        doc.longestStreak = summary.longestStreak;
        await doc.save();
    }

    return summary;
}
