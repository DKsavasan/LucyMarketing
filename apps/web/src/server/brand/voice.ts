import "server-only";
import { toBuyerPhrases } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import type { SearchHit } from "@marketone/integrations";
import { integrationsFor } from "@/server/integrations.ts";
import type { BrandRef } from "./assets.ts";
import { brandContext } from "./context.ts";
import { placesOf } from "./competitors.ts";
import { ctxOf } from "./pages.ts";
import { ask } from "./prompts.ts";
import type { MarketSearches } from "./read-brand.ts";
import { clip, inChunks, readable } from "./text.ts";
import { isOwnPage } from "./described.ts";
import { cleanUrl } from "./urls.ts";

export type SourceType = "own_reviews" | "review_site" | "community" | "competitor_reviews";
const PLACE: Record<SourceType, string> = { own_reviews: "reviews on the owner's own site", review_site: "review site", community: "forum or community", competitor_reviews: "reviews of a competitor" };
/** Where people talk in their own words. These are places to look, for every kind of business. */
const COMMUNITIES = ["reddit.com", "quora.com", "mumsnet.com", "stackexchange.com", "news.ycombinator.com"];
const REVIEW_SITES = ["trustpilot.com", "tripadvisor.com", "yelp.com", "g2.com", "capterra.com", "producthunt.com", "reviews.io", "sitejabber.com", "feefo.com", "apps.apple.com", "play.google.com"];
const SOURCE_CHARS = 7_000;
const CHUNK_CHARS = 42_000;
const KEEP = 60;

interface Source { url: string; type: SourceType; text: string }

const asSources = (hits: SearchHit[], type: SourceType): Source[] =>
  hits.map((h) => ({ url: cleanUrl(h.url) ?? h.url, type, text: clip(readable(`${h.title}\n${h.markdown ?? h.snippet}`), SOURCE_CHARS) })).filter((s) => s.text.length > 60);

/** Public places where these buyers talk: the brand's own reviews, review sites, forums, and reviews of competitors. */
export async function gatherVoices(b: BrandRef, searches: MarketSearches, competitorNames: string[]): Promise<Source[]> {
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const { brand, card } = await brandContext(b.workspaceId, b.brandId);
  const country = placesOf(brand, card.countries).country ?? undefined;
  const category = searches.searchCategory || card.whatTheySell.slice(0, 60);
  const look = (query: string, type: SourceType, includeDomains: string[] | undefined, limit: number) =>
    firecrawl.search({ query, limit, includeDomains, country, read: true, ctx: ctxOf(b) }).then((hits) => asSources(hits, type)).catch(() => [] as Source[]);
  const own = await ownReviews(b);
  const found = await Promise.all([
    look(category, "community", COMMUNITIES, 5),
    ...searches.problemSearches.slice(0, 2).map((q) => look(q, "community", COMMUNITIES, 4)),
    look(`${card.name} reviews`, "review_site", REVIEW_SITES, 3),
    ...competitorNames.slice(0, 2).map((name) => look(`${name} ${category} reviews`, "competitor_reviews", [...REVIEW_SITES, "reddit.com"], 3)),
  ]);
  const all = [...own, ...found.flat().filter((s) => !isOwnPage(s.url, brand))];
  // A page found twice keeps the first, most direct reason for finding it
  return all.filter((s, i) => all.findIndex((x) => x.url === s.url) === i);
}

/** Only what customers wrote. The rest of the brand's site is the brand talking, however much it sounds like a buyer. */
async function ownReviews(b: BrandRef): Promise<Source[]> {
  const db = serviceDb();
  const [pages, quotes] = await Promise.all([
    db.from("web_pages").select("url, markdown").eq("brand_id", b.brandId).is("competitor_id", null).eq("kind", "reviews").limit(4).then(must),
    db.from("facts").select("quote, source_url").eq("brand_id", b.brandId).eq("kind", "review").eq("active", true).not("quote", "is", null).limit(80).then(must),
  ]);
  const byPage = new Map<string, string[]>();
  for (const q of quotes) if (q.source_url && q.quote && !pages.some((p) => p.url === q.source_url)) byPage.set(q.source_url, [...(byPage.get(q.source_url) ?? []), `"${q.quote}"`]);
  return [
    ...pages.map((p): Source => ({ url: p.url, type: "own_reviews", text: clip(readable(p.markdown ?? ""), SOURCE_CHARS) })),
    ...[...byPage].map(([url, said]): Source => ({ url, type: "own_reviews", text: clip(said.join("\n"), SOURCE_CHARS) })),
  ].filter((s) => s.text.length > 20);
}

/** Buyers' own words, word for word, each with the page it came from. Nothing that points to a person is kept. */
export async function saveVoices(b: BrandRef, sources: Source[]): Promise<{ phrases: number }> {
  if (sources.length === 0) return { phrases: 0 };
  const { text, card } = await brandContext(b.workspaceId, b.brandId);
  const typeOf = new Map(sources.map((s) => [s.url, s.type]));
  const groups = inChunks(sources, CHUNK_CHARS);
  const answers = await Promise.all(groups.map((g) => ask.buyerVoice(b, { brandContext: text, sources: g.map((s) => `<source url="${s.url}" place="${PLACE[s.type]}">\n${s.text}\n</source>`).join("\n\n") })
    .then((r) => toBuyerPhrases(r, g)).catch((e: unknown) => { if (groups.length === 1) throw e; return []; })));
  // The place is known from the search that found the page, so it is not left to the model
  const phrases = answers.flat().filter((p) => p.text.split(/\s+/).length <= 40 && p.text.length >= 8).map((p) => ({ ...p, sourceType: typeOf.get(p.sourceUrl) ?? p.sourceType }));
  const site = card.voice.examples.map((e) => e.toLowerCase());
  const rows = phrases.filter((p) => !site.includes(p.text.toLowerCase())).slice(0, KEEP).map((p) => ({
    workspace_id: b.workspaceId, brand_id: b.brandId, kind: p.kind, text: p.text, source_url: p.sourceUrl, source_type: p.sourceType,
  }));
  if (rows.length === 0) return { phrases: 0 };
  const unique = [...new Map(rows.map((r) => [r.text, r])).values()];
  const added = ok(await serviceDb().from("phrases").upsert(unique, { onConflict: "brand_id,text", ignoreDuplicates: true }).select("id"));
  return { phrases: added?.length ?? 0 };
}
