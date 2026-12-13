import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { must } from "@/server/db.ts";
import { freeStoppedScans } from "@/server/brand/refresh.ts";
import { brandView } from "@/server/brand/view.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

describe.skipIf(!hasLocalDb)("a scan whose job went away with its server", () => {
  let me: Person;
  beforeAll(async () => { me = await makePerson("brand-stopped"); });
  afterAll(() => removeAll(me?.workspaceId));
  const scanning = async (o: { started: number; lastNews: number; card?: { name: string; oneLiner: string } }) => {
    const brand = must(await admin.from("brands").insert({ workspace_id: me.workspaceId, url: "https://kestrel-bottles.com", status: "scanning", updated_at: ago(o.started), ...(o.card && { card: o.card }) }).select("*").single());
    must(await admin.from("progress_events").insert({ workspace_id: me.workspaceId, subject_type: "brand", subject_id: brand.id, step: "photos", label: "Saving your photos", status: "running", created_at: ago(o.lastNews) }).select("id"));
    return brand;
  };
  const statusOf = async (id: string) => must(await admin.from("brands").select("status, scan_error").eq("id", id).single());

  it("stops waiting when the page is opened, and says so", async () => {
    const view = await brandView(await scanning({ started: 40, lastNews: 25 }));
    expect(view).toMatchObject({ status: "failed", reason: "This stopped halfway, so some lines may be missing." });
  });
  it("keeps the card that was already written", async () => {
    const brand = await scanning({ started: 40, lastNews: 25, card: { name: "Kestrel", oneLiner: "Steel bottles that keep tea hot all day." } });
    expect(await freeStoppedScans({ brandId: brand.id })).toEqual([brand.id]);
    expect((await statusOf(brand.id)).status).toBe("partial");
  });
  it("leaves a scan alone that started just now or still has news", async () => {
    const fresh = await scanning({ started: 1, lastNews: 25 }), busy = await scanning({ started: 40, lastNews: 2 });
    expect((await brandView(fresh)).status).toBe("scanning");
    expect((await brandView(busy)).status).toBe("scanning");
    expect(await freeStoppedScans({ brandId: busy.id })).toEqual([]);
  });
});
