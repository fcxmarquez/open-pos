import type { CorteHistoryBucket, CorteHistoryProjection } from "@/lib/corte-history";

export interface HistoryChartPoint extends CorteHistoryBucket {
  /** True for the in-progress month that carries the projection. */
  isProjected: boolean;
  /** Bar view: dotted outline stacked on the closed bar, up to the projection. */
  projectionGap: number | null;
  /** Line view: solid line of closed revenue; it ends before the projected month. */
  lineRevenue: number | null;
  /** Line view: dotted segment from the previous month to the projection. */
  lineProjection: number | null;
  /** Line view: dot for the projected month's closed revenue. */
  lineClosed: number | null;
}

export function buildHistoryChartData(
  buckets: CorteHistoryBucket[],
  projection: CorteHistoryProjection | null
): HistoryChartPoint[] {
  return buckets.map((bucket, index) => {
    if (!projection) {
      return {
        ...bucket,
        isProjected: false,
        lineClosed: null,
        lineProjection: null,
        lineRevenue: bucket.revenue,
        projectionGap: null,
      };
    }

    const isProjected = index === projection.bucketIndex;
    const isPreviousMonth = index === projection.bucketIndex - 1;

    return {
      ...bucket,
      isProjected,
      lineClosed: isProjected ? bucket.revenue : null,
      lineProjection: isProjected
        ? projection.projectedRevenue
        : isPreviousMonth
          ? bucket.revenue
          : null,
      // Months after the current one have not happened yet.
      lineRevenue: index < projection.bucketIndex ? bucket.revenue : null,
      projectionGap: isProjected ? projection.projectedRevenue - bucket.revenue : null,
    };
  });
}
