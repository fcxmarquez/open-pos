/**
 * Sales projection for the admin dashboard sales card (Mes and Quincena).
 *
 * The projection blends the store's recent pace (the last 28 finished days)
 * with the current period's own pace, and treats today as a day in progress,
 * so the number stays sensible on day 1 and day 16 instead of collapsing or
 * spiking when only a few hours of sales exist.
 */

/** Finished days (today excluded) behind the recent pace: 4 weeks, so every weekday counts the same. */
export const RECENT_PACE_WINDOW_DAYS = 28;

/** Finished period days after which the period's own pace and the recent pace weigh the same. */
export const PROJECTION_BLEND_WEIGHT_DAYS = 7;

export interface DailyRevenueRow {
  /** Calendar date as "YYYY-MM-DD" (Mexico City business date). */
  date: string;
  /** Revenue for that day; `null` means the amount is unknown (a blank imported row). */
  revenue: number | null;
}

function dateStringToUtcNoon(dateString: string): Date {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

/** Adds (or subtracts) whole days to a "YYYY-MM-DD" date string. */
export function addDaysToDateString(dateString: string, days: number): string {
  const date = dateStringToUtcNoon(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Number of calendar days from `startDate` (inclusive) to `endDate` (exclusive). */
function countDaysBefore(startDate: string, endDate: string): number {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.round(
    (dateStringToUtcNoon(endDate).getTime() - dateStringToUtcNoon(startDate).getTime()) /
      millisecondsPerDay
  );
}

/** The finished days behind the recent pace: the 28 days before `today`, inclusive. */
export function getRecentPaceWindow(today: string): {
  endDate: string;
  startDate: string;
} {
  return {
    endDate: addDaysToDateString(today, -1),
    startDate: addDaysToDateString(today, -RECENT_PACE_WINDOW_DAYS),
  };
}

/**
 * Finished days of the period (today excluded) that fall on or after the
 * store's first day of data, so a new store does not count days before it
 * existed as $0 days.
 */
export function getFinishedPeriodDays({
  historyStartDate,
  periodStartDate,
  today,
}: {
  historyStartDate: string | null;
  periodStartDate: string;
  today: string;
}): number {
  if (!historyStartDate) {
    return 0;
  }

  const firstDay =
    historyStartDate > periodStartDate ? historyStartDate : periodStartDate;
  return Math.max(0, countDaysBefore(firstDay, today));
}

/**
 * Average daily revenue of the last 28 finished days, crossing month and
 * quincena boundaries.
 *
 * - Live rows win over historical rows for the same date.
 * - Days with no row count as $0 (the store did not sell).
 * - Historical rows with an unknown amount are left out of both the sum and
 *   the day count.
 * - Days before the store's first day of data are left out, so a store with
 *   less than 28 days of history uses the days that exist.
 *
 * Returns `null` when there is no finished day with a known amount.
 */
export function getRecentDailyPace({
  historicalRows,
  historyStartDate,
  liveRows,
  today,
}: {
  historicalRows: DailyRevenueRow[];
  historyStartDate: string | null;
  liveRows: DailyRevenueRow[];
  today: string;
}): number | null {
  if (!historyStartDate) {
    return null;
  }

  const window = getRecentPaceWindow(today);
  const firstDay =
    historyStartDate > window.startDate ? historyStartDate : window.startDate;
  const revenueByDate = new Map<string, number | null>();

  for (const row of historicalRows) {
    revenueByDate.set(row.date, row.revenue);
  }
  for (const row of liveRows) {
    revenueByDate.set(row.date, row.revenue);
  }

  let knownDays = 0;
  let totalRevenue = 0;

  for (let date = firstDay; date <= window.endDate; date = addDaysToDateString(date, 1)) {
    const revenue = revenueByDate.has(date) ? revenueByDate.get(date) : 0;

    if (revenue === null || revenue === undefined) {
      continue;
    }

    knownDays += 1;
    totalRevenue += revenue;
  }

  return knownDays > 0 ? totalRevenue / knownDays : null;
}

export interface PeriodRevenueProjectionInput {
  /** Recent pace (see `getRecentDailyPace`), or `null` when there is no history. */
  baselineDailyRate: number | null;
  /** Days of the period still to come after today. */
  daysAfterToday: number;
  /** Finished days of the period (today excluded). */
  finishedPeriodDays: number;
  /** Period revenue of the finished days (today excluded). */
  finishedPeriodRevenue: number;
  /** Revenue so far today. */
  todayRevenue: number;
}

/**
 * Projects the period's total revenue.
 *
 * `rate = (finishedPeriodRevenue + 7 × baseline) ÷ (finishedPeriodDays + 7)`
 * `projection = finishedPeriodRevenue + max(todayRevenue, rate) + rate × daysAfterToday`
 *
 * With no history, the rate is the period's own pace of finished days. With
 * neither history nor finished days, there is nothing to project from and the
 * result is `null`.
 */
export function projectPeriodRevenue({
  baselineDailyRate,
  daysAfterToday,
  finishedPeriodDays,
  finishedPeriodRevenue,
  todayRevenue,
}: PeriodRevenueProjectionInput): number | null {
  let dailyRate: number;

  if (baselineDailyRate !== null) {
    dailyRate =
      (finishedPeriodRevenue + PROJECTION_BLEND_WEIGHT_DAYS * baselineDailyRate) /
      (finishedPeriodDays + PROJECTION_BLEND_WEIGHT_DAYS);
  } else if (finishedPeriodDays > 0) {
    dailyRate = finishedPeriodRevenue / finishedPeriodDays;
  } else {
    return null;
  }

  return (
    finishedPeriodRevenue +
    Math.max(todayRevenue, dailyRate) +
    dailyRate * Math.max(0, daysAfterToday)
  );
}
