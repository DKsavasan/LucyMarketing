import { must } from "@marketone/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseResults } from "@/lib/results-params.ts";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { backend, makeCampaign, today, type Made } from "./fixture.ts";

vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async () => undefined }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
const asked = vi.hoisted(() => ({ calls: [] as { vars: Record<string, string>; promptKey: string }[], breakOff: false }));
vi.mock("@/server/integrations.ts", () => ({
  integrationsFor: async () => ({ llm: { stream: async (o: { vars: Record<string, string>; promptKey: string }) => { asked.calls.push(o); return { textStream: (async function* () { yield "Meta brought "; if (asked.breakOff) throw new Error("secret vendor detail"); yield "48 leads."; })(), done: Promise.resolve() }; } } }),
}));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { askAboutResults } = await import("@/server/results/chat.ts");

describe.skipIf(!hasLocalDb)("asking about the results", () => {
  let c: Made;
  const ask = async (question: string) => {
    const [workspace, brand] = await Promise.all([admin.from("workspaces").select("*").eq("id", c.workspaceId).single().then(must), admin.from("brands").select("*").eq("id", c.brandId).single().then(must)]);
    const stream = await askAboutResults({ access: { user: { id: c.person.id, email: c.person.email }, workspace, brand, role: "owner" } as never, db: c.person.db, state: parseResults({ range: "last_7" }), question, history: [{ role: "user", text: "Hello" }, { role: "assistant", text: "Hi" }] });
    let text = "";
    for await (const part of stream) text += part;
    return text;
  };
  beforeAll(async () => { c = await makeCampaign({ label: "chat", platforms: ["meta"], daysLive: 5 }); await pullMetrics({ workspaceId: c.workspaceId, kind: "daily", since: today(), until: today() }); });
  afterAll(async () => { await removePeople(); });

  it("streams an answer and hands the model only the numbers on screen, under the names the prompt expects", async () => {
    expect(await ask("How is Meta doing?")).toBe("Meta brought 48 leads.");
    const { vars, promptKey } = asked.calls.at(-1)!;
    const prompt = must(await admin.from("prompt_templates").select("*").eq("key", promptKey).eq("active", true).limit(1).single()) as Record<string, unknown>;
    const wanted = new Set([...JSON.stringify(prompt).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!));
    expect(new Set(Object.keys(vars))).toEqual(wanted);
    expect(Object.values(vars).every((v) => v.length > 0)).toBe(true);
    expect(vars.view).toContain("Spend £50, Enquiries 16");
    expect(vars.history).toBe("Owner: Hello\nYou: Hi");
  });

  it("says so in plain words when the answer breaks off, without the reason", async () => {
    asked.breakOff = true;
    const text = await ask("And now?");
    expect(text.startsWith("Meta brought ")).toBe(true);
    expect(text).not.toContain("secret");
    expect(text.length).toBeGreaterThan(20);
  });
});
