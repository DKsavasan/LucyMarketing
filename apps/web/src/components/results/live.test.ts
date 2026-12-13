import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/realtime.ts", () => ({ useRealtimeRows: () => ({ rows: [] }) }));
vi.mock("@/lib/supabase-browser.ts", () => ({ browserDb: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
const { campaignMoved, isBehind } = await import("./live.tsx");

describe("a results page that was drawn while the budget was being changed", () => {
  const now = (status: string, total: unknown) => [{ id: "c", status, total_budget: total as number }];
  it("is behind when the saved budget or state is another one", () => {
    expect(campaignMoved([{ id: "c", status: "live", total: 1200 }], now("live", 1300))).toBe(true);
    expect(campaignMoved([{ id: "c", status: "live", total: 1200 }], now("live", "1300.00"))).toBe(true);
    expect(campaignMoved([{ id: "c", status: "live" }], now("paused", 1200))).toBe(true);
  });
  it("is up to date otherwise, also for budgets it does not show and campaigns it was not told about", () => {
    expect(campaignMoved([{ id: "c", status: "live", total: 1200 }], now("live", "1200.00"))).toBe(false);
    expect(campaignMoved([{ id: "c", status: "live" }], now("live", 900))).toBe(false);
    expect(campaignMoved([{ id: "old", status: "live", total: 5 }], now("live", 900))).toBe(false);
  });
});

describe("a results page that was opened while a change was running", () => {
  it("is behind once that change has finished", () => {
    expect(isBehind([{ id: "a", status: "applying" }], [{ id: "a", status: "applied" }])).toBe(true);
    expect(isBehind([{ id: "a", status: "applied" }], [{ id: "a", status: "undone" }])).toBe(true);
  });
  it("is up to date while nothing it shows has moved", () => {
    expect(isBehind([{ id: "a", status: "applying" }], [{ id: "a", status: "applying" }, { id: "b", status: "applied" }])).toBe(false);
    expect(isBehind([{ id: "old", status: "applied" }], [])).toBe(false);
  });
});
