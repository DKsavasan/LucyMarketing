import { randomUUID } from "node:crypto";
import { must, ok } from "@marketone/core/db";
import { afterAll, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, makePerson, removePeople } from "../support/db.ts";

/** The database returns a long list of files in parts. Two at a time here. */
vi.mock("@/server/learning/tables.ts", async (load) => {
  const real = await load<typeof import("@/server/learning/tables.ts")>();
  return { ...real, learningRpc: async (...a: Parameters<typeof real.learningRpc>) => { const all = await real.learningRpc(...a); return Array.isArray(all) ? all.slice(0, 2) : all; } };
});
const { deleteWorkspace } = await import("@/server/settings/remove.ts");

describe.skipIf(!hasLocalDb)("what deleting a workspace leaves behind", () => {
  afterAll(removePeople);
  it("takes the raw platform answers, the limits and every file along, and nothing of anybody else", async () => {
    const [gone, kept] = [await makePerson("remove-gone"), await makePerson("remove-kept")], ids = [gone.workspaceId, kept.workspaceId];
    for (const workspace_id of ids) {
      ok(await admin.from("metrics_raw").insert({ workspace_id, pull_id: randomUUID(), platform: "meta", api_version: "v1", response: { rows: [] }, source: "demo" }));
      ok(await admin.from("rate_limits").insert({ key: `results-export:${workspace_id}`, used: 1, window_ends_at: new Date(Date.now() + 3_600_000).toISOString() }));
      for (let n = 0; n < 5; n++) expect((await admin.storage.from("media").upload(`${workspace_id}/test/${n}.csv`, new Blob(["a"], { type: "text/csv" }), { contentType: "text/csv" })).error).toBeNull();
    }
    const left = async (id: string) => [
      must(await admin.from("metrics_raw").select("id").eq("workspace_id", id)).length, must(await admin.from("rate_limits").select("key").like("key", `%${id}%`)).length, (await admin.storage.from("media").list(`${id}/test`)).data?.length,
    ];
    expect(await deleteWorkspace(gone.workspaceId)).toEqual({ files: 5 });
    expect(await left(gone.workspaceId)).toEqual([0, 0, 0]);
    expect(await left(kept.workspaceId)).toEqual([1, 1, 5]);
    await deleteWorkspace(kept.workspaceId);
  });

  it("cannot keep a platform answer for a workspace that does not exist", async () => {
    const { error } = await admin.from("metrics_raw").insert({ workspace_id: randomUUID(), pull_id: randomUUID(), platform: "meta", api_version: "v1", response: {}, source: "demo" });
    expect(error?.code).toBe("23503");
  });
});
