import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { addDaysToDateString } from "@/lib/sales-projection";
import * as realUtils from "@/lib/utils";
import enMessages from "@/messages/en.json";
import esMessages from "@/messages/es.json";

const ISOLATED_TEST_ENV = "ADMIN_DASHBOARD_QUERY_ISOLATED_TEST";

function getMessage(
  messages: Record<string, unknown>,
  key: string,
  params?: Record<string, string | number>
): string {
  const value = key
    .split(".")
    .reduce<unknown>(
      (current, segment) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[segment]
          : undefined,
      messages
    );

  if (typeof value !== "string") {
    return key;
  }

  return Object.entries(params ?? {}).reduce(
    (result, [paramKey, paramValue]) =>
      result.replaceAll(`{${paramKey}}`, String(paramValue)),
    value
  );
}

interface MockPeriodTotals {
  monthRevenue: string | null;
  quincenaRevenue: string | null;
}

/** One live row per day, `days` days from `startDate`. */
function liveRowsFrom(startDate: string, days: number, revenue: string) {
  return Array.from({ length: days }, (_, index) => ({
    liveDate: addDaysToDateString(startDate, index),
    liveRevenue: revenue,
  }));
}

/** One live row per finished day of the 28-day window before `today`. */
function recentLiveRows(today: string, revenue: string) {
  return liveRowsFrom(addDaysToDateString(today, -28), 28, revenue);
}

function registerAdminDashboardTests() {
  let mockToday = "2026-11-20";
  let mockLocale: "es" | "en" = "es";
  let mockTodaySales: { createdAt: Date; id: string; total: string }[] = [];
  let mockPeriodTotals: MockPeriodTotals;
  let mockFinishedLiveRows: { liveDate: string; liveRevenue: string }[] = [];
  let mockFinishedHistoricalRows: {
    historicalAmount: string | null;
    historicalDate: string;
  }[] = [];
  let mockHistoryStartDate: string | null = "2025-01-01";

  const capturedPeriodQueries: { selection: Record<string, unknown>; condition: SQL }[] =
    [];
  const capturedFinishedDaysConditions: SQL[] = [];

  const selectMock = mock((selection: Record<string, unknown>) => {
    let queryCondition: SQL | null = null;
    const isPeriodQuery = "quincenaRevenue" in selection;
    const isFinishedDaysQuery =
      "liveRevenue" in selection || "historicalAmount" in selection;

    const builder = {
      from(_table: unknown) {
        return builder;
      },
      groupBy(_expression: unknown) {
        return builder;
      },
      innerJoin(_table: unknown, _on: unknown) {
        return builder;
      },
      leftJoin(_table: unknown, _on: unknown) {
        return builder;
      },
      limit(_count: number) {
        return builder;
      },
      orderBy(_expression: unknown) {
        return builder;
      },
      where(condition: SQL) {
        queryCondition = condition;
        if (isPeriodQuery) {
          capturedPeriodQueries.push({ selection, condition });
        }
        if (isFinishedDaysQuery) {
          capturedFinishedDaysConditions.push(condition);
        }
        return builder;
      },
      then<TResult1 = unknown[], TResult2 = never>(
        onFulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
        onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        let rows: unknown[] = [];

        if (isPeriodQuery) {
          rows = [mockPeriodTotals];
        } else if ("liveRevenue" in selection) {
          rows = mockFinishedLiveRows;
        } else if ("historicalAmount" in selection) {
          rows = mockFinishedHistoricalRows;
        } else if ("historyStartDate" in selection) {
          rows = [{ historyStartDate: mockHistoryStartDate }];
        } else if ("revenue" in selection) {
          rows = [{ revenue: "1000.00" }];
        } else if ("createdAt" in selection && "total" in selection) {
          rows = mockTodaySales;
        } else if (queryCondition) {
          rows = [];
        }

        return Promise.resolve(rows).then(onFulfilled, onRejected);
      },
    };

    return builder;
  });

  mock.module("@/db", () => ({
    db: { select: selectMock },
  }));

  mock.module("@/lib/server/queries/sessions", () => ({
    getOpenSession: async () => null,
  }));

  mock.module("next-intl/server", () => ({
    getLocale: async () => mockLocale,
    getTranslations:
      async () => (key: string, params?: Record<string, string | number>) =>
        getMessage(mockLocale === "en" ? enMessages : esMessages, key, params),
  }));

  mock.module("@/lib/utils", () => ({
    ...realUtils,
    getTodayDateString: () => mockToday,
  }));

  async function runQuery() {
    const { getAdminDashboardData } = await import("./admin-dashboard");
    return getAdminDashboardData();
  }

  function setToday(today: string, todayRevenue: string | null) {
    mockToday = today;
    mockTodaySales = todayRevenue
      ? [{ createdAt: new Date(`${today}T16:00:00Z`), id: "sale-1", total: todayRevenue }]
      : [];
    mockFinishedLiveRows = recentLiveRows(today, "800.00");
  }

  describe("getAdminDashboardData quincena metrics", () => {
    beforeEach(() => {
      capturedPeriodQueries.length = 0;
      capturedFinishedDaysConditions.length = 0;
      selectMock.mockClear();
      mockLocale = "es";
      setToday("2026-11-20", "300.00");
      mockFinishedHistoricalRows = [];
      mockHistoryStartDate = "2025-01-01";
      // Live sales: $800 on each of the 28 finished days, $300 so far today.
      mockPeriodTotals = {
        monthRevenue: "15500.00",
        quincenaRevenue: "3500.00",
      };
    });

    test("scopes second quincena on day 20 of a 30-day month to days 16–20", async () => {
      const data = await runQuery();

      expect(capturedPeriodQueries).toHaveLength(1);
      const dialect = new PgDialect();
      const whereSql = dialect.sqlToQuery(capturedPeriodQueries[0].condition);
      const filterSql = dialect.sqlToQuery(
        capturedPeriodQueries[0].selection.quincenaRevenue as SQL
      );

      expect(whereSql.params).toContain("2026-11-01");
      expect(whereSql.params).toContain("2026-11-20");
      expect(filterSql.sql).toContain("FILTER (WHERE");
      expect(filterSql.params).toContain("2026-11-16");

      expect(data.monthDaysElapsed).toBe(20);
      expect(data.monthDaysTotal).toBe(30);
      expect(data.revenueMonthToDate).toBe(15500);
      // $15,200 finished + $800 for today + 10 days × $800.
      expect(data.revenueMonthProjected).toBe(24000);

      expect(data.quincenaDaysElapsed).toBe(5);
      expect(data.quincenaDaysTotal).toBe(15);
      expect(data.revenueQuincenaToDate).toBe(3500);
      // $3,200 finished + $800 for today + 10 days × $800.
      expect(data.revenueQuincenaProjected).toBe(12000);
      expect(data.quincenaPeriodLabel).toBe("2ª quincena · 16–30 nov");
    });

    test("scopes first quincena on day 7 to days 1–7 with 15 total days", async () => {
      setToday("2026-11-07", "300.00");
      mockPeriodTotals = {
        monthRevenue: "5100.00",
        quincenaRevenue: "5100.00",
      };

      const data = await runQuery();
      const dialect = new PgDialect();
      const filterSql = dialect.sqlToQuery(
        capturedPeriodQueries[0].selection.quincenaRevenue as SQL
      );

      expect(filterSql.params).toContain("2026-11-01");
      expect(data.quincenaDaysElapsed).toBe(7);
      expect(data.quincenaDaysTotal).toBe(15);
      expect(data.revenueQuincenaToDate).toBe(5100);
      expect(data.revenueQuincenaProjected).toBe(12000);
      expect(data.revenueMonthProjected).toBe(24000);
      expect(data.quincenaPeriodLabel).toBe("1ª quincena · 1–15 nov");
    });

    test("projects day 1 of a month from the 28 finished days before it", async () => {
      setToday("2026-12-01", "150.00");
      mockPeriodTotals = {
        monthRevenue: "150.00",
        quincenaRevenue: "150.00",
      };

      const data = await runQuery();
      const dialect = new PgDialect();

      expect(capturedFinishedDaysConditions).toHaveLength(2);
      for (const condition of capturedFinishedDaysConditions) {
        expect(dialect.sqlToQuery(condition).params).toEqual([
          "2026-11-03",
          "2026-11-30",
        ]);
      }

      expect(data.revenueMonthToDate).toBe(150);
      // $800 for today + 30 days × $800, not $150 × 31.
      expect(data.revenueMonthProjected).toBe(24800);
      // $800 for today + 14 days × $800.
      expect(data.revenueQuincenaProjected).toBe(12000);
    });

    test("fills the recent pace from imported days and skips blank imported rows", async () => {
      setToday("2026-12-01", null);
      mockFinishedLiveRows = recentLiveRows("2026-12-01", "1000.00").slice(14);
      mockFinishedHistoricalRows = [
        ...recentLiveRows("2026-12-01", "400.00").slice(0, 7),
        ...recentLiveRows("2026-12-01", "").slice(7, 14),
      ].map((row) => ({
        historicalAmount: row.liveRevenue === "" ? null : row.liveRevenue,
        historicalDate: row.liveDate,
      }));
      mockPeriodTotals = {
        monthRevenue: null,
        quincenaRevenue: null,
      };

      const data = await runQuery();

      // (14 × $1,000 + 7 × $400) ÷ 21 known days = $800 per day.
      expect(data.revenueMonthProjected).toBe(24800);
      expect(data.revenueQuincenaProjected).toBe(12000);
    });

    test("counts imported days inside the current period in both paces", async () => {
      setToday("2026-12-08", null);
      mockFinishedLiveRows = [];
      // Nov 10 – Dec 7 imported at $800/day, no live sales yet this month.
      mockFinishedHistoricalRows = recentLiveRows("2026-12-08", "800.00").map((row) => ({
        historicalAmount: row.liveRevenue,
        historicalDate: row.liveDate,
      }));
      mockPeriodTotals = { monthRevenue: null, quincenaRevenue: null };

      const data = await runQuery();

      // $5,600 imported for Dec 1–7 + $800 for today + 23 days × $800.
      expect(data.revenueMonthProjected).toBe(24800);
      // $5,600 imported for Dec 1–7 + $800 for today + 7 days × $800.
      expect(data.revenueQuincenaProjected).toBe(12000);
      // "Acumulado" stays live-only.
      expect(data.revenueMonthToDate).toBe(0);
    });

    test("reads finished days from the month start when it is older than 28 days", async () => {
      setToday("2026-12-31", null);
      mockFinishedLiveRows = liveRowsFrom("2026-12-01", 30, "800.00");
      mockPeriodTotals = { monthRevenue: "24000.00", quincenaRevenue: "12000.00" };

      const data = await runQuery();
      const dialect = new PgDialect();

      expect(capturedFinishedDaysConditions).toHaveLength(2);
      for (const condition of capturedFinishedDaysConditions) {
        expect(dialect.sqlToQuery(condition).params).toEqual([
          "2026-12-01",
          "2026-12-30",
        ]);
      }

      // Dec 1–30 at $800 + $800 for today.
      expect(data.revenueMonthProjected).toBe(24800);
      // Dec 16–30 at $800 + $800 for today.
      expect(data.revenueQuincenaProjected).toBe(12800);
    });

    test("handles empty quincena sales gracefully with $0 totals and English labels", async () => {
      mockLocale = "en";
      setToday("2026-02-16", null);
      mockPeriodTotals = {
        monthRevenue: "8000.00",
        quincenaRevenue: null,
      };

      const data = await runQuery();

      expect(data.quincenaDaysElapsed).toBe(1);
      expect(data.quincenaDaysTotal).toBe(13);
      expect(data.revenueQuincenaToDate).toBe(0);
      // $800 for today + 12 days × $800.
      expect(data.revenueQuincenaProjected).toBe(10400);
      expect(data.quincenaPeriodLabel).toBe("2nd half · 16–28 Feb");
    });

    test("returns no projection for a new store on its first day", async () => {
      setToday("2026-11-20", "300.00");
      mockFinishedLiveRows = [];
      mockHistoryStartDate = "2026-11-20";
      mockPeriodTotals = {
        monthRevenue: "300.00",
        quincenaRevenue: "300.00",
      };

      const data = await runQuery();

      expect(data.revenueMonthToDate).toBe(300);
      expect(data.revenueMonthProjected).toBeNull();
      expect(data.revenueQuincenaToDate).toBe(300);
      expect(data.revenueQuincenaProjected).toBeNull();
    });
  });
}

if (process.env[ISOLATED_TEST_ENV] === "1") {
  registerAdminDashboardTests();
} else {
  test("runs admin dashboard query tests in an isolated module registry", async () => {
    const child = Bun.spawn({
      cmd: [process.execPath, "test", "--isolate", import.meta.path],
      cwd: process.cwd(),
      env: { ...process.env, [ISOLATED_TEST_ENV]: "1" },
      stderr: "pipe",
      stdout: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    const output = `${stdout}\n${stderr}`;

    if (exitCode !== 0) {
      throw new Error(`Isolated admin dashboard query tests failed:\n${output}`);
    }

    expect(output).toMatch(/\b8 pass\b/);
  });
}
