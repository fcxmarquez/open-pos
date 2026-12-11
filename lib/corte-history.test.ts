import { describe, expect, test } from "bun:test";
import {
  buildCorteHistoryData,
  getCorteHistoryProjection,
  getCorteHistoryWindow,
  getVisibleCorteHistoryRanges,
  isCorteHistoryRange,
  isCorteHistoryView,
  normalizeCorteHistoryOffset,
  resolveCorteHistoryRange,
} from "./corte-history";

describe("corte history input guards", () => {
  test("accepts only configured ranges", () => {
    expect(isCorteHistoryRange("1S")).toBe(true);
    expect(isCorteHistoryRange("15D")).toBe(true);
    expect(isCorteHistoryRange("1M")).toBe(true);
    expect(isCorteHistoryRange("6M")).toBe(true);
    expect(isCorteHistoryRange("1A")).toBe(true);
    expect(isCorteHistoryRange("30D")).toBe(false);
    expect(isCorteHistoryRange(undefined)).toBe(false);
  });

  test("returns visible ranges based on whether quincena mode is active", () => {
    expect(getVisibleCorteHistoryRanges(false)).toEqual(["1S", "1M", "6M", "1A"]);
    expect(getVisibleCorteHistoryRanges(true)).toEqual(["1S", "15D", "1M", "6M", "1A"]);
  });

  test("falls back from 15D to 1M when quincena mode is not active", () => {
    expect(resolveCorteHistoryRange("15D", false)).toBe("1M");
    expect(resolveCorteHistoryRange("15D", true)).toBe("15D");
    expect(resolveCorteHistoryRange("1S", false)).toBe("1S");
    expect(resolveCorteHistoryRange("6M", false)).toBe("6M");
  });

  test("accepts only configured chart views", () => {
    expect(isCorteHistoryView("bar")).toBe(true);
    expect(isCorteHistoryView("line")).toBe(true);
    expect(isCorteHistoryView("pie")).toBe(false);
    expect(isCorteHistoryView(undefined)).toBe(false);
  });

  test("normalizes invalid offsets to the current period", () => {
    expect(normalizeCorteHistoryOffset(2)).toBe(2);
    expect(normalizeCorteHistoryOffset(0)).toBe(0);
    expect(normalizeCorteHistoryOffset(-1)).toBe(0);
    expect(normalizeCorteHistoryOffset(1.5)).toBe(0);
    expect(normalizeCorteHistoryOffset(Number.NaN)).toBe(0);
    expect(normalizeCorteHistoryOffset("1")).toBe(0);
  });
});

describe("getCorteHistoryWindow", () => {
  test("builds the current calendar week from Monday to Sunday", () => {
    expect(getCorteHistoryWindow("1S", 0, "2026-07-04")).toMatchObject({
      endDate: "2026-07-05",
      granularity: "day",
      offset: 0,
      range: "1S",
      startDate: "2026-06-29",
    });
  });

  test("moves weekly windows backward by exact calendar weeks", () => {
    expect(getCorteHistoryWindow("1S", 2, "2026-07-04")).toMatchObject({
      endDate: "2026-06-21",
      startDate: "2026-06-15",
    });
  });

  test("keeps Sunday in the same week and starts a new week on Monday", () => {
    expect(getCorteHistoryWindow("1S", 0, "2026-07-05")).toMatchObject({
      endDate: "2026-07-05",
      startDate: "2026-06-29",
    });

    expect(getCorteHistoryWindow("1S", 0, "2026-07-06")).toMatchObject({
      endDate: "2026-07-12",
      startDate: "2026-07-06",
    });
  });

  test("builds current and previous quincenas one half-month at a time", () => {
    expect(getCorteHistoryWindow("15D", 0, "2026-11-20", "es")).toEqual({
      endDate: "2026-11-30",
      granularity: "day",
      label: "16–30 nov 2026",
      offset: 0,
      range: "15D",
      startDate: "2026-11-16",
    });

    expect(getCorteHistoryWindow("15D", 1, "2026-11-20", "es")).toEqual({
      endDate: "2026-11-15",
      granularity: "day",
      label: "1–15 nov 2026",
      offset: 1,
      range: "15D",
      startDate: "2026-11-01",
    });

    expect(getCorteHistoryWindow("15D", 2, "2026-11-20", "es")).toEqual({
      endDate: "2026-10-31",
      granularity: "day",
      label: "16–31 oct 2026",
      offset: 2,
      range: "15D",
      startDate: "2026-10-16",
    });

    expect(getCorteHistoryWindow("15D", 0, "2026-11-20", "en")).toEqual({
      endDate: "2026-11-30",
      granularity: "day",
      label: "16–30 Nov 2026",
      offset: 0,
      range: "15D",
      startDate: "2026-11-16",
    });
  });

  test("handles quincena day 15/16 boundary, year boundary, and leap/non-leap February", () => {
    expect(getCorteHistoryWindow("15D", 0, "2026-11-15")).toMatchObject({
      endDate: "2026-11-15",
      startDate: "2026-11-01",
    });

    expect(getCorteHistoryWindow("15D", 0, "2026-11-16")).toMatchObject({
      endDate: "2026-11-30",
      startDate: "2026-11-16",
    });

    expect(getCorteHistoryWindow("15D", 1, "2026-01-07")).toMatchObject({
      endDate: "2025-12-31",
      label: "16–31 dic 2025",
      startDate: "2025-12-16",
    });

    expect(getCorteHistoryWindow("15D", 1, "2026-03-05")).toMatchObject({
      endDate: "2026-02-28",
      label: "16–28 feb 2026",
      startDate: "2026-02-16",
    });

    expect(getCorteHistoryWindow("15D", 1, "2024-03-01")).toMatchObject({
      endDate: "2024-02-29",
      label: "16–29 feb 2024",
      startDate: "2024-02-16",
    });
  });

  test("builds current and previous calendar months", () => {
    expect(getCorteHistoryWindow("1M", 0, "2026-07-04")).toMatchObject({
      endDate: "2026-07-31",
      granularity: "day",
      startDate: "2026-07-01",
    });

    expect(getCorteHistoryWindow("1M", 1, "2026-07-04")).toMatchObject({
      endDate: "2026-06-30",
      startDate: "2026-06-01",
    });
  });

  test("handles previous-year months and leap February", () => {
    expect(getCorteHistoryWindow("1M", 1, "2026-01-04")).toMatchObject({
      endDate: "2025-12-31",
      startDate: "2025-12-01",
    });

    expect(getCorteHistoryWindow("1M", 0, "2024-02-15")).toMatchObject({
      endDate: "2024-02-29",
      startDate: "2024-02-01",
    });
  });

  test("builds current and previous calendar semesters", () => {
    expect(getCorteHistoryWindow("6M", 0, "2026-07-04")).toMatchObject({
      endDate: "2026-12-31",
      granularity: "month",
      startDate: "2026-07-01",
    });

    expect(getCorteHistoryWindow("6M", 1, "2026-07-04")).toMatchObject({
      endDate: "2026-06-30",
      startDate: "2026-01-01",
    });
  });

  test("handles first-semester navigation across the year boundary", () => {
    expect(getCorteHistoryWindow("6M", 0, "2026-01-04")).toMatchObject({
      endDate: "2026-06-30",
      startDate: "2026-01-01",
    });

    expect(getCorteHistoryWindow("6M", 1, "2026-01-04")).toMatchObject({
      endDate: "2025-12-31",
      startDate: "2025-07-01",
    });
  });

  test("builds current and previous calendar years", () => {
    expect(getCorteHistoryWindow("1A", 0, "2026-07-04")).toMatchObject({
      endDate: "2026-12-31",
      granularity: "month",
      label: "2026",
      startDate: "2026-01-01",
    });

    expect(getCorteHistoryWindow("1A", 1, "2026-07-04")).toMatchObject({
      endDate: "2025-12-31",
      label: "2025",
      startDate: "2025-01-01",
    });
  });
});

describe("buildCorteHistoryData", () => {
  test("builds daily buckets for 15D across 28-, 29-, 30-, and 31-day second quincenas", () => {
    const feb28 = buildCorteHistoryData(
      getCorteHistoryWindow("15D", 1, "2026-03-05"),
      []
    );
    const feb29 = buildCorteHistoryData(
      getCorteHistoryWindow("15D", 1, "2024-03-01"),
      []
    );
    const nov30 = buildCorteHistoryData(getCorteHistoryWindow("15D", 0, "2026-11-20"), [
      { bucket: "2026-11-16", closedSessions: 1, revenue: 500, source: "live" },
      { bucket: "2026-11-20", closedSessions: 2, revenue: 850.5, source: "live" },
    ]);
    const oct31 = buildCorteHistoryData(
      getCorteHistoryWindow("15D", 2, "2026-11-20"),
      []
    );

    expect(feb28.buckets).toHaveLength(13);
    expect(feb29.buckets).toHaveLength(14);
    expect(nov30.buckets).toHaveLength(15);
    expect(oct31.buckets).toHaveLength(16);

    expect(nov30.buckets[0]).toMatchObject({
      closedSessions: 1,
      hasData: true,
      key: "2026-11-16",
      label: "16",
      revenue: 500,
      tooltipLabel: "16 nov 2026",
    });
    expect(nov30.buckets[14]).toMatchObject({
      hasData: false,
      key: "2026-11-30",
      label: "30",
      revenue: 0,
    });
    expect(nov30.closedSessionsCount).toBe(3);
    expect(nov30.totalRevenue).toBe(1350.5);
  });
  test("keeps every day in a weekly period and fills missing days with zero revenue", () => {
    const window = getCorteHistoryWindow("1S", 0, "2026-07-04");
    const result = buildCorteHistoryData(window, [
      {
        bucket: "2026-06-30",
        closedSessions: 2,
        revenue: 150.5,
        source: "live",
      },
      { bucket: "2026-07-04", closedSessions: 1, revenue: 75, source: "live" },
    ]);

    expect(result.buckets).toHaveLength(7);
    expect(result.buckets.map((bucket) => bucket.key)).toEqual([
      "2026-06-29",
      "2026-06-30",
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
      "2026-07-05",
    ]);
    expect(result.buckets[0]).toMatchObject({ hasData: false, revenue: 0 });
    expect(result.buckets[1]).toMatchObject({
      closedSessions: 2,
      hasData: true,
      revenue: 150.5,
    });
    expect(result.closedSessionsCount).toBe(3);
    expect(result.hasData).toBe(true);
    expect(result.totalRevenue).toBe(225.5);
  });

  test("returns a zero-filled empty period with display labels", () => {
    const weekly = buildCorteHistoryData(
      getCorteHistoryWindow("1S", 0, "2026-07-04"),
      []
    );
    const yearly = buildCorteHistoryData(
      getCorteHistoryWindow("1A", 0, "2026-07-04"),
      []
    );

    expect(weekly.closedSessionsCount).toBe(0);
    expect(weekly.hasData).toBe(false);
    expect(weekly.totalRevenue).toBe(0);
    expect(
      weekly.buckets.every((bucket) => !bucket.hasData && bucket.revenue === 0)
    ).toBe(true);
    expect(weekly.buckets[0]).toMatchObject({
      label: "lun 29",
      tooltipLabel: "29 jun 2026",
    });
    expect(yearly.buckets[0]).toMatchObject({
      label: "ene",
      tooltipLabel: "enero 2026",
    });
  });

  test("keeps every month in yearly periods", () => {
    const window = getCorteHistoryWindow("1A", 0, "2026-07-04");
    const result = buildCorteHistoryData(window, [
      { bucket: "2026-03-10", closedSessions: 1, revenue: 300, source: "live" },
      { bucket: "2026-06-15", closedSessions: 1, revenue: 686, source: "live" },
    ]);

    expect(result.buckets).toHaveLength(12);
    expect(result.buckets.map((bucket) => bucket.key)).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(result.buckets[2]).toMatchObject({
      hasData: true,
      revenue: 300,
    });
    expect(result.buckets[6]).toMatchObject({
      hasData: false,
      revenue: 0,
    });
    expect(result.totalRevenue).toBe(986);
  });

  test("shows known historical revenue through the original graph data shape", () => {
    const window = getCorteHistoryWindow("1S", 0, "2026-07-04");
    const result = buildCorteHistoryData(window, [
      {
        bucket: "2026-06-29",
        closedSessions: 0,
        revenue: 250,
        source: "historical",
      },
    ]);

    expect(result.buckets[0]).toEqual({
      closedSessions: 0,
      hasData: true,
      key: "2026-06-29",
      label: "lun 29",
      revenue: 250,
      tooltipLabel: "29 jun 2026",
    });
    expect(result.closedSessionsCount).toBe(0);
    expect(result.hasData).toBe(true);
    expect(result.totalRevenue).toBe(250);
    expect(Object.keys(result).sort()).toEqual(
      [
        "buckets",
        "closedSessionsCount",
        "endDate",
        "granularity",
        "hasData",
        "label",
        "offset",
        "range",
        "startDate",
        "totalRevenue",
      ].sort()
    );
    expect(
      result.buckets.every(
        (bucket) =>
          Object.keys(bucket).sort().join(",") ===
          ["closedSessions", "hasData", "key", "label", "revenue", "tooltipLabel"]
            .sort()
            .join(",")
      )
    ).toBe(true);
  });

  test("merges historical and live rows by day with live revenue winning overlaps", () => {
    const window = getCorteHistoryWindow("1S", 0, "2026-07-04");
    const result = buildCorteHistoryData(window, [
      {
        bucket: "2026-06-30",
        closedSessions: 0,
        revenue: 400,
        source: "historical",
      },
      {
        bucket: "2026-06-30",
        closedSessions: 2,
        revenue: 175,
        source: "live",
      },
    ]);

    expect(result.buckets[1]).toEqual({
      closedSessions: 2,
      hasData: true,
      key: "2026-06-30",
      label: "mar 30",
      revenue: 175,
      tooltipLabel: "30 jun 2026",
    });
    expect(result.closedSessionsCount).toBe(2);
    expect(result.totalRevenue).toBe(175);
  });

  test("ignores a null historical amount without fabricating revenue or UI metadata", () => {
    const window = getCorteHistoryWindow("1S", 0, "2026-07-04");
    const result = buildCorteHistoryData(window, [
      {
        bucket: "2026-07-01",
        closedSessions: 0,
        revenue: null,
        source: "historical",
      },
    ]);

    expect(result.buckets[2]).toEqual({
      closedSessions: 0,
      hasData: false,
      key: "2026-07-01",
      label: "mié 1",
      revenue: 0,
      tooltipLabel: "1 jul 2026",
    });
    expect(result.closedSessionsCount).toBe(0);
    expect(result.hasData).toBe(false);
    expect(result.totalRevenue).toBe(0);
  });
});

describe("getCorteHistoryProjection", () => {
  const TODAY = "2026-12-11";
  const semester = buildCorteHistoryData(getCorteHistoryWindow("6M", 0, TODAY), [
    { bucket: "2026-11-30", closedSessions: 1, revenue: 17000 },
    { bucket: "2026-12-10", closedSessions: 1, revenue: 7412.1 },
  ]);
  const monthProjection = { monthKey: "2026-12", revenue: 21350 };

  test("places the month projection on the current month bucket in 6M and 1A", () => {
    expect(getCorteHistoryProjection(semester, monthProjection)).toEqual({
      bucketIndex: 5,
      closedRevenue: 7412.1,
      projectedRevenue: 21350,
    });

    const year = buildCorteHistoryData(getCorteHistoryWindow("1A", 0, TODAY), []);
    expect(getCorteHistoryProjection(year, monthProjection)).toEqual({
      bucketIndex: 11,
      closedRevenue: 0,
      projectedRevenue: 21350,
    });
  });

  test("shows no projection for past windows", () => {
    const pastSemester = buildCorteHistoryData(getCorteHistoryWindow("6M", 1, TODAY), []);
    const pastYear = buildCorteHistoryData(getCorteHistoryWindow("1A", 1, TODAY), []);

    expect(getCorteHistoryProjection(pastSemester, monthProjection)).toBeNull();
    expect(getCorteHistoryProjection(pastYear, monthProjection)).toBeNull();
  });

  test("shows no projection for day views", () => {
    for (const range of ["1S", "15D", "1M"] as const) {
      const data = buildCorteHistoryData(getCorteHistoryWindow(range, 0, TODAY), []);
      expect(getCorteHistoryProjection(data, monthProjection)).toBeNull();
    }
  });

  test("shows no projection when the sales card has none", () => {
    expect(getCorteHistoryProjection(semester, null)).toBeNull();
    expect(
      getCorteHistoryProjection(semester, { monthKey: "2026-12", revenue: null })
    ).toBeNull();
  });

  test("shows no projection when it does not exceed the closed revenue", () => {
    expect(
      getCorteHistoryProjection(semester, { monthKey: "2026-12", revenue: 7412.1 })
    ).toBeNull();
    expect(
      getCorteHistoryProjection(semester, { monthKey: "2026-12", revenue: 5000 })
    ).toBeNull();
  });

  test("shows no projection when the window does not hold the projected month", () => {
    expect(
      getCorteHistoryProjection(semester, { monthKey: "2027-01", revenue: 21350 })
    ).toBeNull();
  });
});
