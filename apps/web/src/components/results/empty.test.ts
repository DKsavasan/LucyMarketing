import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ResultsView } from "@/server/results/types.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }), usePathname: () => "/results", useSearchParams: () => new URLSearchParams() }));
vi.mock("./ahead.tsx", () => ({ Ahead: () => "Days ahead" }));
vi.mock("./wider.tsx", () => ({ WiderDates: () => null }));
const { NoNumbers } = await import("./empty.tsx");

const ahead = {} as NonNullable<Parameters<typeof NoNumbers>[0]["ahead"]>;
/** The ads still say live, also after the campaign above them was switched off. */
const page = (o: Partial<ResultsView> = {}) => renderToStaticMarkup(createElement(NoNumbers, { ahead, view: { level: "campaign", range: { since: "2026-12-07", until: "2026-12-13" }, platforms: [{ platform: "tiktok", name: "TikTok", status: "live" }], startsOn: null, ended: false, paused: false, ...o } as unknown as ResultsView }));


describe("a campaign without numbers yet", () => {
  it("is live while it runs", () => { const html = page(); expect(html).toContain("Your ads are live."); expect(html).toContain("Days ahead"); });
  it("never says live once it has ended or is paused", () => {
    const over = page({ ended: true }), off = page({ paused: true });
    expect(over).toContain("This campaign has ended."); expect(over).toContain("Ended"); expect(off).toContain("This campaign is paused."); expect(off).toContain("Paused");
    for (const html of [over, off]) { expect(html).not.toMatch(/\blive\b/i); expect(html).not.toContain("Days ahead"); }
    expect(page({ ended: true, level: "workspace" })).toContain("Your campaigns have ended.");
  });
});
