import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { IntegrationError } from "@marketone/integrations";
import { browser } from "./support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

const reported: unknown[] = [];
vi.mock("@/server/report.ts", () => ({ reportError: (e: unknown) => { reported.push(e); } }));

describe.skipIf(!hasLocalDb)("the action wrapper", () => {
  let person: Person;
  let action: typeof import("@/server/action.ts").action;
  let UserError: typeof import("@/server/action.ts").UserError;
  const Input = z.object({ name: z.string().min(2, "Give it a name."), accessToken: z.string().optional() });
  beforeAll(async () => {
    ({ action, UserError } = await import("@/server/action.ts"));
    person = await makePerson("action");
    await browser.signIn(person);
  });
  afterAll(async () => {
    await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", "action:test.%");
    await removePeople();
  });
  const setRole = (role: string) => admin.from("workspace_members").update({ role }).eq("user_id", person.id);
  const log = async (name: string) => (await admin.from("audit_log").select("*").eq("workspace_id", person.workspaceId).eq("action", name)).data!;

  it("runs with the person's workspace and keeps a record without secrets", async () => {
    const name = "test.save";
    const save = action({ name, input: Input }, async (input, { workspace, user, role }) => ({ said: input.name, workspace: workspace.id, user: user.id, role }));
    expect(await save({ name: "Spring", accessToken: "very-secret-value" })).toEqual({ ok: true, data: { said: "Spring", workspace: person.workspaceId, user: person.id, role: "owner" } });
    const rows = await log(name);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_id).toBe(person.id);
    expect(JSON.stringify(rows[0]!.detail)).toContain("Spring");
    expect(JSON.stringify(rows[0]!.detail)).not.toContain("very-secret-value");
  });

  it("names the field that is wrong and does not run", async () => {
    const run = vi.fn(async () => 1);
    expect(await action({ name: "test.input", input: Input }, run)({ name: "x" })).toEqual({ ok: false, error: { message: "Give it a name.", field: "name" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses someone whose role is too low, and lets a viewer do what is meant for viewers", async () => {
    await setRole("viewer");
    const run = vi.fn(async () => 1);
    const refused = await action({ name: "test.role", input: Input }, run)({ name: "Spring" });
    expect(refused).toMatchObject({ ok: false, error: { message: expect.stringContaining("editor access") } });
    expect(run).not.toHaveBeenCalled();
    expect(await action({ name: "test.viewer", input: Input, minRole: "viewer", audit: false }, run)({ name: "Spring" })).toEqual({ ok: true, data: 1 });
    expect(await log("test.viewer")).toEqual([]);
    await setRole("owner");
  });

  it("shows messages written for people, and hides everything else", async () => {
    const failing = (e: unknown) => action({ name: "test.fail", input: Input }, async () => { throw e; })({ name: "Spring" });
    expect(await failing(new UserError("That name is taken.", "name"))).toEqual({ ok: false, error: { message: "That name is taken.", field: "name" } });
    const vendor = new IntegrationError({ vendor: "fal", kind: "quota", message: "raw vendor text", plain: "Image credit has run out.", retryable: false });
    expect(await failing(vendor)).toEqual({ ok: false, error: { message: "Image credit has run out." } });
    expect(reported).toHaveLength(0);
    const hidden = await failing(new Error("password=hunter2 at 10.0.0.1"));
    expect(hidden).toEqual({ ok: false, error: { message: "Something went wrong on our side. Please try again." } });
    expect(reported).toHaveLength(1);
    expect(await log("test.fail")).toEqual([]);
  });

  it("lets redirects through and still keeps the record", async () => {
    expect(await browser.redirectOf(() => action({ name: "test.go", input: Input }, async () => redirect("/ads"))({ name: "Spring" }))).toBe("/ads");
    expect(await log("test.go")).toHaveLength(1);
  });

  it("limits how often one person can do it", async () => {
    const limited = action({ name: `test.limit.${randomUUID()}`, input: Input, limit: { max: 2, seconds: 60 } }, async () => 1);
    const results = [await limited({ name: "ab" }), await limited({ name: "ab" }), await limited({ name: "ab" })];
    expect(results.map((r) => r.ok)).toEqual([true, true, false]);
    expect(results[2]).toMatchObject({ error: { message: expect.stringMatching(/Try again in \d+ (second|minute)s?\./) } });
  });

  it("never finds another workspace's campaign or ad, and sends signed-out people to sign in", async () => {
    const { requireAd, requireCampaign } = await import("@/server/access.ts");
    const other = await makePerson("other");
    const brand = (await admin.from("brands").insert({ workspace_id: other.workspaceId, name: "Other" }).select("id").single()).data!;
    const goal = (await admin.from("goals").select("key").limit(1).single()).data!.key;
    const campaign = (await admin.from("campaigns").insert({ workspace_id: other.workspaceId, brand_id: brand.id, name: "Other", goal }).select("id").single()).data!;
    const notFound = { digest: expect.stringContaining("404") };
    await expect(requireCampaign(campaign.id)).rejects.toMatchObject(notFound);
    await expect(requireCampaign("not-an-id")).rejects.toMatchObject(notFound);
    await expect(requireAd(randomUUID())).rejects.toMatchObject(notFound);
    browser.cookies.set("mo_workspace", other.workspaceId);
    const { requireWorkspace } = await import("@/server/access.ts");
    expect((await requireWorkspace()).workspace.id).toBe(person.workspaceId);
    browser.clear();
    expect(await browser.redirectOf(() => requireWorkspace())).toBe("/signin");
  });
});
