export const IST_OFFSET_MINUTES = 330;
export const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

export interface IstDateParts {
  year: number;
  monthIndex: number; // 0-11
  day: number; // 1-31
}

export function getIstDateParts(date: Date = new Date()): IstDateParts {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    monthIndex: ist.getUTCMonth(),
    day: ist.getUTCDate(),
  };
}

export function toIstDateKey(date: Date = new Date()): string {
  const { year, monthIndex, day } = getIstDateParts(date);
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function startOfIstToday(now: Date = new Date()): Date {
  const { year, monthIndex, day } = getIstDateParts(now);
  return new Date(Date.UTC(year, monthIndex, day) - IST_OFFSET_MS);
}

export function startOfIstTodayUtcCalendar(now: Date = new Date()): Date {
  const { year, monthIndex, day } = getIstDateParts(now);
  return new Date(Date.UTC(year, monthIndex, day));
}

export function daysUntilDueIst(dueDate: Date, now: Date = new Date()): number {
  const dueUtc = new Date(
    Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate()),
  );
  const todayUtc = startOfIstTodayUtcCalendar(now);
  return Math.round((dueUtc.getTime() - todayUtc.getTime()) / 86400000);
}

export function isOverdueIst(
  dueDate: Date,
  status: string,
  now: Date = new Date(),
): boolean {
  return (status === "upcoming" || status === "paying") && daysUntilDueIst(dueDate, now) < 0;
}

export function getIstMonthBounds(month?: string, now: Date = new Date()) {
  const istNow = getIstDateParts(now);
  let year = istNow.year;
  let monthIndex = istNow.monthIndex;

  if (month) {
    const [y, m] = month.split("-").map(Number);
    if (Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12) {
      year = y;
      monthIndex = m - 1;
    }
  }

  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - IST_OFFSET_MS);
  const end = new Date(
    Date.UTC(year, monthIndex, daysInMonth, 23, 59, 59, 999) - IST_OFFSET_MS,
  );
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

  const isCurrentMonth = year === istNow.year && monthIndex === istNow.monthIndex;
  const currentDayInMonth = isCurrentMonth ? istNow.day : 1;
  const remainingDaysInMonth = Math.max(1, daysInMonth - currentDayInMonth + 1);

  return {
    monthKey,
    start,
    end,
    daysInMonth,
    currentDayInMonth,
    remainingDaysInMonth,
  };
}
