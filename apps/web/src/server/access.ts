import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Row } from "@marketone/core/db";
import { serverEnv } from "@/env.ts";
import { routes } from "@/lib/routes.ts";
import type { Role, WorkspaceAccess } from "./contract.ts";
import { must, ok, serviceDb, userDb } from "./db.ts";
import { AccessError } from "./errors.ts";
import { createFirstWorkspace } from "./first-workspace.ts";

export const WORKSPACE_COOKIE = "mo_workspace";
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Null when signed out. The session token's signature is checked, not just read from the cookie. */
export const currentUser = cache(async (): Promise<{ id: string; email: string } | null> => {
  const { data, error } = await (await userDb()).auth.getClaims();
  if (error || !data?.claims.sub) return null;
  return { id: data.claims.sub, email: typeof data.claims.email === "string" ? data.claims.email : "" };
});

export async function requireUser(): Promise<{ id: string; email: string }> {
  return (await currentUser()) ?? redirect(routes.signIn);
}

const loadAccess = cache(async (): Promise<WorkspaceAccess> => {
  const user = await requireUser();
  const read = async () => must(await serviceDb().from("workspace_members").select("role, workspaces (*)").eq("user_id", user.id).order("created_at"));
  let memberships = await read();
  if (memberships.length === 0) {
    await createFirstWorkspace(user.id);
    memberships = await read();
  }
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const chosen = memberships.find((m) => m.workspaces.id === wanted) ?? memberships[0];
  if (!chosen) throw new Error("No workspace for this user");
  const brand = ok(await serviceDb().from("brands").select("*").eq("workspace_id", chosen.workspaces.id).order("created_at", { ascending: false }).limit(1).maybeSingle());
  return { user, workspace: chosen.workspaces, role: chosen.role as Role, brand };
});

function checkRole(role: Role, minRole: Role) {
  if (RANK[role] < RANK[minRole]) throw new AccessError(`You need ${minRole} access in this workspace to do that. Ask the owner to change your role.`);
}

/** The signed-in person's workspace. Pages that only show things pass nothing; anything that changes data asks for "editor" or above. */
export async function requireWorkspace(minRole: Role = "viewer"): Promise<WorkspaceAccess> {
  const access = await loadAccess();
  checkRole(access.role, minRole);
  return access;
}

const orNotFound = <T>(row: T | null): T => row ?? notFound();
const checkId = (id: string) => (UUID.test(id) ? id : notFound());

export async function requireCampaign(campaignId: string, minRole: Role = "viewer"): Promise<WorkspaceAccess & { campaign: Row<"campaigns"> }> {
  const access = await requireWorkspace(minRole);
  return { ...access, campaign: orNotFound(ok(await serviceDb().from("campaigns").select("*").eq("id", checkId(campaignId)).eq("workspace_id", access.workspace.id).maybeSingle())) };
}

export async function requireAd(adId: string, minRole: Role = "viewer"): Promise<WorkspaceAccess & { ad: Row<"ads"> }> {
  const access = await requireWorkspace(minRole);
  return { ...access, ad: orNotFound(ok(await serviceDb().from("ads").select("*").eq("id", checkId(adId)).eq("workspace_id", access.workspace.id).maybeSingle())) };
}

export function isAdmin(email: string): boolean {
  return email !== "" && serverEnv().ADMIN_EMAILS.includes(email.toLowerCase());
}

/** The people listed in ADMIN_EMAILS. Everyone else is told the page does not exist. */
export async function requireAdmin(): Promise<{ id: string; email: string }> {
  const user = await requireUser();
  return isAdmin(user.email) ? user : notFound();
}
