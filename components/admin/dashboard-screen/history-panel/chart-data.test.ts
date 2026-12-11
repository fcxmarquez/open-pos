import { describe, expect, test } from "bun:test";
import type { CorteHistoryBucket } from "@/lib/corte-history";
import { buildHistoryChartData } from "./chart-data";

function bucket(key: string, revenue: number): CorteHistoryBucket {
  return {
    closedSessions: revenue > 0 ? 1 : 0,
    hasData: revenue > 0,
    key,
    label: key,
    revenue,
    tooltipLabel: key,
  };
}

const SEMESTER = [
  bucket("2026-07", 13000),
  bucket("2026-08", 22000),
  bucket("2026-09", 25000),
  bucket("2026-10", 27000),
  bucket("2026-11", 17000),
  bucket("2026-12", 7412.1),
];

describe("buildHistoryChartData", () => {
  test("keeps the solid line on every bucket when there is no projection", () => {
    const points = buildHistoryChartData(SEMESTER, null);

    expect(points.map((point) => point.lineRevenue)).toEqual(
      SEMESTER.map((entry) => entry.revenue)
    );
    expect(points.every((point) => !point.isProjected)).toBe(true);
    expect(points.every((point) => point.projectionGap === null)).toBe(true);
    expect(points.every((point) => point.lineProjection === null)).toBe(true);
    expect(points.every((point) => point.lineClosed === null)).toBe(true);
  });

  test("stacks the dotted gap on the current month and draws the dotted line from the previous month", () => {
    const points = buildHistoryChartData(SEMESTER, {
      bucketIndex: 5,
      closedRevenue: 7412.1,
      projectedRevenue: 21350,
    });

    expect(points.map((point) => point.isProjected)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(points[5].revenue).toBe(7412.1);
    expect(points[5].projectionGap).toBeCloseTo(13937.9, 2);
    expect(points.slice(0, 5).every((point) => point.projectionGap === null)).toBe(true);

    expect(points.map((point) => point.lineRevenue)).toEqual([
      13000,
      22000,
      25000,
      27000,
      17000,
      null,
    ]);
    expect(points.map((point) => point.lineProjection)).toEqual([
      null,
      null,
      null,
      null,
      17000,
      21350,
    ]);
    expect(points.map((point) => point.lineClosed)).toEqual([
      null,
      null,
      null,
      null,
      null,
      7412.1,
    ]);
  });

  test("ends the solid line before the current month when later months are still ahead", () => {
    const points = buildHistoryChartData(SEMESTER, {
      bucketIndex: 3,
      closedRevenue: 27000,
      projectedRevenue: 30000,
    });

    expect(points.map((point) => point.lineRevenue)).toEqual([
      13000,
      22000,
      25000,
      null,
      null,
      null,
    ]);
    expect(points.map((point) => point.lineProjection)).toEqual([
      null,
      null,
      25000,
      30000,
      null,
      null,
    ]);
  });

  test("shows only the projected point when the current month is the first bucket", () => {
    const points = buildHistoryChartData(SEMESTER, {
      bucketIndex: 0,
      closedRevenue: 13000,
      projectedRevenue: 20000,
    });

    expect(points[0].lineProjection).toBe(20000);
    expect(points[0].lineClosed).toBe(13000);
    expect(points.every((point) => point.lineRevenue === null)).toBe(true);
    expect(points.slice(1).every((point) => point.lineProjection === null)).toBe(true);
  });
});
