// Invites against the local database and its real auth server, with sign-ups open as they are locally.
// The closed mode is covered by invites.sql, inside a transaction, so other people's local work is never blocked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, alsoRemove, anonymous, hasLocalDb, makePerson, removePeople, type Person } from "#support";
import { createInvite, joinWithInvite, listInvites, mayStay, readInvite, refusedNewAccount, revokeInvite, signUpGate } from "@/server/invites.ts";

const address = (name: string) => `test-invite-${name}-${crypto.randomUUID().slice(0, 8)}@example.com`;
const tokenOf = (link: string) => new URL(link).searchParams.get("invite")!;

describe.skipIf(!hasLocalDb)("invites", () => {
  let boss: Person;
  const invite = (email: string, role?: "viewer") => createInvite({ workspaceId: boss.workspaceId, actorId: boss.id, email, role });
  const stateOf = async (email: string) => (await listInvites(boss.workspaceId)).find((i) => i.email === email)?.state;
  beforeAll(async () => { boss = await makePerson("invites"); });
  afterAll(removePeople);

  it("lets an invited person in once, without a confirmation email", async () => {
    const email = address("join");
    const token = tokenOf((await invite(email, "viewer")).link);
    expect(await readInvite(token)).toEqual({ email, workspace: "Test invites" });
    expect(await signUpGate(email, token)).toEqual({ allowed: true, invited: true, skipsEmail: true });
    expect((await signUpGate(address("other"), token)).invited).toBe(false);

    await joinWithInvite({ email, password: "a long password", token });
    const { data, error } = await anonymous().auth.signInWithPassword({ email, password: "a long password" });
    expect(error).toBeNull();
    alsoRemove(data.user!.id);
    expect(await stateOf(email)).toBe("used");
    expect(await readInvite(token)).toBeNull();
    const { data: places } = await admin.from("workspace_members").select("workspace_id, role").eq("user_id", data.user!.id);
    expect(places).toEqual([{ workspace_id: boss.workspaceId, role: "viewer" }]);
    expect(await mayStay(data.user!)).toBe(true);
    await expect(joinWithInvite({ email, password: "a long password", token })).rejects.toThrow(/invite-only/);
  });

  it("is used up by a plain sign-up that carries the token, and only by that", async () => {
    const email = address("plain");
    const token = tokenOf((await invite(email)).link);
    const without = await anonymous().auth.signUp({ email: address("stranger"), password: "a long password", options: { data: { invite: token } } });
    alsoRemove(without.data.user!.id);
    expect(await stateOf(email)).toBe("waiting");
    const { data } = await anonymous().auth.signUp({ email, password: "a long password", options: { data: { invite: token } } });
    alsoRemove(data.user!.id);
    expect(await stateOf(email)).toBe("used");
  });

  it("is used up by an emailed link that carries the token", async () => {
    const email = address("link");
    const token = tokenOf((await invite(email)).link);
    const { error } = await anonymous().auth.signInWithOtp({ email, options: { data: { invite: token } } });
    expect(error).toBeNull();
    const { data } = await admin.from("profiles").select("id").eq("email", email).single();
    alsoRemove(data!.id);
    expect(await stateOf(email)).toBe("used");
  });

  it("can be withdrawn, and says so plainly", async () => {
    const email = address("withdrawn");
    const token = tokenOf((await invite(email)).link);
    const row = (await listInvites(boss.workspaceId)).find((i) => i.email === email)!;
    expect(await revokeInvite(boss.workspaceId, row.id)).toBe(true);
    expect(await revokeInvite(boss.workspaceId, row.id)).toBe(false);
    expect((await signUpGate(email, token)).invited).toBe(false);
    await expect(joinWithInvite({ email, password: "a long password", token })).rejects.toThrow(/invite-only/);
    await expect(invite(boss.email)).rejects.toThrow(/already has an account/);
    await expect(createInvite({ workspaceId: crypto.randomUUID(), actorId: boss.id, email })).rejects.toThrow(/owner or admin/);
  });

  it("knows the auth server's refusal", () => {
    expect(refusedNewAccount(new URLSearchParams("error=server_error&error_description=Database+error+saving+new+user"))).toBe(true);
    expect(refusedNewAccount(new URLSearchParams("error=access_denied"))).toBe(false);
  });
});
