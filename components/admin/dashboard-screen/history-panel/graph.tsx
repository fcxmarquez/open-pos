"use client";

import { useLocale, useTranslations } from "next-intl";
import { type PointerEvent, type TouchEvent, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  type BarShapeProps,
  CartesianGrid,
  LabelList,
  type LabelProps,
  Line,
  LineChart,
  Rectangle,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/components/ui/chart";
import type {
  CorteHistoryBucket,
  CorteHistoryProjection,
  CorteHistoryView,
} from "@/lib/corte-history";
import { cn, formatCurrency } from "@/lib/utils";
import { buildHistoryChartData, type HistoryChartPoint } from "./chart-data";
import { isGestureMovement } from "./gestures";

const BAR_RADIUS: [number, number, number, number] = [6, 6, 0, 0];
const PROJECTION_STROKE_OPACITY = 0.6;

function formatChartCurrency(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(Math.abs(value) >= 10_000 ? 0 : 1)}k`;
  }
  return `$${value.toFixed(0)}`;
}

function formatProjectionLabelValue(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(1)}k`;
  }
  return `$${value.toFixed(0)}`;
}

/** Closed part of the projected month: square top, so the dotted part sits on it. */
function ClosedRevenueBar(props: BarShapeProps) {
  const point = props.payload as HistoryChartPoint | undefined;
  return <Rectangle {...props} radius={point?.isProjected ? 0 : BAR_RADIUS} />;
}

function ProjectionSwatch({
  kind,
  view,
}: {
  kind: "closed" | "projection";
  view: CorteHistoryView;
}) {
  if (view === "line") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "w-4 shrink-0",
          kind === "closed"
            ? "h-0.5 rounded-full bg-primary"
            : "border-t-2 border-dotted border-primary/60"
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "h-2.5 w-2.5 shrink-0 rounded-sm",
        kind === "closed" ? "bg-primary" : "border border-dashed border-primary/60"
      )}
    />
  );
}

interface ActiveBucketState {
  index: number;
  lineX: number;
  tooltipX: number;
  tooltipY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function HistoryGraph({
  buckets,
  projection = null,
  view,
}: {
  buckets: CorteHistoryBucket[];
  /** The current month's projection; `null` hides every dotted part. */
  projection?: CorteHistoryProjection | null;
  view: CorteHistoryView;
}) {
  const t = useTranslations("common");
  const tHistory = useTranslations("admin.history");
  const locale = useLocale();
  const chartRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [activeBucket, setActiveBucket] = useState<ActiveBucketState | null>(null);
  const chartData = buildHistoryChartData(buckets, projection).map((point) => ({
    ...point,
    fill: "var(--color-revenue)",
  }));
  const activeIndex = activeBucket
    ? clamp(activeBucket.index, 0, buckets.length - 1)
    : null;
  const activeBucketData = activeIndex === null ? null : buckets[activeIndex];
  const activeProjection =
    projection && activeIndex === projection.bucketIndex ? projection : null;
  const chartMargin = { left: 12, right: 12, top: projection ? 24 : 16, bottom: 0 };

  function renderProjectionLabel(props: LabelProps) {
    const { index, x, y, width } = props;

    if (!projection || index !== projection.bucketIndex) {
      return null;
    }

    const centerX = Number(x ?? 0) + Number(width ?? 0) / 2;

    return (
      <text
        className="fill-muted-foreground text-xs"
        textAnchor="middle"
        x={centerX}
        y={Number(y ?? 0) - (view === "line" ? 12 : 8)}
      >
        {tHistory("projectionApprox", {
          value: formatProjectionLabelValue(projection.projectedRevenue),
        })}
      </text>
    );
  }

  function isBarTarget(target: EventTarget | null): boolean {
    return (
      target instanceof Element && target.closest(".recharts-bar-rectangle") !== null
    );
  }

  function updateActiveBucket(
    clientX: number,
    clientY: number,
    target: EventTarget | null
  ) {
    const chart = chartRef.current;
    const surface = chart?.querySelector(".recharts-surface");
    const gridLine = chart?.querySelector(".recharts-cartesian-grid-horizontal line");

    if (!chart || !surface || buckets.length === 0) {
      return;
    }

    if (view === "bar" && !isBarTarget(target)) {
      setActiveBucket(null);
      return;
    }

    const chartRect = chart.getBoundingClientRect();
    const surfaceRect = surface.getBoundingClientRect();
    const x1 = Number(gridLine?.getAttribute("x1") ?? 0);
    const x2 = Number(gridLine?.getAttribute("x2") ?? surfaceRect.width);
    const plotLeft = surfaceRect.left + x1;
    const plotRight = surfaceRect.left + x2;
    const plotWidth = Math.max(1, plotRight - plotLeft);
    const ratio = clamp((clientX - plotLeft) / plotWidth, 0, 1);
    const index = clamp(Math.round(ratio * (buckets.length - 1)), 0, buckets.length - 1);
    const lineX = plotLeft - chartRect.left + ratio * plotWidth;

    setActiveBucket({
      index,
      lineX,
      tooltipX: clamp(clientX - chartRect.left, 48, Math.max(48, chartRect.width - 48)),
      tooltipY: clamp(
        clientY - chartRect.top - 58,
        8,
        Math.max(8, chartRect.height - 72)
      ),
    });
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    // Touch tooltips are handled on tap end so swipes never activate them.
    if (event.pointerType === "touch") {
      return;
    }

    updateActiveBucket(event.clientX, event.clientY, event.target);
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    const touch = event.changedTouches.item(0);
    if (!touch) {
      return;
    }

    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    setActiveBucket(null);
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const touch = event.changedTouches.item(0);
    const start = touchStartRef.current;
    touchStartRef.current = null;

    if (!touch || !start) {
      return;
    }

    if (isGestureMovement(touch.clientX - start.x, touch.clientY - start.y)) {
      return;
    }

    updateActiveBucket(touch.clientX, touch.clientY, event.target);
  }

  return (
    <>
      <div
        className="relative pt-2"
        data-history-chart
        onPointerLeave={() => setActiveBucket(null)}
        onPointerMove={handlePointerMove}
        onTouchCancel={() => {
          touchStartRef.current = null;
        }}
        onTouchEnd={handleTouchEnd}
        onTouchStart={handleTouchStart}
        ref={chartRef}
      >
        {activeBucket && activeBucketData ? (
          <>
            {view === "line" ? (
              <div
                className="pointer-events-none absolute top-4 bottom-8 z-10 w-px bg-foreground/40"
                style={{ left: activeBucket.lineX }}
              />
            ) : null}
            <div
              className={cn(
                "pointer-events-none absolute z-20 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl",
                activeProjection
                  ? "grid min-w-44 gap-1.5"
                  : view === "bar"
                    ? "font-medium"
                    : "grid min-w-28 gap-1"
              )}
              style={{
                left: activeBucket.tooltipX,
                top: activeBucket.tooltipY,
                transform: "translateX(-50%)",
              }}
            >
              {activeProjection ? (
                <>
                  <span className="font-medium text-foreground">
                    {tHistory("inProgress", { period: activeBucketData.tooltipLabel })}
                  </span>
                  <span className="flex items-center gap-2">
                    <ProjectionSwatch kind="closed" view="bar" />
                    <span className="text-muted-foreground">{tHistory("closed")}</span>
                    <span className="ml-auto font-mono font-medium tabular-nums text-foreground">
                      {formatCurrency(activeProjection.closedRevenue, locale)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <ProjectionSwatch kind="projection" view="bar" />
                    <span className="text-muted-foreground">
                      {tHistory("projection")}
                    </span>
                    <span className="ml-auto font-mono font-medium tabular-nums text-foreground">
                      {formatCurrency(activeProjection.projectedRevenue, locale)}
                    </span>
                  </span>
                </>
              ) : view === "bar" ? (
                formatCurrency(activeBucketData.revenue, locale)
              ) : (
                <>
                  <span className="font-medium text-foreground">
                    {activeBucketData.tooltipLabel}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-primary">
                    {formatCurrency(activeBucketData.revenue, locale)}
                  </span>
                </>
              )}
            </div>
          </>
        ) : null}
        <ChartContainer
          className="aspect-auto h-64 w-full"
          config={{
            revenue: {
              color: "hsl(var(--primary))",
              label: t("revenue"),
            },
          }}
        >
          {view === "bar" ? (
            <BarChart accessibilityLayer data={chartData} margin={chartMargin}>
              <CartesianGrid vertical={false} />
              <XAxis axisLine={false} dataKey="label" minTickGap={12} tickLine={false} />
              <YAxis
                axisLine={false}
                tickFormatter={formatChartCurrency}
                tickLine={false}
                width={64}
              />
              <Bar
                dataKey="revenue"
                fill="var(--color-revenue)"
                isAnimationActive={false}
                maxBarSize={34}
                radius={BAR_RADIUS}
                shape={ClosedRevenueBar}
                stackId="revenue"
              />
              {projection ? (
                <Bar
                  dataKey="projectionGap"
                  fill="var(--color-revenue)"
                  fillOpacity={0.08}
                  isAnimationActive={false}
                  maxBarSize={34}
                  radius={BAR_RADIUS}
                  stackId="revenue"
                  stroke="var(--color-revenue)"
                  strokeDasharray="4 4"
                  strokeOpacity={PROJECTION_STROKE_OPACITY}
                  strokeWidth={1.5}
                >
                  <LabelList content={renderProjectionLabel} />
                </Bar>
              ) : null}
            </BarChart>
          ) : (
            <LineChart accessibilityLayer data={chartData} margin={chartMargin}>
              <CartesianGrid vertical={false} />
              <XAxis axisLine={false} dataKey="label" minTickGap={12} tickLine={false} />
              <YAxis
                axisLine={false}
                tickFormatter={formatChartCurrency}
                tickLine={false}
                width={64}
              />
              <Line
                activeDot={false}
                dataKey="lineRevenue"
                dot={false}
                isAnimationActive={false}
                stroke="var(--color-revenue)"
                strokeWidth={3}
                type="monotone"
              />
              {projection ? (
                <Line
                  activeDot={false}
                  dataKey="lineProjection"
                  dot={(props) =>
                    props.index === projection.bucketIndex ? (
                      <circle
                        className="fill-background"
                        cx={props.cx}
                        cy={props.cy}
                        key={props.key ?? props.index}
                        r={5}
                        stroke="var(--color-revenue)"
                        strokeOpacity={PROJECTION_STROKE_OPACITY}
                        strokeWidth={2}
                      />
                    ) : (
                      <g key={props.key ?? props.index} />
                    )
                  }
                  isAnimationActive={false}
                  stroke="var(--color-revenue)"
                  strokeDasharray="2 6"
                  strokeLinecap="round"
                  strokeOpacity={PROJECTION_STROKE_OPACITY}
                  strokeWidth={3}
                  type="monotone"
                >
                  <LabelList content={renderProjectionLabel} />
                </Line>
              ) : null}
              {projection ? (
                <Line
                  activeDot={false}
                  dataKey="lineClosed"
                  dot={{ fill: "var(--color-revenue)", r: 4, strokeWidth: 0 }}
                  isAnimationActive={false}
                  stroke="none"
                />
              ) : null}
            </LineChart>
          )}
        </ChartContainer>
      </div>
      {projection ? (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <ProjectionSwatch kind="closed" view={view} />
            {tHistory("closed")}
          </span>
          <span className="flex items-center gap-1.5">
            <ProjectionSwatch kind="projection" view={view} />
            {tHistory("monthProjection")}
          </span>
        </div>
      ) : null}
    </>
  );
}
