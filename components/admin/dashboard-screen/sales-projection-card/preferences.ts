export const SALES_CARD_PERIOD_PREFERENCE_KEY = "papeleria-admin-sales-card-period";

export const SALES_CARD_PERIODS = ["month", "quincena"] as const;

export type SalesCardPeriod = (typeof SALES_CARD_PERIODS)[number];

export function isSalesCardPeriod(value: unknown): value is SalesCardPeriod {
  return (
    typeof value === "string" && SALES_CARD_PERIODS.includes(value as SalesCardPeriod)
  );
}

export function readSalesCardPeriodPreference(): SalesCardPeriod | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(SALES_CARD_PERIOD_PREFERENCE_KEY);
    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "period" in parsed &&
      isSalesCardPeriod(parsed.period)
    ) {
      return parsed.period;
    }

    return null;
  } catch {
    return null;
  }
}

export function writeSalesCardPeriodPreference(period: SalesCardPeriod): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      SALES_CARD_PERIOD_PREFERENCE_KEY,
      JSON.stringify({ period })
    );
  } catch {
    // Ignore quota and security errors.
  }
}
