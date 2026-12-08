import { afterEach, describe, expect, test } from "bun:test";
import {
  readSalesCardPeriodPreference,
  SALES_CARD_PERIOD_PREFERENCE_KEY,
  writeSalesCardPeriodPreference,
} from "./preferences";

const storage = new Map<string, string>();

afterEach(() => {
  storage.clear();
});

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => {
      storage.clear();
    },
  },
});

describe("sales card period preferences", () => {
  test("returns null when nothing is stored", () => {
    expect(readSalesCardPeriodPreference()).toBeNull();
  });

  test("persists month and quincena selections", () => {
    writeSalesCardPeriodPreference("quincena");

    expect(storage.get(SALES_CARD_PERIOD_PREFERENCE_KEY)).toBe(
      JSON.stringify({ period: "quincena" })
    );
    expect(readSalesCardPeriodPreference()).toBe("quincena");

    writeSalesCardPeriodPreference("month");
    expect(readSalesCardPeriodPreference()).toBe("month");
  });

  test("ignores invalid stored values", () => {
    storage.set(SALES_CARD_PERIOD_PREFERENCE_KEY, JSON.stringify({ period: "week" }));

    expect(readSalesCardPeriodPreference()).toBeNull();
  });

  test("ignores malformed stored values", () => {
    storage.set(SALES_CARD_PERIOD_PREFERENCE_KEY, "{not-json");

    expect(readSalesCardPeriodPreference()).toBeNull();
  });
});
