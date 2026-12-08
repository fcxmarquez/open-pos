import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { getAdminCorteHistoryData } from "@/app/actions/admin-corte-history";
import { type CorteHistoryRange, MONTH_CORTE_HISTORY_RANGES } from "@/lib/corte-history";
import type { Locale } from "@/lib/i18n/config";
import { adminCorteHistoryQueryKey } from "../query-keys";

export { adminCorteHistoryQueryKey } from "../query-keys";

export function adminCorteHistoryQueryOptions({
  locale,
  offset,
  range,
  live = true,
}: {
  locale: Locale;
  offset: number;
  range: CorteHistoryRange;
  /** Only the range on screen should poll; prefetch-only queries pass `false`. */
  live?: boolean;
}) {
  const isCurrentPeriod = live && (range === "1S" || range === "15D") && offset === 0;

  return queryOptions({
    queryKey: adminCorteHistoryQueryKey(locale, range, offset),
    queryFn: () => getAdminCorteHistoryData({ offset, range }),
    refetchInterval: isCurrentPeriod ? 60_000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: isCurrentPeriod ? 0 : 5 * 60_000,
  });
}

export function initialAdminCorteHistoryQueries(
  locale: Locale,
  ranges: readonly CorteHistoryRange[] = MONTH_CORTE_HISTORY_RANGES
) {
  return ranges.flatMap((range) =>
    [0, 1].map((offset) =>
      adminCorteHistoryQueryOptions({ live: false, locale, offset, range })
    )
  );
}
