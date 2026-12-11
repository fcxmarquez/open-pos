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

/** Daily revenue of finished days, from live sales and imported history. */
export interface DailyRevenueHistory {
  /** Imported days (`historical_daily_sales`); a `null` revenue is a blank row. */
  historicalRows: DailyRevenueRow[];
  /** First date with any live session or imported row, or `null` with no data. */
  historyStartDate: string | null;
  /** Live sales per session date. They win over imported rows for the same date. */
  liveRows: DailyRevenueRow[];
  /** Today as "YYYY-MM-DD" (Mexico City). Today is never a finished day. */
  today: string;
}

export interface FinishedDaysSummary {
  /** Finished days with a known amount, including days without sales ($0). */
  knownDays: number;
  /** Revenue of the finished days with a known amount. */
  knownRevenue: number;
  /** Finished days whose amount is unknown (blank imported rows). */
  unknownDays: number;
}

/**
 * Summarizes the finished days from `startDate` up to the day before `today`,
 * using the same rules for the recent pace and for the current period:
 *
 * - Live rows win over imported rows for the same date.
 * - Days with no row are known $0 days (the store did not sell).
 * - Imported rows with an unknown amount are unknown days: they are left out
 *   of the known sum and the known day count.
 * - Days before the store's first day of data are skipped, so a new store
 *   only uses the days that exist.
 */
export function summarizeFinishedDays({
  historicalRows,
  historyStartDate,
  liveRows,
  startDate,
  today,
}: DailyRevenueHistory & { startDate: string }): FinishedDaysSummary {
  const summary: FinishedDaysSummary = { knownDays: 0, knownRevenue: 0, unknownDays: 0 };

  if (!historyStartDate) {
    return summary;
  }

  const revenueByDate = new Map<string, number | null>();

  for (const row of historicalRows) {
    revenueByDate.set(row.date, row.revenue);
  }
  for (const row of liveRows) {
    revenueByDate.set(row.date, row.revenue);
  }

  const firstDay = historyStartDate > startDate ? historyStartDate : startDate;

  for (let date = firstDay; date < today; date = addDaysToDateString(date, 1)) {
    const revenue = revenueByDate.has(date) ? revenueByDate.get(date) : 0;

    if (revenue === null || revenue === undefined) {
      summary.unknownDays += 1;
      continue;
    }

    summary.knownDays += 1;
    summary.knownRevenue += revenue;
  }

  return summary;
}

/**
 * Average daily revenue of the last 28 finished days, crossing month and
 * quincena boundaries (see `summarizeFinishedDays` for how days count).
 *
 * Returns `null` when there is no finished day with a known amount.
 */
export function getRecentDailyPace(history: DailyRevenueHistory): number | null {
  const { knownDays, knownRevenue } = summarizeFinishedDays({
    ...history,
    startDate: getRecentPaceWindow(history.today).startDate,
  });

  return knownDays > 0 ? knownRevenue / knownDays : null;
}

export interface PeriodRevenueProjectionInput {
  /** Recent pace (see `getRecentDailyPace`), or `null` when there is no history. */
  baselineDailyRate: number | null;
  /** Days of the period still to come after today. */
  daysAfterToday: number;
  /** Finished days of the period with a known amount (today excluded). */
  finishedPeriodDays: number;
  /** Revenue of those finished days, live and imported. */
  finishedPeriodRevenue: number;
  /** Revenue so far today. */
  todayRevenue: number;
  /** Finished days of the period with an unknown amount; they are estimated at the rate. */
  unknownFinishedDays: number;
}

/**
 * Projects the period's total revenue.
 *
 * `rate = (finishedPeriodRevenue + 7 × baseline) ÷ (finishedPeriodDays + 7)`
 * `projection = finishedPeriodRevenue + max(todayRevenue, rate) + rate × (daysAfterToday + unknownFinishedDays)`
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
  unknownFinishedDays,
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

  const estimatedDays = Math.max(0, daysAfterToday) + Math.max(0, unknownFinishedDays);

  return (
    finishedPeriodRevenue + Math.max(todayRevenue, dailyRate) + dailyRate * estimatedDays
  );
}
