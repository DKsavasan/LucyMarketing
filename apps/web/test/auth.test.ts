import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { browser } from "./support/session.ts";
import { admin, alsoRemove, hasLocalDb, makePerson, removePeople } from "./support/db.ts";
import { encodeLocale, LOCALE_COOKIE } from "@/lib/locale.ts";
import { routes } from "@/lib/routes.ts";

const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
// The settings on this computer can hold the live address, and a test must never reach that
const set = process.env.NEXT_PUBLIC_APP_URL ?? "", base = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::|\/|$)/.test(set) ? set : "http://localhost:3200";

describe.skipIf(!hasLocalDb)("signing up, in and out on the local auth server", () => {
  const address = `203.0.113.${Math.floor(Math.random() * 250)}-${randomUUID().slice(0, 6)}`;
  beforeEach(() => { browser.clear(); browser.headers({ "x-forwarded-for": address }); });
  afterAll(async () => {
    for (const mine of [`auth:ip:${address}%`, "auth:email:test-%", "auth:email:nobody-%"]) await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", mine);
    await removePeople();
  });

  it("signs a new person up, makes their workspace from the browser's locale, signs them out and in again", async () => {
    const { signIn, signUp } = await import("@/app/(auth)/actions.ts");
    const { currentUser, requireWorkspace } = await import("@/server/access.ts");
    const email = `test-auth-${randomUUID().slice(0, 8)}@example.com`;
    const password = `pw-${randomUUID()}`;
    expect(await currentUser()).toBeNull();

    expect(await browser.redirectOf(() => signUp({}, form({ email, password })))).toBe(routes.onboarding);
    const user = await currentUser();
    expect(user?.email).toBe(email);
    alsoRemove(user!.id);

    browser.cookies.set(LOCALE_COOKIE, encodeLocale({ timeZone: "Asia/Tokyo", language: "ja-JP" }));
    const access = await requireWorkspace();
    expect(access).toMatchObject({ role: "owner", brand: null, workspace: { currency: "JPY", timezone: "Asia/Tokyo" } });
    expect((await requireWorkspace()).workspace.id).toBe(access.workspace.id);

    const { POST } = await import("@/app/auth/signout/route.ts");
    const out = await POST(new NextRequest(`${base}/auth/signout`, { method: "POST" }));
    expect([out.status, new URL(out.headers.get("location")!).pathname]).toEqual([303, routes.signIn]);
    expect(await currentUser()).toBeNull();

    expect(await browser.redirectOf(() => signIn({}, form({ email, password, next: "/campaigns" })))).toBe("/campaigns");
    expect((await currentUser())?.id).toBe(user!.id);
  });

  it("says what is wrong without naming which part of a sign-in failed", async () => {
    const { signIn, signUp } = await import("@/app/(auth)/actions.ts");
    const person = await makePerson("auth");
    const wrong = await signIn({}, form({ email: person.email, password: "not-the-password" }));
    const nobody = await signIn({}, form({ email: `nobody-${randomUUID()}@example.com`, password: "not-the-password" }));
    expect(wrong.error).toEqual(nobody.error);
    expect(wrong.error?.message).toContain("do not match");
    expect((await signUp({}, form({ email: "nope", password: "long enough" }))).error?.field).toBe("email");
    expect((await signUp({}, form({ email: "a@example.com", password: "short" }))).error).toMatchObject({ field: "password" });
    expect((await signUp({}, form({ email: person.email, password: "long enough 1" }))).error?.field).toBe("email");
  });

  it("never sends someone to another site after signing in", async () => {
    const { signIn } = await import("@/app/(auth)/actions.ts");
    const person = await makePerson("next");
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/signin"]) {
      expect(await browser.redirectOf(() => signIn({}, form({ ...person, db: "", next } as never))), next).toBe(routes.results);
    }
  });

  it("stops after too many tries for one email", async () => {
    const { signIn } = await import("@/app/(auth)/actions.ts");
    const email = `test-limit-${randomUUID()}@example.com`;
    let last = "";
    for (let i = 0; i < 13; i++) last = (await signIn({}, form({ email, password: "x" }))).error?.message ?? "";
    expect(last).toContain("Too many tries");
  });

  it("turns an emailed link into a session once, and sends a bad one back to sign in", async () => {
    const { GET } = await import("@/app/auth/callback/route.ts");
    const { currentUser } = await import("@/server/access.ts");
    const { NEXT_COOKIE } = await import("@/server/auth.ts");
    const person = await makePerson("link");
    const { data } = await admin.auth.admin.generateLink({ type: "magiclink", email: person.email });
    const link = `${base}/auth/callback?type=magiclink&token_hash=${data.properties!.hashed_token}`;
    const path = async (url: string) => { const u = new URL((await GET(new NextRequest(url))).headers.get("location")!); return u.pathname + u.search; };
    browser.cookies.set(NEXT_COOKIE, "/ads");
    expect(await path(link)).toBe("/ads");
    expect((await currentUser())?.id).toBe(person.id);
    browser.clear();
    expect(await path(link)).toBe(`${routes.signIn}?problem=link`);
    // A code that this browser never asked for: somebody opened the link on another device
    expect(await path(`${base}/auth/callback?code=made-up`)).toBe(`${routes.signIn}?problem=browser`);
    expect(await path(`${base}/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`)).toBe(`${routes.signIn}?problem=link`);
    expect(await path(`${base}/auth/callback?error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user`)).toBe(`${routes.signIn}?problem=invite`);
    expect(await currentUser()).toBeNull();
  });

  it("signs someone in from the link in the email itself", async () => {
    const { sendLink } = await import("@/app/(auth)/actions.ts");
    const { GET } = await import("@/app/auth/callback/route.ts");
    const { currentUser } = await import("@/server/access.ts");
    const person = await makePerson("mail");
    expect((await sendLink({}, form({ email: person.email, next: "/brand" }))).sent).toBe("link");
    // The local stack keeps every email in a mailbox instead of sending it
    const mailbox = "http://127.0.0.1:55324/api/v1";
    let id: string | undefined;
    for (let i = 0; i < 40 && !id; i++) {
      id = ((await (await fetch(`${mailbox}/search?query=${encodeURIComponent(`to:${person.email}`)}`)).json()) as { messages: { ID: string }[] }).messages[0]?.ID;
      if (!id) await new Promise((r) => setTimeout(r, 250));
    }
    const { HTML } = (await (await fetch(`${mailbox}/message/${id}`)).json()) as { HTML: string };
    const link = /href="([^"]+\/auth\/v1\/verify[^"]+)"/.exec(HTML)![1]!.replaceAll("&amp;", "&");
    const back = (await fetch(link, { redirect: "manual" })).headers.get("location")!;
    expect(back).toMatch(/^http:\/\/localhost:3200\/auth\/callback\?code=/);
    const response = await GET(new NextRequest(back));
    expect(new URL(response.headers.get("location")!).pathname).toBe("/brand");
    expect((await currentUser())?.id).toBe(person.id);
    await fetch(`${mailbox}/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: [id] }) });
  });

  it("sends a link without saying whether the account exists, and shows Google only when it is on", async () => {
    const { sendLink } = await import("@/app/(auth)/actions.ts");
    const person = await makePerson("otp");
    expect(await sendLink({}, form({ email: person.email, next: "/ads" }))).toEqual({ email: person.email, sent: "link" });
    const { googleEnabled } = await import("@/server/auth.ts");
    expect(await googleEnabled()).toBe(false);
  });
});
