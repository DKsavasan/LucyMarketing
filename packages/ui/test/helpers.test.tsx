import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Gallery, GALLERY_SECTIONS } from "../src/gallery.tsx";
import { cn, formatRange, money, niceTicks, number, percent, previousRange, resolvePreset } from "../src/index.ts";

describe("numbers", () => {
  it("writes money the same way everywhere", () => {
    expect(money(6.1)).toBe("$6.10");
    expect(money(8)).toBe("$8");
    expect(money(1164.45)).toBe("$1,164");
    expect(money(48200, "EUR", { compact: true })).toBe("€48.2K");
    expect(money(null)).toBe("–");
    expect(number(128400, { compact: true })).toBe("128.4K");
    expect(percent(0.0214)).toBe("2.1%");
    expect(percent(0.79)).toBe("79%");
  });
  it("picks round axis values that cover the data", () => {
    expect(niceTicks(18.3)).toEqual([0, 10, 20]);
    expect(niceTicks(13.4)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(0)).toEqual([0, 1]);
    for (const max of [0.004, 0.7, 3, 97, 1234, 5e6]) {
      const ticks = niceTicks(max);
      expect(ticks.at(-1)!).toBeGreaterThanOrEqual(max);
      expect(ticks.length).toBeLessThanOrEqual(5);
    }
  });
});

describe("dates", () => {
  it("resolves presets across month and year ends", () => {
    expect(resolvePreset("last_7", "2026-01-03")).toEqual({ preset: "last_7", from: "2025-12-28", to: "2026-01-03" });
    expect(resolvePreset("this_month", "2026-03-31")).toMatchObject({ from: "2026-03-01", to: "2026-03-31" });
    expect(previousRange({ from: "2026-03-01", to: "2026-03-07" })).toEqual({ from: "2026-02-22", to: "2026-02-28" });
  });
  it("writes ranges in words", () => {
    expect(formatRange({ from: "2026-06-03", to: "2026-06-12" })).toBe("Jun 3 to 12");
    expect(formatRange({ from: "2026-06-03", to: "2026-06-03" })).toBe("Jun 3, 2026");
  });
});

describe("class names", () => {
  it("lets later classes win, including the app's own radii and type styles", () => {
    expect(cn("rounded-control px-3", "rounded-panel px-5")).toBe("rounded-panel px-5");
    expect(cn("type-note text-sm", "type-heading")).toBe("type-heading");
    expect(cn("text-ink-2", "text-sm", "text-bad-ink")).toBe("text-sm text-bad-ink");
    expect(cn("shadow-lift", "shadow-float")).toBe("shadow-float");
  });
});

describe("server rendering", () => {
  it("renders every sheet and screen without a browser", () => {
    for (const section of GALLERY_SECTIONS) expect(renderToString(<Gallery section={section} />).length, section).toBeGreaterThan(500);
  });
});
