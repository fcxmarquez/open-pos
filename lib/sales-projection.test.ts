import { describe, expect, test } from "bun:test";
import {
  addDaysToDateString,
  type DailyRevenueRow,
  getRecentDailyPace,
  getRecentPaceWindow,
  PROJECTION_BLEND_WEIGHT_DAYS,
  projectPeriodRevenue,
  RECENT_PACE_WINDOW_DAYS,
  summarizeFinishedDays,
} from "@/lib/sales-projection";

function dailyRows(
  startDate: string,
  days: number,
  revenue: number | null
): DailyRevenueRow[] {
  return Array.from({ length: days }, (_, index) => ({
    date: addDaysToDateString(startDate, index),
    revenue,
  }));
}

describe("adding days to a date string", () => {
  test("crosses month and year boundaries", () => {
    expect(addDaysToDateString("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDaysToDateString("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDaysToDateString("2024-03-01", -1)).toBe("2024-02-29");
  });
});

describe("getRecentPaceWindow", () => {
  test("covers the 28 finished days before today", () => {
    expect(getRecentPaceWindow("2026-12-01")).toEqual({
      endDate: "2026-11-30",
      startDate: "2026-11-03",
    });
    expect(RECENT_PACE_WINDOW_DAYS).toBe(28);
  });
});

describe("getRecentDailyPace", () => {
  const today = "2026-12-01";
  const { startDate } = getRecentPaceWindow(today);

  test("averages 28 finished days of live sales", () => {
    expect(
      getRecentDailyPace({
        historicalRows: [],
        historyStartDate: "2025-01-01",
        liveRows: dailyRows(startDate, 28, 800),
        today,
      })
    ).toBe(800);
  });

  test("includes days from the previous month when the window crosses into it", () => {
    const pace = getRecentDailyPace({
      historicalRows: [],
      historyStartDate: "2025-01-01",
      liveRows: [
        { date: "2026-11-10", revenue: 1400 },
        { date: "2026-12-02", revenue: 1400 },
      ],
      today: "2026-12-03",
    });

    // Window Nov 5 – Dec 2: 28 days, $2,800 in total.
    expect(pace).toBe(100);
  });

  test("counts days without sales as $0", () => {
    expect(
      getRecentDailyPace({
        historicalRows: [],
        historyStartDate: "2025-01-01",
        liveRows: dailyRows(startDate, 14, 1600),
        today,
      })
    ).toBe(800);
  });

  test("fills days without live data from history, and live data wins on overlap", () => {
    const pace = getRecentDailyPace({
      historicalRows: [
        ...dailyRows(startDate, 28, 500),
        { date: "2026-11-30", revenue: 9999 },
      ],
      historyStartDate: "2024-01-01",
      liveRows: dailyRows("2026-11-17", 14, 1100),
      today,
    });

    expect(pace).toBe(800);
  });

  test("leaves historical days with an unknown amount out of the sum and the day count", () => {
    const pace = getRecentDailyPace({
      historicalRows: [
        ...dailyRows(startDate, 14, 800),
        ...dailyRows("2026-11-17", 14, null),
      ],
      historyStartDate: "2024-01-01",
      liveRows: [],
      today,
    });

    expect(pace).toBe(800);
  });

  test("uses only the days that exist when history is shorter than 28 days", () => {
    const pace = getRecentDailyPace({
      historicalRows: [],
      historyStartDate: "2026-11-21",
      liveRows: [
        { date: "2026-11-21", revenue: 1000 },
        { date: "2026-11-22", revenue: 600 },
      ],
      today,
    });

    // Nov 21–30: 10 days, 8 of them without sales.
    expect(pace).toBe(160);
  });

  test("returns null with no history before today", () => {
    expect(
      getRecentDailyPace({
        historicalRows: [],
        historyStartDate: null,
        liveRows: [],
        today,
      })
    ).toBeNull();
    expect(
      getRecentDailyPace({
        historicalRows: [],
        historyStartDate: today,
        liveRows: [],
        today,
      })
    ).toBeNull();
  });

  test("returns null when every day in the window has an unknown amount", () => {
    expect(
      getRecentDailyPace({
        historicalRows: dailyRows(startDate, 28, null),
        historyStartDate: "2024-01-01",
        liveRows: [],
        today,
      })
    ).toBeNull();
  });
});

describe("summarizeFinishedDays", () => {
  test("sums the period's finished days from live and imported rows, live first", () => {
    expect(
      summarizeFinishedDays({
        historicalRows: [
          ...dailyRows("2026-12-01", 7, 800),
          { date: "2026-12-05", revenue: 1 },
        ],
        historyStartDate: "2024-01-01",
        liveRows: [{ date: "2026-12-05", revenue: 1200 }],
        startDate: "2026-12-01",
        today: "2026-12-10",
      })
    ).toEqual({
      // Dec 1–7 imported (Dec 5 live instead), Dec 8–9 without sales.
      knownDays: 9,
      knownRevenue: 6 * 800 + 1200,
      unknownDays: 0,
    });
  });

  test("counts blank imported rows as unknown days", () => {
    expect(
      summarizeFinishedDays({
        historicalRows: [
          ...dailyRows("2026-12-01", 3, 800),
          ...dailyRows("2026-12-04", 2, null),
        ],
        historyStartDate: "2024-01-01",
        liveRows: [],
        startDate: "2026-12-01",
        today: "2026-12-06",
      })
    ).toEqual({ knownDays: 3, knownRevenue: 2400, unknownDays: 2 });
  });

  test("leaves out today and the days before the store's first day of data", () => {
    const history = {
      historicalRows: [],
      liveRows: dailyRows("2026-11-10", 11, 500),
      startDate: "2026-11-01",
      today: "2026-11-20",
    };

    expect(summarizeFinishedDays({ ...history, historyStartDate: "2026-11-10" })).toEqual(
      {
        knownDays: 10,
        knownRevenue: 5000,
        unknownDays: 0,
      }
    );
    expect(summarizeFinishedDays({ ...history, historyStartDate: null })).toEqual({
      knownDays: 0,
      knownRevenue: 0,
      unknownDays: 0,
    });
    expect(
      summarizeFinishedDays({
        ...history,
        historyStartDate: "2024-01-01",
        startDate: "2026-11-20",
      })
    ).toEqual({ knownDays: 0, knownRevenue: 0, unknownDays: 0 });
  });
});

describe("projectPeriodRevenue", () => {
  const recentPace = 800;

  test("on day 1 of a 30-day month, uses the recent pace for every other day", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: recentPace,
        daysAfterToday: 29,
        finishedPeriodDays: 0,
        finishedPeriodRevenue: 0,
        unknownFinishedDays: 0,
        todayRevenue: 150,
      })
    ).toBe(24000);
  });

  test("on day 16 of a 30-day month, the quincena uses the recent pace", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: recentPace,
        daysAfterToday: 14,
        finishedPeriodDays: 0,
        finishedPeriodRevenue: 0,
        unknownFinishedDays: 0,
        todayRevenue: 0,
      })
    ).toBe(12000);
  });

  test("counts today's sales in full once they exceed the rate", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: recentPace,
        daysAfterToday: 29,
        finishedPeriodDays: 0,
        finishedPeriodRevenue: 0,
        unknownFinishedDays: 0,
        todayRevenue: 2000,
      })
    ).toBe(2000 + recentPace * 29);
  });

  test("a single large sale on day 1 grows the projection by at most its amount", () => {
    const input = {
      baselineDailyRate: recentPace,
      daysAfterToday: 29,
      finishedPeriodDays: 0,
      finishedPeriodRevenue: 0,
      unknownFinishedDays: 0,
    };
    const before = projectPeriodRevenue({ ...input, todayRevenue: 0 }) ?? 0;
    const after = projectPeriodRevenue({ ...input, todayRevenue: 2000 }) ?? 0;

    expect(after - before).toBeGreaterThan(0);
    expect(after - before).toBeLessThanOrEqual(2000);
  });

  test("never drops as sales are added during the day", () => {
    for (const finishedPeriodDays of [0, 5, 14, 29]) {
      let previous = -1;

      for (let todayRevenue = 0; todayRevenue <= 3000; todayRevenue += 50) {
        const projection =
          projectPeriodRevenue({
            baselineDailyRate: recentPace,
            daysAfterToday: 29 - finishedPeriodDays,
            finishedPeriodDays,
            finishedPeriodRevenue: finishedPeriodDays * 900,
            unknownFinishedDays: 0,
            todayRevenue,
          }) ?? 0;

        expect(projection).toBeGreaterThanOrEqual(previous);
        previous = projection;
      }
    }
  });

  test("on the last day, ends at finished sales plus today's sales or the rate", () => {
    const input = {
      baselineDailyRate: recentPace,
      daysAfterToday: 0,
      finishedPeriodDays: 29,
      finishedPeriodRevenue: 23000,
      unknownFinishedDays: 0,
    };
    const blendedRate = (23000 + 7 * recentPace) / (29 + 7);

    expect(projectPeriodRevenue({ ...input, todayRevenue: 900 })).toBe(23900);
    expect(projectPeriodRevenue({ ...input, todayRevenue: 100 })).toBeCloseTo(
      23000 + blendedRate,
      6
    );
  });

  test("after 7 finished days, the period's own pace and the recent pace weigh the same", () => {
    expect(PROJECTION_BLEND_WEIGHT_DAYS).toBe(7);

    const projection = projectPeriodRevenue({
      baselineDailyRate: 600,
      daysAfterToday: 0,
      finishedPeriodDays: 7,
      finishedPeriodRevenue: 7000,
      unknownFinishedDays: 0,
      todayRevenue: 0,
    });

    // Own pace 1000/day, recent pace 600/day → blended rate 800/day.
    expect(projection).toBe(7000 + 800);
  });

  test("keeps a steady store on its real total from mid-period", () => {
    // Day 10 at 10 a.m. with $800/day: the old formula showed $21,750.
    expect(
      projectPeriodRevenue({
        baselineDailyRate: recentPace,
        daysAfterToday: 20,
        finishedPeriodDays: 9,
        finishedPeriodRevenue: 7200,
        unknownFinishedDays: 0,
        todayRevenue: 50,
      })
    ).toBe(24000);
  });

  test("estimates finished days with an unknown amount at the rate", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: recentPace,
        daysAfterToday: 10,
        finishedPeriodDays: 5,
        finishedPeriodRevenue: 4000,
        todayRevenue: 0,
        unknownFinishedDays: 2,
      })
    ).toBe(4000 + 800 + 800 * (10 + 2));
  });

  test("uses the period's own pace when there is no history", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: null,
        daysAfterToday: 10,
        finishedPeriodDays: 5,
        finishedPeriodRevenue: 5000,
        unknownFinishedDays: 0,
        todayRevenue: 200,
      })
    ).toBe(5000 + 1000 + 1000 * 10);
  });

  test("returns null with neither history nor finished days", () => {
    expect(
      projectPeriodRevenue({
        baselineDailyRate: null,
        daysAfterToday: 29,
        finishedPeriodDays: 0,
        finishedPeriodRevenue: 0,
        unknownFinishedDays: 0,
        todayRevenue: 300,
      })
    ).toBeNull();
  });
});
