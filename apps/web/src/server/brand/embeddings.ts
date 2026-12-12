import "server-only";
import { ok, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import type { BrandRef } from "./assets.ts";
import { inBatches } from "./assets.ts";

const BATCH = 64;

/** Gives new facts and phrases a position in meaning space, so later steps can find the ones that fit an audience or an idea. */
export async function embedMissing(b: BrandRef, table: "facts" | "phrases"): Promise<number> {
  const db = serviceDb();
  const { memory } = await integrationsFor(b.workspaceId);
  let count = 0;
  for (;;) {
    const rows = ok(await db.from(table).select("id, text").eq("brand_id", b.brandId).eq("active", true).is("embedding", null).order("id").limit(BATCH)) ?? [];
    if (rows.length === 0) return count;
    const vectors = await memory.embed(rows.map((r) => r.text));
    if (vectors.length !== rows.length) throw new Error("The memory service returned the wrong number of embeddings");
    await inBatches(rows, 8, async (r, i) => { ok(await db.from(table).update({ embedding: JSON.stringify(vectors[i]) }).eq("id", r.id)); });
    count += rows.length;
    if (rows.length < BATCH) return count;
  }
}
