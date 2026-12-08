import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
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

function registerAdminDashboardTests() {
  let mockToday = "2026-11-20";
  let mockLocale: "es" | "en" = "es";
  let mockPeriodTotals: { monthRevenue: string | null; quincenaRevenue: string | null } =
    {
      monthRevenue: "15000.00",
      quincenaRevenue: "5000.00",
    };

  const capturedPeriodQueries: { selection: Record<string, unknown>; condition: SQL }[] =
    [];

  const selectMock = mock((selection: Record<string, unknown>) => {
    let queryCondition: SQL | null = null;
    const isPeriodQuery = "quincenaRevenue" in selection;

    const builder = {
      from(_table: unknown) {
        return builder;
      },
      innerJoin(_table: unknown, _on: unknown) {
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
        return builder;
      },
      then<TResult1 = unknown[], TResult2 = never>(
        onFulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
        onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        let rows: unknown[] = [];

        if (isPeriodQuery) {
          rows = [mockPeriodTotals];
        } else if ("revenue" in selection) {
          rows = [{ revenue: "1000.00" }];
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

  describe("getAdminDashboardData quincena metrics", () => {
    beforeEach(() => {
      capturedPeriodQueries.length = 0;
      selectMock.mockClear();
      mockLocale = "es";
      mockToday = "2026-11-20";
      mockPeriodTotals = { monthRevenue: "15000.00", quincenaRevenue: "5000.00" };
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
      expect(data.revenueMonthToDate).toBe(15000);
      expect(data.revenueMonthProjected).toBe(22500);

      expect(data.quincenaDaysElapsed).toBe(5);
      expect(data.quincenaDaysTotal).toBe(15);
      expect(data.revenueQuincenaToDate).toBe(5000);
      expect(data.revenueQuincenaProjected).toBe(15000);
      expect(data.quincenaPeriodLabel).toBe("2ª quincena · 16–30 nov");
    });

    test("scopes first quincena on day 7 to days 1–7 with 15 total days", async () => {
      mockToday = "2026-11-07";
      mockPeriodTotals = { monthRevenue: "3500.00", quincenaRevenue: "3500.00" };

      const data = await runQuery();
      const dialect = new PgDialect();
      const filterSql = dialect.sqlToQuery(
        capturedPeriodQueries[0].selection.quincenaRevenue as SQL
      );

      expect(filterSql.params).toContain("2026-11-01");
      expect(data.quincenaDaysElapsed).toBe(7);
      expect(data.quincenaDaysTotal).toBe(15);
      expect(data.revenueQuincenaToDate).toBe(3500);
      expect(data.revenueQuincenaProjected).toBe(7500);
      expect(data.quincenaPeriodLabel).toBe("1ª quincena · 1–15 nov");
    });

    test("handles empty quincena sales gracefully with $0 totals and English labels", async () => {
      mockLocale = "en";
      mockToday = "2026-02-16";
      mockPeriodTotals = { monthRevenue: "8000.00", quincenaRevenue: null };

      const data = await runQuery();

      expect(data.quincenaDaysElapsed).toBe(1);
      expect(data.quincenaDaysTotal).toBe(13);
      expect(data.revenueQuincenaToDate).toBe(0);
      expect(data.revenueQuincenaProjected).toBe(0);
      expect(data.quincenaPeriodLabel).toBe("2nd half · 16–28 Feb");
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

    expect(output).toMatch(/\b3 pass\b/);
  });
}
