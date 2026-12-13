import { browser } from "../support/session.ts";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { must, ok } from "@marketone/core/db";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { makeCampaign, QUESTIONS_WIN, type MadeCampaign } from "./fixture.ts";

const act = await import("@/server/settings/actions.ts");
const { settingsScreen } = await import("@/server/settings/loaders.ts");
const { exportWorkspace } = await import("@/server/settings/export.ts");
const { isTimeZone, patchSettings } = await import("@/server/settings/store.ts");
const { WORKSPACE_COOKIE } = await import("@/server/access.ts");
const { acceptInvite } = await import("@/server/invites.ts");
const tokenIn = (r: Awaited<ReturnType<typeof act.invitePerson>>) => (r.ok ? new URL(r.data.link).searchParams.get("invite")! : "");

const join = async (workspaceId: string, person: Person, role: string) => { ok(await admin.from("workspace_members").insert({ workspace_id: workspaceId, user_id: person.id, role })); };
const roles = async (workspaceId: string) => Object.fromEntries(must(await admin.from("workspace_members").select("user_id, role").eq("workspace_id", workspaceId)).map((r) => [r.user_id, r.role]));
/** Signs in with one workspace open. */
const open = async (person: Person, workspaceId = person.workspaceId) => { await browser.signIn(person); browser.cookies.set(WORKSPACE_COOKIE, workspaceId); };

describe("time zones", () => {
  it("takes real ones, old names included, and nothing else", () => {
    for (const zone of ["Europe/London", "UTC", "Asia/Calcutta"]) expect(isTimeZone(zone), zone).toBe(true);
    for (const zone of ["Mars/Olympus", "", "+03:00", "Europe/London; drop"]) expect(isTimeZone(zone), zone).toBe(false);
  });
});

describe.skipIf(!hasLocalDb)("settings", () => {
  afterAll(removePeople);
  let owner: Person, boss: Person, writer: Person, stranger: Person, ws: string;
  beforeAll(async () => {
    [owner, boss, writer, stranger] = [await makePerson("owner"), await makePerson("boss"), await makePerson("writer"), await makePerson("stranger")];
    ws = owner.workspaceId;
    await join(ws, boss, "admin"); await join(ws, writer, "editor");
  });

  it("shows the workspace, its people and what each person may do", async () => {
    await open(owner);
    const s = await settingsScreen();
    expect(s).toMatchObject({ role: "owner", can: { manage: true, delete: true }, workspace: { id: ws, currency: "GBP", currencyLocked: false }, judge: { source: "simulated" } });
    expect(s.members.map((m) => [m.email, m.canRemove])).toEqual([[owner.email, false], [boss.email, true], [writer.email, true]]);
    expect(s.choices.currencies.some((c) => c.code === "EUR")).toBe(true);
    await open(writer, ws);
    expect(await settingsScreen()).toMatchObject({ role: "editor", can: { manage: false, delete: false, admin: false }, invites: [] });
  });

  it("keeps at least one owner, also when the owner is the one leaving", async () => {
    await open(owner);
    expect(await act.changeMemberRole({ userId: owner.id, role: "viewer" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("at least one owner") } });
    expect(await act.removeMember({ userId: owner.id })).toMatchObject({ ok: false });
    expect((await roles(ws))[owner.id]).toBe("owner");
  });

  it("keeps one owner when two of them leave at the same moment", async () => {
    const a = await makePerson("two-a"), b = await makePerson("two-b");
    await join(a.workspaceId, b, "owner");
    const { changeMember } = await import("@/server/settings/members.ts"), leave = (p: Person) => changeMember({ workspaceId: a.workspaceId, actorId: p.id, actorRole: "owner", userId: p.id, role: null });
    const ends = await Promise.allSettled([leave(a), leave(b)]);
    expect(ends.filter((e) => e.status === "fulfilled")).toHaveLength(1);
    expect(Object.values(await roles(a.workspaceId))).toEqual(["owner"]);
  });

  it("stops admins from touching owners, and editors from touching anyone but themselves", async () => {
    await open(boss, ws);
    expect(await act.changeMemberRole({ userId: boss.id, role: "owner" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("Only an owner") } });
    expect(await act.removeMember({ userId: owner.id })).toMatchObject({ ok: false });
    expect(await act.changeMemberRole({ userId: writer.id, role: "viewer" })).toMatchObject({ ok: true });
    expect(await act.changeMemberRole({ userId: writer.id, role: "editor" })).toMatchObject({ ok: true });
    expect(await act.deleteWorkspace({ confirm: "Test owner" })).toMatchObject({ ok: false });
    await open(writer, ws);
    expect(await act.removeMember({ userId: boss.id })).toMatchObject({ ok: false });
    expect(await act.saveCaps({ monthlyUsd: 9999, campaignUsd: null })).toMatchObject({ ok: false });
    expect(await act.invitePerson({ email: "someone@example.com", role: "admin" })).toMatchObject({ ok: false });
    expect(await roles(ws)).toEqual({ [owner.id]: "owner", [boss.id]: "admin", [writer.id]: "editor" });
  });

  it("invites people with a link, whether or not they have an account, and takes an invite back", async () => {
    await open(owner);
    const fresh = `test-new-${randomUUID().slice(0, 8)}@example.com`, sent = await act.invitePerson({ email: fresh.toUpperCase(), role: "viewer" });
    expect(sent).toMatchObject({ ok: true, data: { emailed: false, link: expect.stringContaining("http") } });
    // The link is a secret: it may not end up where other members can read it
    const token = sent.ok ? sent.data.link!.slice(-20) : "", notes = must(await admin.from("notifications").select("*").eq("workspace_id", ws)), log = must(await admin.from("audit_log").select("*").eq("workspace_id", ws));
    expect(JSON.stringify([notes, log])).not.toContain(token);
    const waiting = (await settingsScreen()).invites.find((i) => i.email === fresh)!;
    expect(waiting.state).toBe("waiting");
    expect(await act.withdrawInvite({ id: waiting.id })).toMatchObject({ ok: true });
    expect(await act.withdrawInvite({ id: waiting.id })).toMatchObject({ ok: false });

    const friend = await makePerson("friend");
    // An account for an address proves nothing about who holds it, so nobody is in before they open the link themselves
    const asked = await act.invitePerson({ email: friend.email, role: "viewer" });
    expect((await roles(ws))[friend.id]).toBeUndefined();
    expect(await acceptInvite(stranger.id, tokenIn(asked))).toBeNull();
    expect(await acceptInvite(friend.id, tokenIn(asked))).toBe(ws);
    expect((await roles(ws))[friend.id]).toBe("viewer");
    expect(await act.invitePerson({ email: friend.email, role: "admin" })).toMatchObject({ ok: false, error: { field: "email" } });
    await open(friend, ws);
    expect(await act.removeMember({ userId: friend.id })).toMatchObject({ ok: true, data: { left: true } });
    expect((await roles(ws))[friend.id]).toBeUndefined();
  });

  it("only opens a workspace the person belongs to", async () => {
    await open(owner);
    expect(await act.switchWorkspace({ workspaceId: stranger.workspaceId })).toMatchObject({ ok: false });
    await open(writer);
    expect(await act.switchWorkspace({ workspaceId: ws })).toMatchObject({ ok: true });
    expect((await settingsScreen()).workspace.id).toBe(ws);
  });

  it("saves limits and messages without losing other settings", async () => {
    await open(owner);
    await patchSettings(ws, { country: "GB" });
    expect(await act.saveCaps({ monthlyUsd: 99_000, campaignUsd: null })).toMatchObject({ ok: false, error: { field: "monthlyUsd", message: expect.stringContaining("The most a workspace can spend here") } });
    expect(await act.saveCaps({ monthlyUsd: 40, campaignUsd: 60 })).toMatchObject({ ok: false, error: { field: "campaignUsd" } });
    expect(await act.saveCaps({ monthlyUsd: 40, campaignUsd: 12.5 })).toMatchObject({ ok: true });
    expect(await act.savePreferences({ digestEmail: false })).toMatchObject({ ok: true, data: { preferences: { weeklyDigest: true, digestEmail: false, alertEmail: true } } });
    expect(await act.saveAutopilot({ enabled: true, canPauseAds: false, canMoveBudget: false, maxDailyMovePerPlatform: 50 })).toMatchObject({ ok: false });
    expect(await act.saveAutopilot({ enabled: true, canPauseAds: true, canMoveBudget: false, maxDailyMovePerPlatform: 25 })).toMatchObject({ ok: true });
    const s = await settingsScreen();
    expect(s).toMatchObject({ caps: { monthlyUsd: 40, campaignUsd: 12.5 }, autopilot: { enabled: true, maxDailyMovePerPlatform: 25 }, preferences: { digestEmail: false } });
    expect(must(await admin.from("workspaces").select("settings").eq("id", ws).single()).settings).toMatchObject({ country: "GB", campaignGenerationCapUsd: 12.5 });
    expect(await act.saveCaps({ monthlyUsd: 40, campaignUsd: null })).toMatchObject({ ok: true });
    expect((await settingsScreen()).caps.campaignUsd).toBeNull();
  });

  it("changes the currency only while there are no results", async () => {
    const m = await makeCampaign({ label: "currency", ads: QUESTIONS_WIN, days: 2 });
    await open(m.person);
    expect(await act.saveWorkspace({ name: "Harbour", currency: "XXX", timezone: "Europe/Paris" })).toMatchObject({ ok: false, error: { field: "currency" } });
    expect(await act.saveWorkspace({ name: "Harbour", currency: "eur", timezone: "Europe/Nowhere" })).toMatchObject({ ok: false, error: { field: "timezone" } });
    expect(await act.saveWorkspace({ name: " Harbour ", currency: "eur", timezone: "Europe/Paris" })).toEqual({ ok: true, data: { name: "Harbour", currency: "EUR", timezone: "Europe/Paris" } });
  });

  it("bans a phrase once, and never removes one that belongs to someone else", async () => {
    await open(writer, ws);
    expect(await act.addBannedPhrase({ phrase: "Best In Class" })).toMatchObject({ ok: true, data: { phrase: "best in class" } });
    expect(await act.addBannedPhrase({ phrase: "best in class" })).toMatchObject({ ok: false, error: { field: "phrase" } });
    const theirs = must(await admin.from("banned_phrases").insert({ workspace_id: stranger.workspaceId, phrase: "theirs", kind: "phrase", scope: "generic" }).select("id").single()).id, shared = must(await admin.from("banned_phrases").select("id").is("workspace_id", null).limit(1))[0]!.id;
    for (const id of [theirs, shared]) expect(await act.removeBannedPhrase({ id })).toMatchObject({ ok: false });
    expect(must(await admin.from("banned_phrases").select("id").in("id", [theirs, shared]))).toHaveLength(2);
  });

  it("exports the workspace's own data without secrets, and only for owners and admins", async () => {
    await open(writer, ws);
    expect((await exportWorkspace()).status).not.toBe(200);
    const m = await makeCampaign({ label: "export", ads: QUESTIONS_WIN, days: 2 });
    ok(await admin.from("ad_connections").insert({ workspace_id: m.workspaceId, platform: "meta", mode: "demo", status: "connected", account_name: "Test account", external_account_id: "demo-export", currency: "GBP", timezone: "Europe/London" }));
    await open(m.person);
    const file = await exportWorkspace(), text = await file.text(), data = JSON.parse(text);
    expect(file.headers.get("content-disposition")).toContain("test-export");
    expect(data.workspace.currency).toBe("GBP");
    expect(data.ads).toHaveLength(QUESTIONS_WIN.length);
    expect(Object.keys(data)).not.toContain("ad_connections");
    for (const word of ["vault_secret_id", "token_hash", "embedding", "sim_ads", "demo_settings"]) expect(text, word).not.toContain(word);
  });
});

describe.skipIf(!hasLocalDb)("results from Brox", () => {
  afterAll(removePeople);
  let m: MadeCampaign, other: MadeCampaign;
  const file = (rows: [string, number][]) => `ad_id,stop,relevance,trust,intent,understood_correctly\n${rows.map(([id, n]) => `${id},${n},${n},${n},${n},90%`).join("\n")}`;
  const scores = async () => must(await admin.from("judge_scores").select("ad_id, rank, score, adapter").eq("campaign_id", m.campaignId).order("rank"));
  beforeAll(async () => { m = await makeCampaign({ label: "brox", ads: QUESTIONS_WIN, days: 2 }); other = await makeCampaign({ label: "brox-other", ads: QUESTIONS_WIN, days: 2 }); await open(m.person); });

  it("gives out a sheet with the ids the file has to use", async () => {
    const sheet = await act.downloadBroxSheet({ campaignId: m.campaignId });
    expect(sheet).toMatchObject({ ok: true, data: { name: expect.stringMatching(/\.csv$/) } });
    if (sheet.ok) for (const id of m.ads) expect(sheet.data.csv).toContain(id);
    expect(await act.downloadBroxSheet({ campaignId: other.campaignId })).toMatchObject({ ok: false });
  });

  it("refuses a file about other ads, a file it cannot read, and another workspace's campaign", async () => {
    expect(await act.importBroxResults({ campaignId: m.campaignId, text: file(other.ads.slice(0, 2).map((id) => [id, 4])) })).toMatchObject({ ok: false, error: { field: "file" } });
    const bad = await act.importBroxResults({ campaignId: m.campaignId, text: "hello there" });
    expect(bad.ok).toBe(false);
    expect(await act.importBroxResults({ campaignId: other.campaignId, text: file([[other.ads[0]!, 4]]) })).toMatchObject({ ok: false, error: { field: "campaignId" } });
    expect(await scores()).toEqual([]);
  });

  it("saves scores by id or name, says what it could not match, and changes nothing the second time", async () => {
    const text = file([[m.ads[0]!, 3], [m.ads[1]!, 5], ["Ad 3", 4], ["nobody", 2]]);
    for (let n = 0; n < 2; n++) expect(await act.importBroxResults({ campaignId: m.campaignId, text })).toMatchObject({ ok: true, data: { studies: 1, matched: 3, unmatched: ["nobody"] } });
    expect((await scores()).map((s) => [s.ad_id, s.rank, s.adapter])).toEqual([[m.ads[1], 1, "brox_demo_import"], [m.ads[2], 2, "brox_demo_import"], [m.ads[0], 3, "brox_demo_import"]]);
    expect(must(await admin.from("memory_outbox").select("id").eq("workspace_id", m.workspaceId).eq("kind", "brox_run"))).toHaveLength(1);
    expect((await settingsScreen()).judge.imports).toMatchObject([{ items: 3 }]);
  });
});

describe.skipIf(!hasLocalDb)("deleting a workspace", () => {
  afterAll(removePeople);
  it("needs the exact name, refuses while real ads run, and then removes everything", async () => {
    const m = await makeCampaign({ label: "gone", ads: QUESTIONS_WIN, days: 2 }), keep = await makeCampaign({ label: "kept", ads: QUESTIONS_WIN, days: 2 });
    const path = `${m.workspaceId}/test/${randomUUID()}.csv`, name = must(await admin.from("workspaces").select("name").eq("id", m.workspaceId).single()).name;
    const up = await admin.storage.from("media").upload(path, new Blob(["a,b"], { type: "text/csv" }), { contentType: "text/csv" });
    expect(up.error).toBeNull();
    ok(await admin.from("integration_cache").insert({ key: `replay:${m.workspaceId}:llm:test`, vendor: "llm", response: {} }));
    await open(m.person);
    expect(await act.deleteWorkspace({ confirm: name.toLowerCase() })).toMatchObject({ ok: false, error: { field: "confirm" } });
    const account = must(await admin.from("ad_connections").insert({ workspace_id: m.workspaceId, platform: "meta", mode: "demo", status: "connected", account_name: "Test account", external_account_id: "demo-gone", currency: "GBP", timezone: "Europe/London" }).select("id").single());
    const entity = { id: randomUUID(), workspace_id: m.workspaceId, campaign_id: m.campaignId, connection_id: account.id, platform: "meta", level: "campaign", external_id: `x-${randomUUID()}`, is_demo: false, plain_status: "live" };
    ok(await admin.from("platform_entities").insert(entity as never));
    expect(await act.deleteWorkspace({ confirm: name })).toMatchObject({ ok: false, error: { message: expect.stringContaining("real ad account") } });
    ok(await admin.from("platform_entities").update({ plain_status: "ended" }).eq("id", entity.id));
    expect(await act.deleteWorkspace({ confirm: name })).toMatchObject({ ok: true });
    expect(must(await admin.from("workspaces").select("id").in("id", [m.workspaceId, keep.workspaceId]))).toEqual([{ id: keep.workspaceId }]);
    expect(must(await admin.from("ads").select("id").eq("workspace_id", m.workspaceId))).toEqual([]);
    expect((await admin.storage.from("media").list(`${m.workspaceId}/test`)).data).toEqual([]);
    expect(must(await admin.from("integration_cache").select("key").like("key", `replay:${m.workspaceId}:%`))).toEqual([]);
    expect(must(await admin.from("ads").select("id").eq("workspace_id", keep.workspaceId))).toHaveLength(QUESTIONS_WIN.length);
  });
});
