import "../support/session.ts";
import { describe, expect, it } from "vitest";
import { hasLocalDb } from "../support/db.ts";

const { adminRows } = await import("@/server/admin/edit.ts");
const { promptList, promptVersions } = await import("@/server/admin/prompts.ts");
const { AdminTableName, checkRow } = await import("@/server/admin/tables.ts");

/** Reads only. These tables belong to everyone who uses this database. */
describe.skipIf(!hasLocalDb)("what is in the admin tables now", () => {
  it.each(AdminTableName.options)("%s: every row can be saved again as it is", async (name) => {
    const view = await adminRows(name), wrong = view.rows.flatMap((r) => { const c = checkRow(name, r.values); return c.ok ? [] : [{ id: Object.values(r.id).join(), issues: c.issues }]; });
    expect(view.rows.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    expect(view.schema).toHaveProperty("properties");
  });
  it("lists prompts with their active version", async () => {
    const list = await promptList();
    expect(list.length).toBeGreaterThan(10);
    expect((await promptVersions(list[0]!.key)).some((v) => v.active)).toBe(true);
  });
});
