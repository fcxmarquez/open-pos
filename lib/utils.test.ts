import { describe, expect, test } from "bun:test";
import {
  formatDateLabel,
  formatQuincenaDateRange,
  getMonthProgress,
  getQuincenaProgress,
  mexicoAnchoredDate,
  toMexicoDateString,
} from "@/lib/utils";

describe("getMonthProgress", () => {
  test("last day of a 30-day month", () => {
    expect(getMonthProgress("2026-06-30")).toEqual({
      monthDaysElapsed: 30,
      monthDaysTotal: 30,
    });
  });

  test("first day of a 31-day month", () => {
    expect(getMonthProgress("2026-07-01")).toEqual({
      monthDaysElapsed: 1,
      monthDaysTotal: 31,
    });
  });

  test("non-leap February", () => {
    expect(getMonthProgress("2026-02-15")).toEqual({
      monthDaysElapsed: 15,
      monthDaysTotal: 28,
    });
  });

  test("leap February", () => {
    expect(getMonthProgress("2024-02-15")).toEqual({
      monthDaysElapsed: 15,
      monthDaysTotal: 29,
    });
  });

  test("year boundary (last day of December)", () => {
    expect(getMonthProgress("2026-12-31")).toEqual({
      monthDaysElapsed: 31,
      monthDaysTotal: 31,
    });
  });
});

describe("getQuincenaProgress", () => {
  test("first quincena on day 7", () => {
    expect(getQuincenaProgress("2026-11-07")).toEqual({
      quincenaDaysElapsed: 7,
      quincenaDaysTotal: 15,
      quincenaEndDate: "2026-11-15",
      quincenaNumber: 1,
      quincenaStartDate: "2026-11-01",
    });
  });

  test("first quincena full boundary on day 15", () => {
    expect(getQuincenaProgress("2026-11-15")).toEqual({
      quincenaDaysElapsed: 15,
      quincenaDaysTotal: 15,
      quincenaEndDate: "2026-11-15",
      quincenaNumber: 1,
      quincenaStartDate: "2026-11-01",
    });
  });

  test("second quincena resets on day 16 and tracks day 20 of a 30-day month", () => {
    expect(getQuincenaProgress("2026-11-16")).toEqual({
      quincenaDaysElapsed: 1,
      quincenaDaysTotal: 15,
      quincenaEndDate: "2026-11-30",
      quincenaNumber: 2,
      quincenaStartDate: "2026-11-16",
    });

    expect(getQuincenaProgress("2026-11-20")).toEqual({
      quincenaDaysElapsed: 5,
      quincenaDaysTotal: 15,
      quincenaEndDate: "2026-11-30",
      quincenaNumber: 2,
      quincenaStartDate: "2026-11-16",
    });
  });

  test("second quincena matches 28-, 29-, 30-, and 31-day months", () => {
    expect(getQuincenaProgress("2026-02-28")).toEqual({
      quincenaDaysElapsed: 13,
      quincenaDaysTotal: 13,
      quincenaEndDate: "2026-02-28",
      quincenaNumber: 2,
      quincenaStartDate: "2026-02-16",
    });

    expect(getQuincenaProgress("2024-02-29")).toEqual({
      quincenaDaysElapsed: 14,
      quincenaDaysTotal: 14,
      quincenaEndDate: "2024-02-29",
      quincenaNumber: 2,
      quincenaStartDate: "2024-02-16",
    });

    expect(getQuincenaProgress("2026-06-30")).toEqual({
      quincenaDaysElapsed: 15,
      quincenaDaysTotal: 15,
      quincenaEndDate: "2026-06-30",
      quincenaNumber: 2,
      quincenaStartDate: "2026-06-16",
    });

    expect(getQuincenaProgress("2026-07-31")).toEqual({
      quincenaDaysElapsed: 16,
      quincenaDaysTotal: 16,
      quincenaEndDate: "2026-07-31",
      quincenaNumber: 2,
      quincenaStartDate: "2026-07-16",
    });
  });
});

describe("formatQuincenaDateRange", () => {
  test("formats same-month quincena ranges in Spanish and English", () => {
    expect(formatQuincenaDateRange("2026-11-16", "2026-11-30", "es")).toBe("16–30 nov");
    expect(
      formatQuincenaDateRange("2026-11-16", "2026-11-30", "es", { includeYear: true })
    ).toBe("16–30 nov 2026");
    expect(
      formatQuincenaDateRange("2026-11-01", "2026-11-15", "es", { includeYear: true })
    ).toBe("1–15 nov 2026");
    expect(formatQuincenaDateRange("2026-11-16", "2026-11-30", "en")).toBe("16–30 Nov");
    expect(
      formatQuincenaDateRange("2026-11-16", "2026-11-30", "en", { includeYear: true })
    ).toBe("16–30 Nov 2026");
  });
});

describe("mexicoAnchoredDate", () => {
  test("anchors at local noon on Mexico's calendar date for the given instant", () => {
    const input = new Date("2026-06-30T23:30:00Z");
    const anchored = mexicoAnchoredDate(input);
    const anchoredDateString = `${anchored.getFullYear()}-${String(anchored.getMonth() + 1).padStart(2, "0")}-${String(anchored.getDate()).padStart(2, "0")}`;

    expect(anchored.getHours()).toBe(12);
    expect(anchoredDateString).toBe(toMexicoDateString(input));
  });
});

describe("toMexicoDateString", () => {
  test("uses the Mexico City calendar date at the midnight boundary", () => {
    expect(toMexicoDateString(new Date("2026-07-10T05:59:59.000Z"))).toBe("2026-07-09");
    expect(toMexicoDateString(new Date("2026-07-10T06:00:00.000Z"))).toBe("2026-07-10");
  });
});

describe("formatDateLabel", () => {
  test("uses the caller-provided localized empty-date label", () => {
    expect(formatDateLabel(undefined, "en", "Never")).toBe("Never");
    expect(formatDateLabel(undefined, "es", "Nunca")).toBe("Nunca");
  });
});
