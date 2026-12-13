import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "./support/session.ts";
import { admin, alsoRemove, anonymous, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";

/** `closed` turns on invite-only sign-up for this file alone: the setting itself is shared with everyone who uses this database. */
const site = vi.hoisted(() => ({ closed: false, admins: [] as string[] }));
vi.mock("@/env.ts", async (load) => { const real = await load<typeof import("@/env.ts")>(); return { ...real, serverEnv: () => ({ ...real.serverEnv(), ADMIN_EMAILS: site.admins }) }; });
vi.mock("@/server/db.ts", async (load) => {
  const real = await load<typeof import("@/server/db.ts")>();
  const shut = (r: { data: { open: boolean }[] | null }) => ({ ...r, data: r.data?.map((x) => ({ ...x, open: site.closed ? false : x.open })) ?? null });
  return { ...real, serviceDb: () => { const db = real.serviceDb(); return new Proxy(db, { get: (t, k) => { const v = Reflect.get(t, k) as unknown; return k !== "rpc" ? v : (name: string, args: object) => { const r = (v as (n: string, a: object) => PromiseLike<never>).call(t, name, args); return name === "check_signup" ? r.then(shut) : r; }; } }); } };
});
const reported = vi.hoisted(() => [] as unknown[]);
vi.mock("@/server/report.ts", () => ({ reportError: (e: unknown) => { reported.push(e); } }));

const { signIn, signUp, sendLink, joinWorkspace } = await import("@/app/(auth)/actions.ts");
const { GET: callback } = await import("@/app/auth/callback/route.ts");
const { createInvite, readInvite } = await import("@/server/invites.ts");
const { currentUser, WORKSPACE_COOKIE } = await import("@/server/access.ts");
const { INVITE_COOKIE, NEXT_COOKIE, openPassword, PASSWORD_COOKIE, sealPassword } = await import("@/server/auth.ts");
const { INVITE_GONE, INVITE_ONLY } = await import("@/lib/product.ts");
const { routes } = await import("@/lib/routes.ts");

const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const sql = (query: string): string => execFileSync("docker", ["exec", "-i", "supabase_db_marketone", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-AtX"], { input: query, encoding: "utf8" }).trim();
const fresh = (label: string) => `test-${label}-${randomUUID().slice(0, 8)}@example.com`;
const tokenOf = (link: string) => new URL(link).searchParams.get("invite")!;
const rolesOf = (email: string) => sql(`select m.workspace_id, m.role from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = '${email}' order by m.created_at`).split("\n").filter(Boolean).map((r) => r.split("|"));
/** The local auth server sends one email a second to an address. */
const pause = () => new Promise((r) => setTimeout(r, 1100));
const remove = async () => { const user = await currentUser(); if (user) alsoRemove(user.id); return user; };

const mailbox = "http://127.0.0.1:55324/api/v1";
async function mailTo(email: string, wait = 40): Promise<string | null> {
  for (let i = 0; i < wait; i++) {
    const { messages } = (await (await fetch(`${mailbox}/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const { HTML } = (await (await fetch(`${mailbox}/message/${messages[0].ID}`)).json()) as { HTML: string };
      await fetch(`${mailbox}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: messages.map((m) => m.ID) }) });
      return /href="([^"]+\/auth\/v1\/verify[^"]+)"/.exec(HTML)![1]!.replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}
/** Opens an emailed link the way a browser does, and says which page it ends on. */
async function follow(link: string): Promise<string> {
  const back = (await fetch(link, { redirect: "manual" })).headers.get("location")!;
  const to = new URL((await callback(new NextRequest(back))).headers.get("location")!);
  return to.pathname + to.search;
}

describe("a password kept for later", () => {
  it("only opens for the address it was chosen for, and not after a change", () => {
    const sealed = sealPassword("a@example.com", "a long password");
    expect(sealed).not.toContain("password");
    expect(openPassword(sealed, "A@example.com")).toBe("a long password");
    expect(openPassword(sealed, "b@example.com")).toBeNull();
    expect(openPassword(`${sealed.slice(0, -2)}xx`, "a@example.com")).toBeNull();
    expect(openPassword(undefined, "a@example.com")).toBeNull();
  });
});

describe.skipIf(!hasLocalDb)("sign-up by invite", () => {
  let host: Person;
  const address = `203.0.113.${Math.floor(Math.random() * 250)}-${randomUUID().slice(0, 6)}`;
  const invite = (email: string, role: "admin" | "editor" | "viewer" | null = "editor") => createInvite({ workspaceId: host.workspaceId, actorId: host.id, email, role }).then((r) => tokenOf(r.link));
  beforeAll(async () => { host = await makePerson("host"); });
  beforeEach(() => { browser.clear(); browser.headers({ "x-forwarded-for": address }); site.closed = true; site.admins = []; reported.length = 0; });
  afterAll(async () => {
    for (const mine of [`auth:ip:${address}%`, "auth:email:test-%", "join:%"]) await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", mine);
    sql("update public.signup_settings set allowed_emails = (select coalesce(array_agg(e), '{}') from unnest(allowed_emails) e where e not like 'test-%@example.com')");
    await removePeople();
  });

  it("turns away someone without an invite and says what to do", async () => {
    const email = fresh("stranger");
    expect(await signUp({}, form({ email, password: "long enough 1" }))).toEqual({ email, error: { message: INVITE_ONLY, field: "email" } });
    expect(await signUp({}, form({ email, password: "long enough 1", invite: "made-up" }))).toMatchObject({ error: { message: INVITE_GONE } });
    expect(INVITE_ONLY).toContain("Sign in instead");
    expect(await currentUser()).toBeNull();
  });

  it("answers the same for a link whether or not the address has an account, and sends one only to the person who has", async () => {
    const nobody = fresh("nobody");
    expect(await sendLink({}, form({ email: nobody }))).toEqual({ email: nobody, sent: "link" });
    expect(await sendLink({}, form({ email: host.email }))).toEqual({ email: host.email, sent: "link" });
    expect(await mailTo(host.email)).not.toBeNull();
    expect(await mailTo(nobody, 4)).toBeNull();
    expect(sql(`select count(*) from auth.users where email = '${nobody}'`)).toBe("0");
    expect(reported).toEqual([]);
  });

  it("makes the account for the invited address only, puts them in the workspace, and works once", async () => {
    const email = fresh("new"), token = await invite(email);
    expect(await readInvite(token)).toEqual({ email, workspace: "Test host", hasAccount: false });
    expect(await signUp({}, form({ email: fresh("other"), password: "long enough 1", invite: token }))).toMatchObject({ error: { message: INVITE_GONE } });
    expect(await browser.redirectOf(() => signUp({}, form({ email, password: "long enough 1", invite: token })))).toBe(routes.results);
    expect((await remove())?.email).toBe(email);
    expect(await rolesOf(email)).toEqual([[host.workspaceId, "editor"]]);
    expect(await readInvite(token)).toBeNull();
    browser.clear();
    expect(await signUp({}, form({ email, password: "long enough 2", invite: token }))).toMatchObject({ error: { message: INVITE_GONE } });
  });

  it("lets an invited person use an emailed link instead of a password", async () => {
    const email = fresh("link"), token = await invite(email, "viewer");
    expect(await sendLink({}, form({ email, invite: token }))).toEqual({ email, sent: "link" });
    expect(await follow((await mailTo(email))!)).toBe(routes.results);
    expect((await remove())?.email).toBe(email);
    expect(await rolesOf(email)).toEqual([[host.workspaceId, "viewer"]]);
  });

  it("asks someone who already has an account to accept, with a password, a link, or while signed in", async () => {
    const friend = await makePerson("friend"), place = async () => (await rolesOf(friend.email)).filter(([w]) => w === host.workspaceId);
    let token = await invite(friend.email);
    expect(await readInvite(token)).toMatchObject({ hasAccount: true });
    expect(await place()).toEqual([]);
    // With the invite alone nobody can set a new password on an account that exists
    expect((await signUp({}, form({ email: friend.email, password: "somebody else's", invite: token }))).error?.message).toContain("already an account");
    expect(await place()).toEqual([]);
    expect(await browser.redirectOf(() => signIn({}, form({ email: friend.email, password: friend.password, invite: token })))).toBe(routes.results);
    expect([await place(), browser.cookies.get(WORKSPACE_COOKIE)?.value]).toEqual([[[host.workspaceId, "editor"]], host.workspaceId]);

    const leave = () => admin.from("workspace_members").delete().eq("workspace_id", host.workspaceId).eq("user_id", friend.id);
    await leave();
    browser.clear();
    token = await invite(friend.email, "viewer");
    await sendLink({}, form({ email: friend.email, invite: token }));
    expect(browser.cookies.get(INVITE_COOKIE)?.value).toBe(token);
    expect(await follow((await mailTo(friend.email))!)).toBe(routes.results);
    expect([await place(), browser.cookies.get(INVITE_COOKIE)]).toEqual([[[host.workspaceId, "viewer"]], undefined]);

    await leave();
    token = await invite(friend.email, "admin");
    expect(await browser.redirectOf(() => joinWorkspace({}, form({ invite: token })))).toBe(routes.results);
    expect(await place()).toEqual([[host.workspaceId, "admin"]]);
    expect(await joinWorkspace({}, form({ invite: token }))).toEqual({ error: INVITE_GONE });
  });

  it("does not let another account use the invite", async () => {
    const friend = await makePerson("wanted"), thief = await makePerson("thief"), token = await invite(friend.email, "admin");
    await browser.signIn(thief);
    expect(await joinWorkspace({}, form({ invite: token }))).toEqual({ error: INVITE_GONE });
    expect(await browser.redirectOf(() => signIn({}, form({ email: thief.email, password: thief.password, invite: token })))).toBe(`${routes.signUp}?invite=${token}`);
    expect(await rolesOf(thief.email)).toEqual([[thief.workspaceId, "owner"]]);
    expect(await readInvite(token)).toMatchObject({ email: friend.email });
  });

  it("does not let an invite be made for a workspace by someone who is not its admin", async () => {
    const outsider = await makePerson("outsider");
    await expect(createInvite({ workspaceId: host.workspaceId, actorId: outsider.id, email: fresh("x"), role: "admin" })).rejects.toThrow("Only an owner or admin");
    await expect(createInvite({ workspaceId: host.workspaceId, actorId: host.id, email: host.email, role: "admin" })).rejects.toThrow("already in this workspace");
  });

  it("gives a listed address to the person who can read its email, never to whoever types it first", async () => {
    const boss = fresh("boss");
    site.admins = [boss];
    sql(`update public.signup_settings set allowed_emails = array_append(allowed_emails, '${boss}')`);
    // Straight to the auth server with the key every browser has
    const stranger = anonymous();
    expect((await stranger.auth.signUp({ email: boss, password: "a stranger's choice" })).error).not.toBeNull();
    expect((await stranger.auth.signUp({ email: boss, password: "a stranger's choice", options: { data: { ticket: "made-up" } } })).error).not.toBeNull();
    expect((await stranger.auth.signInWithOtp({ email: boss })).error).not.toBeNull();
    const token = await invite(boss, "viewer");
    expect((await stranger.auth.signUp({ email: boss, password: "a stranger's choice", options: { data: { invite: token } } })).error).not.toBeNull();

    // Through our own form: nobody is signed in, and the password does not work before the link is opened in this browser
    expect(await signUp({}, form({ email: boss, password: "a stranger's choice" }))).toEqual({ email: boss, sent: "confirm" });
    expect(await currentUser()).toBeNull();
    const theirs = (await mailTo(boss))!;
    expect((await stranger.auth.signInWithPassword({ email: boss, password: "a stranger's choice" })).error?.code).toBe("invalid_credentials");
    // The owner opens that email on their own computer: the stranger's browser never gets in
    browser.clear();
    expect(await follow(theirs)).toBe(`${routes.signIn}?problem=browser`);
    expect((await stranger.auth.signInWithPassword({ email: boss, password: "a stranger's choice" })).error?.code).toBe("invalid_credentials");

    await pause();
    // The owner signs up in one browser, and the password they chose works from then on
    expect(await signUp({}, form({ email: boss, password: "the owner's choice" }))).toEqual({ email: boss, sent: "confirm" });
    expect(await follow((await mailTo(boss))!)).toBe(routes.onboarding);
    expect((await remove())?.email).toBe(boss);
    expect([browser.cookies.get(PASSWORD_COOKIE), browser.cookies.get(NEXT_COOKIE)]).toEqual([undefined, undefined]);
    expect((await stranger.auth.signInWithPassword({ email: boss, password: "the owner's choice" })).error).toBeNull();
  });

  it("does not let an account move to a listed address", async () => {
    const wanted = fresh("listed"), person = await makePerson("mover");
    sql(`update public.signup_settings set allowed_emails = array_append(allowed_emails, '${wanted}')`);
    expect((await person.db.auth.updateUser({ email: wanted })).error).not.toBeNull();
    expect(sql(`select email || '|' || coalesce(email_change, '') from auth.users where id = '${person.id}'`)).toBe(`${person.email}|`);
  });

  it("signs out a new account that had no invite, should the database rule ever be missing", async () => {
    const email = fresh("slipped"), password = "long enough 1";
    const { data } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    alsoRemove(data.user!.id);
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const to = new URL((await callback(new NextRequest(`http://localhost:3200/auth/callback?type=magiclink&token_hash=${link.data.properties!.hashed_token}`))).headers.get("location")!);
    expect(to.pathname + to.search).toBe(`${routes.signIn}?problem=invite`);
    expect(await currentUser()).toBeNull();
  });
});
