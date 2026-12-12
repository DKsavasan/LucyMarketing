import { describe, expect, it } from "vitest";
import { applyChange, sortRows } from "@/lib/realtime-rows.ts";

interface R { id: string; at: string | null; payload?: string }
const key = (r: R) => r.id;
const rows: R[] = [{ id: "a", at: "2026-01-02", payload: "big" }, { id: "b", at: "2026-01-01" }];

describe("rows kept up to date from live changes", () => {
  it("adds a new row once, even when the same change arrives twice", () => {
    const change = { eventType: "INSERT" as const, new: { id: "c", at: "2026-01-03" }, old: {} };
    expect(applyChange(applyChange(rows, change, key), change, key).map(key)).toEqual(["a", "b", "c"]);
  });
  it("keeps values an update leaves out", () => {
    expect(applyChange(rows, { eventType: "UPDATE", new: { id: "a", at: "2026-01-05" }, old: {} }, key)[0]).toEqual({ id: "a", at: "2026-01-05", payload: "big" });
  });
  it("removes a row known only by its key, and ignores one it never had", () => {
    expect(applyChange(rows, { eventType: "DELETE", new: {} as R, old: { id: "a" } }, key).map(key)).toEqual(["b"]);
    expect(applyChange(rows, { eventType: "DELETE", new: {} as R, old: { id: "z" } }, key)).toHaveLength(2);
  });
  it("sorts both ways with empty values last", () => {
    const list = [...rows, { id: "c", at: null }];
    expect(sortRows(list, { column: "at" }).map(key)).toEqual(["b", "a", "c"]);
    expect(sortRows(list, { column: "at", ascending: false }).map(key)).toEqual(["a", "b", "c"]);
  });
});
