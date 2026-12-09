"use client";

import { CalendarDays } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency } from "@/lib/utils";
import { isSalesCardPeriod, type SalesCardPeriod } from "./preferences";

interface SalesProjectionCardProps {
  monthDaysElapsed: number;
  monthDaysTotal: number;
  onPeriodChange: (period: SalesCardPeriod) => void;
  period: SalesCardPeriod;
  quincenaDaysElapsed: number;
  quincenaDaysTotal: number;
  quincenaPeriodLabel: string;
  revenueMonthProjected: number | null;
  revenueMonthToDate: number;
  revenueQuincenaProjected: number | null;
  revenueQuincenaToDate: number;
}

export function SalesProjectionCard({
  monthDaysElapsed,
  monthDaysTotal,
  onPeriodChange,
  period,
  quincenaDaysElapsed,
  quincenaDaysTotal,
  quincenaPeriodLabel,
  revenueMonthProjected,
  revenueMonthToDate,
  revenueQuincenaProjected,
  revenueQuincenaToDate,
}: SalesProjectionCardProps) {
  const tAdmin = useTranslations("admin.dashboard");
  const locale = useLocale();
  const isQuincena = period === "quincena";

  const projectedRevenue = isQuincena ? revenueQuincenaProjected : revenueMonthProjected;
  const accumulatedRevenue = isQuincena ? revenueQuincenaToDate : revenueMonthToDate;
  const daysElapsed = isQuincena ? quincenaDaysElapsed : monthDaysElapsed;
  const daysTotal = isQuincena ? quincenaDaysTotal : monthDaysTotal;
  const progressPercent =
    daysTotal > 0 ? Math.min(100, Math.max(0, (daysElapsed / daysTotal) * 100)) : 0;

  return (
    <Card className="rounded-3xl">
      <CardHeader className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Tabs
            className="flex-1 md:flex-initial"
            onValueChange={(value) => {
              if (isSalesCardPeriod(value)) {
                onPeriodChange(value);
              }
            }}
            value={period}
          >
            <TabsList
              aria-label={tAdmin("salesPeriodAria")}
              className="grid h-auto w-full grid-cols-2 rounded-full p-1 md:inline-flex md:w-auto"
            >
              <TabsTrigger
                className="min-h-8 rounded-full px-3 py-1.5 text-xs md:min-h-0 md:px-2.5 md:py-1"
                value="month"
              >
                {tAdmin("periodMonth")}
              </TabsTrigger>
              <TabsTrigger
                className="min-h-8 rounded-full px-3 py-1.5 text-xs md:min-h-0 md:px-2.5 md:py-1"
                value="quincena"
              >
                {tAdmin("periodQuincena")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <CalendarDays
            aria-hidden="true"
            className="h-5 w-5 shrink-0 text-muted-foreground"
          />
        </div>

        {projectedRevenue !== null ? (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              {isQuincena ? tAdmin("quincenaProjection") : tAdmin("monthProjection")}
            </p>
            <CardTitle className="text-3xl">
              {formatCurrency(projectedRevenue, locale)}
            </CardTitle>
          </div>
        ) : null}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>
              {tAdmin("accumulated", {
                amount: formatCurrency(accumulatedRevenue, locale),
              })}
            </span>
            <span>
              {tAdmin("dayProgress", {
                elapsed: daysElapsed,
                total: daysTotal,
              })}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{
                width: `${progressPercent}%`,
              }}
            />
          </div>
          {isQuincena ? (
            <p className="text-xs text-muted-foreground">{quincenaPeriodLabel}</p>
          ) : null}
        </div>
      </CardHeader>
    </Card>
  );
}
