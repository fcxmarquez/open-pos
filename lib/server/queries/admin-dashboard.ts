import { format, subDays } from "date-fns";
import { and, desc, eq, gte, inArray, lt, lte, sql, sum } from "drizzle-orm";
import { getLocale, getTranslations } from "next-intl/server";
import { db } from "@/db";
import {
  historicalDailySales,
  products,
  saleItems,
  sales,
  salesSessions,
} from "@/db/schema";
import type { Locale } from "@/lib/i18n/config";
import { getDateFnsLocale } from "@/lib/i18n/date-locale";
import {
  type DailyRevenueHistory,
  getRecentDailyPace,
  getRecentPaceWindow,
  projectPeriodRevenue,
  summarizeFinishedDays,
} from "@/lib/sales-projection";
import { getOpenSession } from "@/lib/server/queries/sessions";
import {
  formatQuincenaDateRange,
  getMonthProgress,
  getQuincenaProgress,
  getTodayDateString,
  toMexicoDateString,
} from "@/lib/utils";

export interface AdminDashboardData {
  comparisonLabel: string;
  /** `YYYY-MM` of the store's current month, the month `revenueMonthProjected` covers. */
  currentMonthKey: string;
  generatedAt: string;
  hasOpenSession: boolean;
  latestTransactions: {
    createdAt: string;
    id: string;
    items: { name: string; quantity: number }[];
    total: number;
  }[];
  monthDaysElapsed: number;
  monthDaysTotal: number;
  openSessionLabel: string | null;
  productsSold: number;
  quincenaDaysElapsed: number;
  quincenaDaysTotal: number;
  quincenaPeriodLabel: string;
  /** `null` when there is no history and no finished day to project from. */
  revenueMonthProjected: number | null;
  revenueMonthToDate: number;
  /** `null` when there is no history and no finished day to project from. */
  revenueQuincenaProjected: number | null;
  revenueQuincenaToDate: number;
  revenueToday: number;
  revenueVsLastWeek: number | null;
  staleSession: {
    id: string;
    sessionDate: string;
    sessionNumber: number;
  } | null;
  topProduct: {
    category: string | null;
    name: string;
    units: number;
  } | null;
  transactionCount: number;
}

function getDateStringDaysAgo(days: number): string {
  return toMexicoDateString(subDays(new Date(), days));
}

function formatPastWeekday(dateString: string, locale: Locale): string {
  const pattern = locale === "en" ? "'last' EEEE" : "EEEE 'pasado'";
  return format(new Date(`${dateString}T12:00:00`), pattern, {
    locale: getDateFnsLocale(locale),
  });
}

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations();
  const today = getTodayDateString();
  const lastWeekDate = getDateStringDaysAgo(7);
  const monthStart = `${today.slice(0, 7)}-01`;
  const {
    quincenaDaysElapsed,
    quincenaDaysTotal,
    quincenaEndDate,
    quincenaNumber,
    quincenaStartDate,
  } = getQuincenaProgress(today);
  const recentPaceWindow = getRecentPaceWindow(today);
  // Finished days needed by the recent pace and by the current month. On days
  // 29–31 the month starts before the 28-day window.
  const finishedDaysStartDate =
    monthStart < recentPaceWindow.startDate ? monthStart : recentPaceWindow.startDate;
  const finishedDaysEndDate = recentPaceWindow.endDate;

  const [
    openSession,
    staleSessionRow,
    todaySalesRows,
    lastWeekSalesRows,
    periodSalesRows,
    finishedLiveRows,
    finishedHistoricalRows,
    historyStartRows,
  ] = await Promise.all([
    getOpenSession(),
    db
      .select({
        id: salesSessions.id,
        sessionDate: salesSessions.sessionDate,
        sessionNumber: salesSessions.sessionNumber,
      })
      .from(salesSessions)
      .where(and(eq(salesSessions.status, "open"), lt(salesSessions.sessionDate, today)))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({
        createdAt: sales.createdAt,
        id: sales.id,
        total: sales.total,
      })
      .from(sales)
      .innerJoin(salesSessions, eq(sales.sessionId, salesSessions.id))
      .where(eq(salesSessions.sessionDate, today))
      .orderBy(desc(sales.createdAt)),
    db
      .select({ revenue: sum(sales.total) })
      .from(sales)
      .innerJoin(salesSessions, eq(sales.sessionId, salesSessions.id))
      .where(eq(salesSessions.sessionDate, lastWeekDate)),
    db
      .select({
        monthRevenue: sum(sales.total),
        quincenaRevenue: sql<
          string | null
        >`SUM(${sales.total}) FILTER (WHERE ${salesSessions.sessionDate} >= ${quincenaStartDate})`,
      })
      .from(sales)
      .innerJoin(salesSessions, eq(sales.sessionId, salesSessions.id))
      .where(
        and(
          gte(salesSessions.sessionDate, monthStart),
          lte(salesSessions.sessionDate, today)
        )
      ),
    // Finished days: live sales per session date, for the recent pace and the
    // current period. Sessions without sales still count as a live $0 day.
    db
      .select({
        liveDate: salesSessions.sessionDate,
        liveRevenue: sql<string>`COALESCE(SUM(${sales.total}), 0)`,
      })
      .from(salesSessions)
      .leftJoin(sales, eq(sales.sessionId, salesSessions.id))
      .where(
        and(
          gte(salesSessions.sessionDate, finishedDaysStartDate),
          lte(salesSessions.sessionDate, finishedDaysEndDate)
        )
      )
      .groupBy(salesSessions.sessionDate),
    // Imported notebook days fill the finished days that have no live data.
    db
      .select({
        historicalAmount: historicalDailySales.amountMxn,
        historicalDate: historicalDailySales.businessDate,
      })
      .from(historicalDailySales)
      .where(
        and(
          gte(historicalDailySales.businessDate, finishedDaysStartDate),
          lte(historicalDailySales.businessDate, finishedDaysEndDate)
        )
      ),
    // First day the store has any data, so a new store's pace only uses the
    // days that exist.
    db
      .select({
        historyStartDate: sql<
          string | null
        >`to_char(LEAST(MIN(${salesSessions.sessionDate}), (SELECT MIN(${historicalDailySales.businessDate}) FROM ${historicalDailySales})), 'YYYY-MM-DD')`,
      })
      .from(salesSessions),
  ]);

  const todaySaleIds = todaySalesRows.map((sale) => sale.id);

  const todaySaleItems =
    todaySaleIds.length > 0
      ? await db
          .select({
            productId: saleItems.productId,
            productName: saleItems.productName,
            quantity: saleItems.quantity,
            saleId: saleItems.saleId,
          })
          .from(saleItems)
          .where(inArray(saleItems.saleId, todaySaleIds))
      : [];

  const productIds = Array.from(
    new Set(
      todaySaleItems
        .map((item) => item.productId)
        .filter((productId): productId is string => Boolean(productId))
    )
  );

  const productRows =
    productIds.length > 0
      ? await db
          .select({
            category: products.category,
            id: products.id,
          })
          .from(products)
          .where(inArray(products.id, productIds))
      : [];

  const categoryByProductId = new Map(
    productRows.map((product) => [product.id, product.category ?? null])
  );
  const itemsBySaleId = new Map<string, { name: string; quantity: number }[]>();
  const topProducts = new Map<
    string,
    { category: string | null; name: string; units: number }
  >();

  for (const item of todaySaleItems) {
    const saleItems2 = itemsBySaleId.get(item.saleId) ?? [];
    saleItems2.push({ name: item.productName, quantity: item.quantity });
    itemsBySaleId.set(item.saleId, saleItems2);

    const key = item.productId ?? `name:${item.productName}`;
    const currentTopProduct = topProducts.get(key) ?? {
      category: item.productId ? (categoryByProductId.get(item.productId) ?? null) : null,
      name: item.productName,
      units: 0,
    };

    currentTopProduct.units += item.quantity;
    topProducts.set(key, currentTopProduct);
  }

  const revenueToday = todaySalesRows.reduce(
    (sum, sale) => sum + Number(sale.total ?? 0),
    0
  );
  const lastWeekRevenue = Number(lastWeekSalesRows[0]?.revenue ?? 0);
  const revenueMonthToDate = Number(periodSalesRows[0]?.monthRevenue ?? 0);
  const { monthDaysElapsed, monthDaysTotal } = getMonthProgress(today);
  const revenueQuincenaToDate = Number(periodSalesRows[0]?.quincenaRevenue ?? 0);
  const finishedDays: DailyRevenueHistory = {
    historicalRows: finishedHistoricalRows.map((row) => ({
      date: row.historicalDate,
      revenue: row.historicalAmount === null ? null : Number(row.historicalAmount),
    })),
    historyStartDate: historyStartRows[0]?.historyStartDate ?? null,
    liveRows: finishedLiveRows.map((row) => ({
      date: row.liveDate,
      revenue: Number(row.liveRevenue),
    })),
    today,
  };
  const baselineDailyRate = getRecentDailyPace(finishedDays);
  const projectPeriod = (periodStartDate: string, daysAfterToday: number) => {
    const finishedPeriod = summarizeFinishedDays({
      ...finishedDays,
      startDate: periodStartDate,
    });

    return projectPeriodRevenue({
      baselineDailyRate,
      daysAfterToday,
      finishedPeriodDays: finishedPeriod.knownDays,
      finishedPeriodRevenue: finishedPeriod.knownRevenue,
      todayRevenue: revenueToday,
      unknownFinishedDays: finishedPeriod.unknownDays,
    });
  };
  const revenueMonthProjected = projectPeriod(
    monthStart,
    monthDaysTotal - monthDaysElapsed
  );
  const revenueQuincenaProjected = projectPeriod(
    quincenaStartDate,
    quincenaDaysTotal - quincenaDaysElapsed
  );
  const quincenaDateRange = formatQuincenaDateRange(
    quincenaStartDate,
    quincenaEndDate,
    locale
  );
  const quincenaPeriodLabel = t(
    quincenaNumber === 1
      ? "admin.dashboard.quincenaPeriodFirst"
      : "admin.dashboard.quincenaPeriodSecond",
    { range: quincenaDateRange }
  );
  const productsSold = todaySaleItems.reduce((sum, item) => sum + item.quantity, 0);

  const revenueVsLastWeek =
    lastWeekRevenue > 0
      ? ((revenueToday - lastWeekRevenue) / lastWeekRevenue) * 100
      : null;

  const latestTransactions = todaySalesRows.map((sale) => ({
    createdAt: new Date(sale.createdAt).toISOString(),
    id: sale.id,
    items: itemsBySaleId.get(sale.id) ?? [],
    total: Number(sale.total ?? 0),
  }));

  const topProduct =
    Array.from(topProducts.values()).sort(
      (left, right) => right.units - left.units || left.name.localeCompare(right.name)
    )[0] ?? null;

  return {
    staleSession: staleSessionRow,
    comparisonLabel: t("admin.comparison.vsWeekday", {
      weekday: formatPastWeekday(lastWeekDate, locale),
    }),
    currentMonthKey: today.slice(0, 7),
    generatedAt: new Date().toISOString(),
    hasOpenSession: Boolean(openSession),
    latestTransactions,
    monthDaysElapsed,
    monthDaysTotal,
    openSessionLabel: openSession
      ? t("common.openSessionLabel", { number: openSession.sessionNumber })
      : null,
    productsSold,
    quincenaDaysElapsed,
    quincenaDaysTotal,
    quincenaPeriodLabel,
    revenueMonthProjected,
    revenueMonthToDate,
    revenueQuincenaProjected,
    revenueQuincenaToDate,
    revenueToday,
    revenueVsLastWeek,
    topProduct,
    transactionCount: todaySalesRows.length,
  };
}
