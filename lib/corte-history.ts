import { format } from "date-fns";
import { defaultLocale, type Locale } from "@/lib/i18n/config";
import { getDateFnsLocale } from "@/lib/i18n/date-locale";
import { formatQuincenaDateRange } from "@/lib/utils";

export const CORTE_HISTORY_RANGES = ["1S", "15D", "1M", "6M", "1A"] as const;
export const MONTH_CORTE_HISTORY_RANGES = ["1S", "1M", "6M", "1A"] as const;

export type CorteHistoryRange = (typeof CORTE_HISTORY_RANGES)[number];
export type CorteHistoryView = "bar" | "line";
export type CorteHistoryGranularity = "day" | "month";

/** Message keys under corte.history.* for range tab labels. */
export const CORTE_HISTORY_RANGE_LABEL_KEYS = {
  "1S": "range1S",
  "15D": "range15D",
  "1M": "range1M",
  "6M": "range6M",
  "1A": "range1A",
} as const satisfies Record<CorteHistoryRange, string>;

/** Message keys under corte.history.* for range tab aria-labels. */
export const CORTE_HISTORY_RANGE_ARIA_KEYS = {
  "1S": "range1SAria",
  "15D": "range15DAria",
  "1M": "range1MAria",
  "6M": "range6MAria",
  "1A": "range1AAria",
} as const satisfies Record<CorteHistoryRange, string>;

export function getVisibleCorteHistoryRanges(
  includeQuincena: boolean
): readonly CorteHistoryRange[] {
  return includeQuincena ? CORTE_HISTORY_RANGES : MONTH_CORTE_HISTORY_RANGES;
}

export function resolveCorteHistoryRange(
  range: CorteHistoryRange,
  includeQuincena: boolean
): CorteHistoryRange {
  return !includeQuincena && range === "15D" ? "1M" : range;
}

export interface CorteHistoryWindow {
  endDate: string;
  granularity: CorteHistoryGranularity;
  label: string;
  offset: number;
  range: CorteHistoryRange;
  startDate: string;
}

export interface CorteHistoryBucket {
  closedSessions: number;
  hasData: boolean;
  key: string;
  label: string;
  revenue: number;
  tooltipLabel: string;
}

export interface CorteHistoryBucketRow {
  bucket: string;
  closedSessions: number;
  revenue: number | null;
  source?: "historical" | "live";
}

export interface CorteHistoryData extends CorteHistoryWindow {
  buckets: CorteHistoryBucket[];
  closedSessionsCount: number;
  hasData: boolean;
  totalRevenue: number;
}

export function isCorteHistoryRange(value: unknown): value is CorteHistoryRange {
  return (
    typeof value === "string" && CORTE_HISTORY_RANGES.includes(value as CorteHistoryRange)
  );
}

export function isCorteHistoryView(value: unknown): value is CorteHistoryView {
  return value === "bar" || value === "line";
}

export function normalizeCorteHistoryOffset(offset: unknown): number {
  return typeof offset === "number" && Number.isInteger(offset) && offset > 0
    ? offset
    : 0;
}

function getDateParts(dateString: string): {
  day: number;
  month: number;
  year: number;
} {
  const [year, month, day] = dateString.split("-").map(Number);
  return { day, month, year };
}

function dateStringFromParts(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day, 12)).toISOString().slice(0, 10);
}

function utcDateFromString(dateString: string): Date {
  const { day, month, year } = getDateParts(dateString);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function localDateFromString(dateString: string): Date {
  const { day, month, year } = getDateParts(dateString);
  return new Date(year, month - 1, day, 12);
}

function addDays(dateString: string, days: number): string {
  const date = utcDateFromString(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonthsToStart(dateString: string, months: number): string {
  const { month, year } = getDateParts(dateString);
  return dateStringFromParts(year, month - 1 + months, 1);
}

function endOfMonth(dateString: string): string {
  const { month, year } = getDateParts(dateString);
  return dateStringFromParts(year, month, 0);
}

function formatPlainDate(dateString: string, pattern: string, locale: Locale): string {
  return format(localDateFromString(dateString), pattern, {
    locale: getDateFnsLocale(locale),
  });
}

function formatDateRangeLabel(
  startDate: string,
  endDate: string,
  locale: Locale
): string {
  return `${formatPlainDate(startDate, "d MMM", locale)} - ${formatPlainDate(
    endDate,
    "d MMM yyyy",
    locale
  )}`;
}

export function getCorteHistoryWindow(
  range: CorteHistoryRange,
  offset: number,
  today: string,
  locale: Locale = defaultLocale
): CorteHistoryWindow {
  const normalizedOffset = normalizeCorteHistoryOffset(offset);
  const { month, year } = getDateParts(today);

  if (range === "1S") {
    const weekday = utcDateFromString(today).getUTCDay();
    const daysSinceMonday = (weekday + 6) % 7;
    const startDate = addDays(today, -(daysSinceMonday + normalizedOffset * 7));
    const endDate = addDays(startDate, 6);

    return {
      endDate,
      granularity: "day",
      label: formatDateRangeLabel(startDate, endDate, locale),
      offset: normalizedOffset,
      range,
      startDate,
    };
  }

  if (range === "15D") {
    const { day } = getDateParts(today);
    const currentHalf = day <= 15 ? 0 : 1;
    const targetQuincenaIndex =
      (year * 12 + (month - 1)) * 2 + currentHalf - normalizedOffset;
    const targetTotalMonths = Math.floor(targetQuincenaIndex / 2);
    const targetHalf = ((targetQuincenaIndex % 2) + 2) % 2;
    const targetYear = Math.floor(targetTotalMonths / 12);
    const targetMonthIndex = ((targetTotalMonths % 12) + 12) % 12;
    const startDate = dateStringFromParts(
      targetYear,
      targetMonthIndex,
      targetHalf === 0 ? 1 : 16
    );
    const endDate =
      targetHalf === 0
        ? dateStringFromParts(targetYear, targetMonthIndex, 15)
        : dateStringFromParts(targetYear, targetMonthIndex + 1, 0);

    return {
      endDate,
      granularity: "day",
      label: formatQuincenaDateRange(startDate, endDate, locale, { includeYear: true }),
      offset: normalizedOffset,
      range,
      startDate,
    };
  }

  if (range === "1M") {
    const startDate = dateStringFromParts(year, month - 1 - normalizedOffset, 1);

    return {
      endDate: endOfMonth(startDate),
      granularity: "day",
      label: formatPlainDate(startDate, "MMMM yyyy", locale),
      offset: normalizedOffset,
      range,
      startDate,
    };
  }

  if (range === "6M") {
    const currentSemesterStartMonth = month <= 6 ? 1 : 7;
    const startDate = dateStringFromParts(
      year,
      currentSemesterStartMonth - 1 - normalizedOffset * 6,
      1
    );
    const endDate = addDays(addMonthsToStart(startDate, 6), -1);

    return {
      endDate,
      granularity: "month",
      label: formatDateRangeLabel(startDate, endDate, locale),
      offset: normalizedOffset,
      range,
      startDate,
    };
  }

  const targetYear = year - normalizedOffset;
  const startDate = dateStringFromParts(targetYear, 0, 1);
  const endDate = dateStringFromParts(targetYear, 12, 0);

  return {
    endDate,
    granularity: "month",
    label: String(targetYear),
    offset: normalizedOffset,
    range,
    startDate,
  };
}

function getMonthBucketKey(dateString: string): string {
  return dateString.slice(0, 7);
}

function getBucketLabels(window: CorteHistoryWindow, key: string, locale: Locale) {
  if (window.granularity === "month") {
    const dateString = `${key}-01`;

    return {
      label: formatPlainDate(dateString, "MMM", locale),
      tooltipLabel: formatPlainDate(dateString, "MMMM yyyy", locale),
    };
  }

  return {
    label:
      window.range === "1S"
        ? formatPlainDate(key, "EEE d", locale)
        : formatPlainDate(key, "d", locale),
    tooltipLabel: formatPlainDate(key, "d MMM yyyy", locale),
  };
}

function getWindowBucketKeys(window: CorteHistoryWindow): string[] {
  if (window.granularity === "month") {
    const keys: string[] = [];
    let cursor = window.startDate;

    while (cursor <= window.endDate) {
      keys.push(getMonthBucketKey(cursor));
      cursor = addMonthsToStart(cursor, 1);
    }

    return keys;
  }

  const keys: string[] = [];
  let cursor = window.startDate;

  while (cursor <= window.endDate) {
    keys.push(cursor);
    cursor = addDays(cursor, 1);
  }

  return keys;
}

export function buildCorteHistoryData(
  window: CorteHistoryWindow,
  rows: CorteHistoryBucketRow[],
  locale: Locale = defaultLocale
): CorteHistoryData {
  // Both database queries return daily rows. Resolve overlap at that level before
  // rolling data into month buckets so one live date does not hide a whole month
  // of historical records.
  const rowByDay = new Map<string, Required<CorteHistoryBucketRow>>();

  for (const row of rows) {
    const source = row.source ?? "live";
    const current = rowByDay.get(row.bucket);

    if (!current || source === "live") {
      rowByDay.set(row.bucket, { ...row, source });
    }
  }

  const rowsByBucket = new Map<string, Required<CorteHistoryBucketRow>[]>();

  for (const row of rowByDay.values()) {
    const key =
      window.granularity === "month" ? getMonthBucketKey(row.bucket) : row.bucket;
    const bucketRows = rowsByBucket.get(key) ?? [];
    bucketRows.push(row);
    rowsByBucket.set(key, bucketRows);
  }

  const buckets = getWindowBucketKeys(window).map((key) => {
    const bucketRows = rowsByBucket.get(key) ?? [];
    const labels = getBucketLabels(window, key, locale);
    const knownRevenueRows = bucketRows.filter((row) => row.revenue !== null);

    return {
      closedSessions: bucketRows.reduce(
        (total, row) => total + (row.source === "live" ? row.closedSessions : 0),
        0
      ),
      hasData: knownRevenueRows.length > 0,
      key,
      label: labels.label,
      revenue:
        knownRevenueRows.length > 0
          ? knownRevenueRows.reduce((total, row) => total + (row.revenue ?? 0), 0)
          : 0,
      tooltipLabel: labels.tooltipLabel,
    };
  });

  return {
    ...window,
    buckets,
    closedSessionsCount: buckets.reduce(
      (total, bucket) => total + bucket.closedSessions,
      0
    ),
    hasData: buckets.some((bucket) => bucket.hasData),
    totalRevenue: buckets.reduce((total, bucket) => total + bucket.revenue, 0),
  };
}

/** The sales card's month projection, tagged with the month it projects. */
export interface CorteHistoryMonthProjection {
  /** `YYYY-MM` of the store's current month. */
  monthKey: string;
  /** "Proyección del mes"; `null` when the sales card hides it. */
  revenue: number | null;
}

export interface CorteHistoryProjection {
  bucketIndex: number;
  closedRevenue: number;
  projectedRevenue: number;
}

/**
 * Where the current month's projection goes in a history window, or `null`
 * when it should not be drawn: day views, past windows, a window without the
 * current month, no projection, or a projection that adds nothing above the
 * closed revenue.
 */
export function getCorteHistoryProjection(
  data: Pick<CorteHistoryData, "buckets" | "granularity" | "offset">,
  projection: CorteHistoryMonthProjection | null | undefined
): CorteHistoryProjection | null {
  if (
    !projection ||
    projection.revenue === null ||
    !Number.isFinite(projection.revenue) ||
    data.granularity !== "month" ||
    data.offset !== 0
  ) {
    return null;
  }

  const bucketIndex = data.buckets.findIndex(
    (bucket) => bucket.key === projection.monthKey
  );
  const bucket = data.buckets[bucketIndex];

  if (!bucket || projection.revenue <= bucket.revenue) {
    return null;
  }

  return {
    bucketIndex,
    closedRevenue: bucket.revenue,
    projectedRevenue: projection.revenue,
  };
}
