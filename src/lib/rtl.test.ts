import { describe, expect, it } from "vitest";

import { formatDate } from "./rtl";

// 2 December 2026 is a Wednesday, 11 Azar 1405.
const day = new Date(2026, 11, 2, 12);

describe("formatDate", () => {
  it("English keeps the locale's own order", () => {
    expect(formatDate(day, { lang: "en", weekday: true })).toBe("Wednesday, December 2, 2026");
    expect(formatDate(day, { lang: "en" })).toBe("December 2, 2026");
  });

  it("Persian reads weekday، day month year with Persian digits", () => {
    expect(formatDate(day, { lang: "fa", weekday: true })).toBe("چهارشنبه، ۱۱ آذر ۱۴۰۵");
    expect(formatDate(day, { lang: "fa" })).toBe("۱۱ آذر ۱۴۰۵");
  });

  it("Arabic uses the Arabic comma and Arabic-Indic digits", () => {
    expect(formatDate(day, { lang: "ar", weekday: true })).toBe("الأربعاء، ٢ ديسمبر ٢٠٢٦");
    expect(formatDate(day, { lang: "ar" })).toBe("٢ ديسمبر ٢٠٢٦");
  });

  it("never shows a Latin comma in Persian or Arabic", () => {
    for (const lang of ["fa", "ar"]) expect(formatDate(day, { lang, weekday: true })).not.toContain(",");
  });
});
