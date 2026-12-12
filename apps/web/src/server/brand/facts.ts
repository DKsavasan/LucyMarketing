import "server-only";
import { toFactDrafts, type FactDraft, type FactsExtract } from "@marketone/core";
import { ok, serviceDb } from "@/server/db.ts";
import type { BrandRef } from "./assets.ts";
import { isSupported } from "./text.ts";
import { cleanUrl } from "./urls.ts";

interface Page { url: string; text: string }

/** Only statements that can be traced to the page they name are kept. A quote that is not there word for word drops the whole fact. */
export function checkedFacts(d: FactsExtract, pages: Page[]): FactDraft[] {
  const textOf = new Map<string | null, string>();
  for (const p of pages) textOf.set(cleanUrl(p.url), `${textOf.get(cleanUrl(p.url)) ?? ""}\n${p.text}`);
  const traced = d.facts.filter((f) => { const page = textOf.get(cleanUrl(f.sourceUrl)); return page !== undefined && isSupported(f, page); });
  return toFactDrafts({ facts: traced }, pages);
}
/** Delivery, returns and guarantee terms come from the product reading and pass the same check. */
export const checkedTerms = (terms: FactDraft[], pages: Page[]): FactDraft[] => checkedFacts({ facts: terms.map((t) => ({ sourceUrl: t.sourceUrl, quote: t.quote ?? null, kind: t.kind, text: t.text, value: t.value ?? null, rating: null, attribution: null, productName: null })) }, pages);

/** Adds new facts. Ones the person edited or removed stay as they left them, because the old wording is still on file. */
export async function saveFacts(b: BrandRef, drafts: FactDraft[]): Promise<number> {
  if (drafts.length === 0) return 0;
  const db = serviceDb();
  const products = ok(await db.from("products").select("id, name").eq("brand_id", b.brandId)) ?? [];
  const productId = (name: string | null | undefined) => (name ? (products.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())?.id ?? null) : null);
  const rows = new Map(drafts.map((f) => [f.text.trim().toLowerCase(), {
    workspace_id: b.workspaceId, brand_id: b.brandId, product_id: productId(f.productName), kind: f.kind, text: f.text.trim().slice(0, 600), value: f.value ?? null, quote: f.quote?.slice(0, 1200) ?? null,
    attribution: f.attribution ?? null, rating: f.rating ?? null, source_url: f.sourceUrl, source: "website" as const,
  }]));
  const added = ok(await db.from("facts").upsert([...rows.values()], { onConflict: "brand_id,text", ignoreDuplicates: true }).select("id"));
  return added?.length ?? 0;
}
