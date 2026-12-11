import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import {
  buildCorteHistoryData,
  type CorteHistoryRange,
  getCorteHistoryWindow,
} from "@/lib/corte-history";
import type { Locale } from "@/lib/i18n/config";
import type { AdminDashboardData } from "@/lib/server/queries/admin-dashboard";
import enMessages from "@/messages/en.json";
import esMessages from "@/messages/es.json";
import { CORTE_HISTORY_PANEL_PREFERENCES_KEY } from "./history-panel/preferences";
import { SALES_CARD_PERIOD_PREFERENCE_KEY } from "./sales-projection-card/preferences";

const ISOLATED_TEST_ENV = "ADMIN_DASHBOARD_SCREEN_ISOLATED_TEST";
const MOCK_TODAY = "2026-11-20";

function createDashboardData(
  overrides?: Partial<AdminDashboardData>
): AdminDashboardData {
  return {
    comparisonLabel: "vs viernes pasado",
    currentMonthKey: "2026-11",
    generatedAt: "2026-11-20T18:00:00.000Z",
    hasOpenSession: true,
    latestTransactions: [],
    monthDaysElapsed: 20,
    monthDaysTotal: 30,
    openSessionLabel: "Sesión abierta · Turno 1",
    productsSold: 12,
    quincenaDaysElapsed: 5,
    quincenaDaysTotal: 15,
    quincenaPeriodLabel: "2ª quincena · 16–30 nov",
    revenueMonthProjected: 22500,
    revenueMonthToDate: 15000,
    revenueQuincenaProjected: 15000,
    revenueQuincenaToDate: 5000,
    revenueToday: 1200,
    revenueVsLastWeek: 10,
    staleSession: null,
    topProduct: null,
    transactionCount: 4,
    ...overrides,
  };
}

function registerDashboardScreenTests() {
  let activeLocale: Locale = "es";
  let mockDashboardData = createDashboardData();
  let emptyHistory = false;

  const getAdminDashboardData = mock(async () => mockDashboardData);
  const getAdminCorteHistoryData = mock(
    async ({ offset, range }: { offset: number; range: CorteHistoryRange }) => {
      const window = getCorteHistoryWindow(range, offset, MOCK_TODAY, activeLocale);
      if (emptyHistory) {
        return buildCorteHistoryData(window, [], activeLocale);
      }

      return buildCorteHistoryData(
        window,
        [
          {
            bucket: window.startDate,
            closedSessions: 2,
            revenue: offset === 0 ? 1250 : 980,
            source: "live",
          },
        ],
        activeLocale
      );
    }
  );

  mock.module("@/app/actions/admin-dashboard", () => ({
    getAdminDashboardData,
  }));

  mock.module("@/app/actions/admin-corte-history", () => ({
    getAdminCorteHistoryData,
  }));

  async function renderDashboard(locale: Locale = "es") {
    activeLocale = locale;
    const { AdminDashboardScreen } = await import("./index");
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    const utils = render(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "en" ? enMessages : esMessages}
      >
        <QueryClientProvider client={queryClient}>
          <AdminDashboardScreen />
        </QueryClientProvider>
      </NextIntlClientProvider>
    );

    await screen.findByRole("tablist", {
      name: locale === "en" ? "Projection period" : "Periodo de proyección",
    });

    return { ...utils, queryClient };
  }

  describe("AdminDashboardScreen quincena mode", () => {
    beforeEach(() => {
      window.localStorage.clear();
      activeLocale = "es";
      emptyHistory = false;
      mockDashboardData = createDashboardData();
      getAdminDashboardData.mockClear();
      getAdminCorteHistoryData.mockClear();
    });

    afterEach(() => {
      window.localStorage.clear();
    });

    test("defaults to Mes on first visit and hides the 15D history tab", async () => {
      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      const periodTabs = within(periodTablist).getAllByRole("tab");
      expect(periodTabs.map((tab) => tab.textContent)).toEqual(["Mes", "Quincena"]);
      expect(periodTabs[0].getAttribute("aria-selected")).toBe("true");
      expect(periodTabs[1].getAttribute("aria-selected")).toBe("false");

      expect(screen.getByText("Proyección del mes")).toBeInTheDocument();
      expect(screen.getByText("$22,500.00")).toBeInTheDocument();
      expect(screen.getByText("Acumulado: $15,000.00")).toBeInTheDocument();
      expect(screen.getByText("Día 20 de 30")).toBeInTheDocument();
      expect(screen.queryByText("2ª quincena · 16–30 nov")).not.toBeInTheDocument();

      const allTablists = screen.getAllByRole("tablist");
      const historyTablist = allTablists[1];
      const historyTabs = within(historyTablist).getAllByRole("tab");
      expect(historyTabs.map((tab) => tab.textContent)).toEqual(["1S", "1M", "6M", "1A"]);
      expect(
        within(historyTablist).queryByRole("tab", { name: "Quincena" })
      ).not.toBeInTheDocument();
    });

    test("switching card to Quincena updates card copy and reveals 15D without changing active history range", async () => {
      const user = userEvent.setup();
      await renderDashboard("es");

      await user.click(screen.getByRole("tab", { name: "Quincena" }));

      expect(screen.getByText("Proyección de la quincena")).toBeInTheDocument();
      expect(screen.getByText("$15,000.00")).toBeInTheDocument();
      expect(screen.getByText("Acumulado: $5,000.00")).toBeInTheDocument();
      expect(screen.getByText("Día 5 de 15")).toBeInTheDocument();
      expect(screen.getByText("2ª quincena · 16–30 nov")).toBeInTheDocument();

      expect(window.localStorage.getItem(SALES_CARD_PERIOD_PREFERENCE_KEY)).toBe(
        JSON.stringify({ period: "quincena" })
      );

      const historyTablist = screen.getAllByRole("tablist")[1];
      const historyTabs = within(historyTablist).getAllByRole("tab");
      expect(historyTabs.map((tab) => tab.textContent)).toEqual([
        "1S",
        "15D",
        "1M",
        "6M",
        "1A",
      ]);
      expect(
        within(historyTablist)
          .getByRole("tab", { name: "1 semana" })
          .getAttribute("aria-selected")
      ).toBe("true");
      expect(
        within(historyTablist)
          .getByRole("tab", { name: "Quincena" })
          .getAttribute("aria-selected")
      ).toBe("false");
    });

    test("15D steps back one quincena at a time and never changes card selector; switching card to Mes moves 15D to 1M", async () => {
      const user = userEvent.setup();
      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));

      const historyTablist = screen.getAllByRole("tablist")[1];
      await user.click(within(historyTablist).getByRole("tab", { name: "Quincena" }));

      await waitFor(() => {
        expect(screen.getByText("16–30 nov 2026")).toBeInTheDocument();
      });

      await user.click(screen.getByRole("button", { name: "Anterior" }));
      await waitFor(() => {
        expect(screen.getByText("1–15 nov 2026")).toBeInTheDocument();
      });

      await user.click(within(historyTablist).getByRole("tab", { name: "6 meses" }));
      expect(
        within(periodTablist)
          .getByRole("tab", { name: "Quincena" })
          .getAttribute("aria-selected")
      ).toBe("true");

      await user.click(within(historyTablist).getByRole("tab", { name: "Quincena" }));
      await waitFor(() => {
        expect(screen.getByText("16–30 nov 2026")).toBeInTheDocument();
      });

      await user.click(within(periodTablist).getByRole("tab", { name: "Mes" }));

      await waitFor(() => {
        expect(
          within(historyTablist).queryByRole("tab", { name: "Quincena" })
        ).not.toBeInTheDocument();
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "1 mes" })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
      expect(
        JSON.parse(
          window.localStorage.getItem(CORTE_HISTORY_PANEL_PREFERENCES_KEY) ?? "{}"
        ).range
      ).toBe("15D");

      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));
      await waitFor(() => {
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "Quincena" })
            .getAttribute("aria-selected")
        ).toBe("true");
        expect(screen.getByText("16–30 nov 2026")).toBeInTheDocument();
      });
    });

    test("does not restore 15D when the admin picks another range while on Mes", async () => {
      const user = userEvent.setup();
      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      const historyTablist = screen.getAllByRole("tablist")[1];

      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));
      await user.click(within(historyTablist).getByRole("tab", { name: "Quincena" }));
      await user.click(within(periodTablist).getByRole("tab", { name: "Mes" }));
      await user.click(within(historyTablist).getByRole("tab", { name: "6 meses" }));
      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));

      await waitFor(() => {
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "6 meses" })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
      expect(
        JSON.parse(
          window.localStorage.getItem(CORTE_HISTORY_PANEL_PREFERENCES_KEY) ?? "{}"
        ).range
      ).toBe("6M");
    });

    test("only the history range on screen polls; prefetched ranges do not", async () => {
      const { adminCorteHistoryQueryOptions, initialAdminCorteHistoryQueries } =
        await import("./history-panel/query");

      for (const options of initialAdminCorteHistoryQueries("es", [
        "1S",
        "15D",
        "1M",
        "6M",
        "1A",
      ])) {
        expect(options.refetchInterval).toBe(false);
      }

      expect(
        adminCorteHistoryQueryOptions({ locale: "es", offset: 0, range: "15D" })
          .refetchInterval
      ).toBe(60_000);
      expect(
        adminCorteHistoryQueryOptions({ locale: "es", offset: 0, range: "1S" })
          .refetchInterval
      ).toBe(60_000);
    });

    test("persists Quincena and 15D across reload", async () => {
      window.localStorage.setItem(
        SALES_CARD_PERIOD_PREFERENCE_KEY,
        JSON.stringify({ period: "quincena" })
      );
      window.localStorage.setItem(
        CORTE_HISTORY_PANEL_PREFERENCES_KEY,
        JSON.stringify({ view: "line", range: "15D" })
      );

      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      const historyTablist = screen.getAllByRole("tablist")[1];

      await waitFor(() => {
        expect(
          within(periodTablist)
            .getByRole("tab", { name: "Quincena" })
            .getAttribute("aria-selected")
        ).toBe("true");
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "Quincena" })
            .getAttribute("aria-selected")
        ).toBe("true");
        expect(screen.getByText("16–30 nov 2026")).toBeInTheDocument();
      });
    });

    test("falls back to 1M on reload when saved range is 15D but card is on Mes", async () => {
      window.localStorage.setItem(
        SALES_CARD_PERIOD_PREFERENCE_KEY,
        JSON.stringify({ period: "month" })
      );
      window.localStorage.setItem(
        CORTE_HISTORY_PANEL_PREFERENCES_KEY,
        JSON.stringify({ view: "bar", range: "15D" })
      );

      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      const historyTablist = screen.getAllByRole("tablist")[1];

      await waitFor(() => {
        expect(
          within(periodTablist)
            .getByRole("tab", { name: "Mes" })
            .getAttribute("aria-selected")
        ).toBe("true");
        expect(
          within(historyTablist).queryByRole("tab", { name: "Quincena" })
        ).not.toBeInTheDocument();
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "1 mes" })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
      expect(
        JSON.parse(
          window.localStorage.getItem(CORTE_HISTORY_PANEL_PREFERENCES_KEY) ?? "{}"
        ).range
      ).toBe("15D");
    });

    test("renders $0.00 and empty history state without errors when a quincena has no sales", async () => {
      const user = userEvent.setup();
      emptyHistory = true;
      mockDashboardData = createDashboardData({
        quincenaDaysElapsed: 1,
        quincenaDaysTotal: 15,
        revenueQuincenaProjected: 0,
        revenueQuincenaToDate: 0,
      });

      await renderDashboard("es");

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));

      expect(screen.getByText("$0.00")).toBeInTheDocument();
      expect(screen.getByText("Acumulado: $0.00")).toBeInTheDocument();
      expect(screen.getByText("Día 1 de 15")).toBeInTheDocument();

      const historyTablist = screen.getAllByRole("tablist")[1];
      await user.click(within(historyTablist).getByRole("tab", { name: "Quincena" }));

      await waitFor(() => {
        expect(screen.getByText("No hay cortes en este periodo")).toBeInTheDocument();
      });
    });

    test("hides the projection but keeps Acumulado when there is nothing to project from", async () => {
      const user = userEvent.setup();
      mockDashboardData = createDashboardData({
        monthDaysElapsed: 1,
        quincenaDaysElapsed: 1,
        revenueMonthProjected: null,
        revenueMonthToDate: 300,
        revenueQuincenaProjected: null,
        revenueQuincenaToDate: 300,
      });

      await renderDashboard("es");

      expect(screen.queryByText("Proyección del mes")).not.toBeInTheDocument();
      expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
      expect(screen.getByText("Acumulado: $300.00")).toBeInTheDocument();
      expect(screen.getByText("Día 1 de 30")).toBeInTheDocument();

      const periodTablist = screen.getByRole("tablist", {
        name: "Periodo de proyección",
      });
      await user.click(within(periodTablist).getByRole("tab", { name: "Quincena" }));

      expect(screen.queryByText("Proyección de la quincena")).not.toBeInTheDocument();
      expect(screen.getByText("Acumulado: $300.00")).toBeInTheDocument();
      expect(screen.getByText("Día 1 de 15")).toBeInTheDocument();
    });

    test("shows the month projection legend only on the current 6M and 1A windows", async () => {
      const user = userEvent.setup();
      await renderDashboard("es");

      // 1S: day buckets, so no projection.
      expect(screen.queryByText("Cerrado")).not.toBeInTheDocument();

      const historyTablist = screen.getAllByRole("tablist")[1];
      await user.click(within(historyTablist).getByRole("tab", { name: "6 meses" }));

      await waitFor(() => {
        expect(screen.getByText("Cerrado")).toBeInTheDocument();
      });
      // Once in the sales card, once in the history legend.
      expect(screen.getAllByText("Proyección del mes")).toHaveLength(2);

      await user.click(within(historyTablist).getByRole("tab", { name: "1 año" }));
      await waitFor(() => {
        expect(screen.getByText("Cerrado")).toBeInTheDocument();
      });

      await user.click(screen.getByRole("button", { name: "Anterior" }));
      await waitFor(() => {
        expect(screen.queryByText("Cerrado")).not.toBeInTheDocument();
      });
    });

    test("shows no month projection in 6M when the sales card has none", async () => {
      const user = userEvent.setup();
      mockDashboardData = createDashboardData({ revenueMonthProjected: null });

      await renderDashboard("es");

      const historyTablist = screen.getAllByRole("tablist")[1];
      await user.click(within(historyTablist).getByRole("tab", { name: "6 meses" }));

      await waitFor(() => {
        expect(
          within(historyTablist)
            .getByRole("tab", { name: "6 meses" })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
      expect(screen.queryByText("Cerrado")).not.toBeInTheDocument();
      expect(screen.queryByText("Proyección del mes")).not.toBeInTheDocument();
    });

    test("renders English labels for the selector, projection card, and 15D history tab", async () => {
      const user = userEvent.setup();
      mockDashboardData = createDashboardData({
        quincenaPeriodLabel: "2nd half · 16–30 Nov",
      });

      await renderDashboard("en");

      const periodTablist = screen.getByRole("tablist", {
        name: "Projection period",
      });
      expect(
        within(periodTablist)
          .getAllByRole("tab")
          .map((tab) => tab.textContent)
      ).toEqual(["Month", "Half-month"]);

      await user.click(within(periodTablist).getByRole("tab", { name: "Half-month" }));

      expect(screen.getByText("Half-month projection")).toBeInTheDocument();
      expect(screen.getByText("Day 5 of 15")).toBeInTheDocument();
      expect(screen.getByText("2nd half · 16–30 Nov")).toBeInTheDocument();

      const historyTablist = screen.getAllByRole("tablist")[1];
      const quincenaTab = within(historyTablist).getByRole("tab", {
        name: "Half-month",
      });
      expect(quincenaTab.textContent).toBe("15D");
    });
  });
}

if (process.env[ISOLATED_TEST_ENV] === "1") {
  registerDashboardScreenTests();
} else {
  test("runs dashboard screen interaction tests in an isolated module registry", async () => {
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
      throw new Error(`Isolated dashboard screen tests failed:\n${output}`);
    }

    expect(output).toMatch(/\b12 pass\b/);
  });
}
