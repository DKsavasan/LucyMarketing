import "server-only";
import { createHash } from "node:crypto";
import { CompetitorCard, toCompetitorCard, unknownNumbers } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import type { SearchHit } from "@marketone/integrations";
import { routes } from "@/lib/routes.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { notify } from "@/server/notify.ts";
import { inBatches, type BrandRef } from "./assets.ts";
import { answersOf, brandContext } from "./context.ts";
import { cleanScreenshot, downloadImage } from "./images.ts";
import { firstLook } from "./first-look.ts";
import { ctxOf, findPages, hashOf, isEmpty, readPage, storePage, type ReadPage } from "./pages.ts";
import { ask } from "./prompts.ts";
import type { MarketSearches } from "./read-brand.ts";
import { asJson } from "./store.ts";
import type { CompetitorJob, CompetitorRead } from "./steps.ts";
import { asPages, clip, readable } from "./text.ts";
import { cleanUrl, hostOf, sameSite } from "./urls.ts";

export const MAX_COMPETITORS = 5;
const ENOUGH = 3;
const EXTRA_PAGES = 3;
const RECHECK_MAX_AGE_MS = 5 * 86_400_000;
const FIRST_MAX_AGE_MS = 7 * 86_400_000;

/** A brand without its own answers yet falls back to what the website shows. */
export function placesOf(brand: Row<"brands">, cardCountries: string[]): { country: string | null; words: string } {
  const answer = answersOf(brand).locations;
  const countries = answer?.countries.length ? answer.countries : cardCountries;
  const named = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; } };
  return { country: countries[0] ?? null, words: [...(answer?.cities ?? []), ...countries.slice(0, 4).map(named)].join(", ") };
}

const bare = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const FILLER = /^(?:the|and|co|inc|ltd|llc|get|shop|store|official|hq|us|uk)+$/;
/** Is this the company's own address? Articles about a company often come up before its own site does. */
export function isOwnSite(name: string, url: string, title: string | null): boolean {
  const labels = hostOf(url).split(".").slice(0, -1).map(bare), whole = bare(name);
  if (!whole || labels.length === 0) return false;
  if (labels.includes(whole)) return true;
  const host = labels.join("");
  if (whole.length >= 4 && host.includes(whole)) return true;
  if (labels.some((l) => l.length >= 4 && whole.startsWith(l))) return true;
  // Every word of the address comes from the name, and the first one is there. One shared word such as "olive" proves nothing
  const words = name.split(/[^\p{L}\p{N}]+/u).map(bare).filter((w) => w.length >= 3 && !FILLER.test(w));
  if (words[0] && host.includes(words[0])) {
    const left = words.sort((x, y) => y.length - x.length).reduce((h, w) => h.replace(w, " "), host).split(" ").filter((w) => w && !FILLER.test(w));
    if (left.join("").length <= 2) return true;
  }
  return whole.length >= 4 && new URL(url).pathname.length <= 1 && bare(title ?? "").startsWith(whole);
}

const asHits = (hits: SearchHit[]) => hits.map((h) => `${h.title}\n${h.url}\n${h.snippet.slice(0, 300)}`).join("\n\n");

/** Searches the web, lets a model tell rivals from lists and marketplaces, and keeps only companies whose own site can be found. */
export async function findCompetitors(b: BrandRef, searches: MarketSearches): Promise<{ id: string; name: string }[]> {
  const db = serviceDb();
  const { firecrawl } = await integrationsFor(b.workspaceId);
  const { text, brand, card } = await brandContext(b.workspaceId, b.brandId);
  const rows = must(await db.from("competitors").select("*").eq("brand_id", b.brandId));
  const active = rows.filter((r) => r.status !== "removed");
  const places = placesOf(brand, card.countries);
  const category = searches.searchCategory || card.whatTheySell.split(/[.;]/)[0]!.slice(0, 60);
  const near = places.words ? ` in ${places.words.split(", ")[0]}` : "";
  const rounds = [
    [`alternatives to ${card.name}`, `${card.name} vs`, `best ${category}${near}`, `${category}${near}`],
    [`${category} brands like ${card.name}`, `${category} companies${near}`, `${category} compared`],
  ];
  const picked: { name: string; url: string; why: string }[] = [];
  const taken = new Set([hostOf(brand.url ?? ""), ...rows.map((r) => hostOf(r.url))]);
  for (const queries of rounds) {
    if (active.length + picked.length >= ENOUGH) break;
    const results = await Promise.all(queries.map((query) => firecrawl.search({ query, limit: 8, country: places.country ?? undefined, ctx: ctxOf(b) }).catch(() => [] as SearchHit[])));
    const hits = [...new Map(results.flat().filter((h) => !sameSite(h.url, brand.url ?? "")).map((h) => [cleanUrl(h.url) ?? h.url, h])).values()];
    if (hits.length === 0) continue;
    const found = await ask.competitors(b, { brandContext: text, places: places.words || "not stated", alreadyKnown: [...rows.map((r) => `${r.name} ${r.url}`), ...picked.map((p) => `${p.name} ${p.url}`)].join("\n"), searchResults: asHits(hits) });
    const sites = await Promise.all(found.competitors.map(async (c) => {
      const hit = hits.find((h) => hostOf(h.url) === hostOf(c.url));
      if (hit && isOwnSite(c.name, hit.url, hit.title)) return hit.url;
      // Named in an article only. Their own site is one search away
      const own = hits.find((h) => isOwnSite(c.name, h.url, h.title)) ?? (await firecrawl.search({ query: `${c.name} official site`, limit: 5, country: places.country ?? undefined, ctx: ctxOf(b) }).catch(() => [] as SearchHit[])).find((h) => isOwnSite(c.name, h.url, h.title));
      return own?.url ?? null;
    }));
    for (const [n, c] of found.competitors.entries()) {
      const url = sites[n], host = url ? hostOf(url) : "";
      if (!url || taken.has(host) || active.length + picked.length >= MAX_COMPETITORS) continue;
      taken.add(host);
      picked.push({ name: c.name.trim().slice(0, 120), url: new URL(url).origin, why: c.reason });
    }
  }
  if (picked.length) ok(await db.from("competitors").upsert(picked.map((p) => ({ ...p, workspace_id: b.workspaceId, brand_id: b.brandId, source: "found", status: "queued" })), { onConflict: "brand_id,url", ignoreDuplicates: true }));
  return must(await db.from("competitors").select("id, name").eq("brand_id", b.brandId).neq("status", "removed").order("created_at").order("id"));
}

interface Snapshot { takenAt: string; card: Json; pages: { url: string; hash: string }[] }
const snapshotOf = (v: Json): Snapshot | null => (v && typeof v === "object" && !Array.isArray(v) && "takenAt" in v && "card" in v ? (v as unknown as Snapshot) : null);

/** Reads one competitor: home page, then pricing, about and main product. A second reading also says what changed since the first. */
export async function readCompetitor(job: CompetitorJob): Promise<CompetitorRead> {
  const db = serviceDb();
  const row = must(await db.from("competitors").select("*").eq("id", job.competitorId).eq("brand_id", job.brandId).eq("workspace_id", job.workspaceId).maybeSingle());
  const said = (ok: boolean, reason: string | null, name = row.name): CompetitorRead => ({ competitorId: row.id, ok, name, reason });
  if (row.status === "removed") return said(false, null);
  const before = snapshotOf(row.snapshot);
  if (!row.card) ok(await db.from("competitors").update({ status: "reading" }).eq("id", row.id));
  const { firecrawl } = await integrationsFor(job.workspaceId);
  const maxAgeMs = before ? RECHECK_MAX_AGE_MS : FIRST_MAX_AGE_MS;

  const home = await firecrawl.scrape({ url: row.url, formats: ["markdown", "branding", "screenshot", "links"], maxAgeMs, ctx: ctxOf(job) });
  if (isEmpty(home)) return said(false, `${row.name} does not let its site be read.`);
  const ref = { ...job, competitorId: row.id };
  const first = await storePage(ref, { ...home, url: row.url }, "home", home.title);
  const extra = await findPages(job, row.url, { max: EXTRA_PAGES, links: home.links.slice(0, 150) }).catch(() => []);
  const more = (await Promise.all(extra.map((p) => readPage(ref, p, maxAgeMs).catch(() => null)))).filter((p): p is ReadPage => p !== null);
  const stored = must(await db.from("web_pages").select("url, kind, title, markdown, content_hash").in("id", [first, ...more].map((p) => p.id)));
  const pages = stored.map((p) => ({ url: p.url, hash: p.content_hash ?? "" })).sort((a, b) => a.url.localeCompare(b.url));
  const now = new Date().toISOString();
  if (before && row.card && hashOf(JSON.stringify(pages)) === hashOf(JSON.stringify(before.pages))) {
    ok(await db.from("competitors").update({ last_checked_at: now, status: "ready" }).eq("id", row.id));
    return said(true, null);
  }

  const look = firstLook(home, row.url);
  const picture = home.screenshotUrl ? await downloadImage(home.screenshotUrl, 20_000).then(cleanScreenshot).catch(() => null) : null;
  const draft = await ask.competitorCard(job, {
    name: row.name, url: row.url, siteData: JSON.stringify({ name: look.name, colors: look.colors, fonts: look.fonts, tone: look.tone }), images: picture ? [{ data: picture.bytes, mediaType: picture.mime }] : [],
    pages: asPages(stored.sort((a) => (a.kind === "home" ? -1 : 1)).map((p) => ({ url: p.url, kind: p.kind, title: p.title, text: clip(readable(p.markdown ?? ""), 9_000) }))),
  });
  const all = stored.map((p) => p.markdown ?? "").join("\n");
  const honest = (items: string[]) => items.filter((i) => unknownNumbers(all, i).length === 0);
  const name = row.source === "user" ? (draft.name.trim() || row.name) : row.name;
  const logoUrl = look.logoUrls.find((u) => !u.startsWith("data:") && !u.endsWith("/apple-touch-icon.png")) ?? null;
  const card = toCompetitorCard({ ...draft, name, pricePoints: honest(draft.pricePoints), proof: honest(draft.proof) }, { url: row.url, logoUrl });
  const snapshot: Snapshot = { takenAt: now, card: card as unknown as Json, pages };
  // Before the new reading replaces the old one, so a retry can still compare the two
  if (before && CompetitorCard.safeParse(before.card).success) await reportChange(job, { id: row.id, name }, before, snapshot);
  ok(await db.from("competitors").update({ name, card: asJson(card), snapshot: asJson(snapshot), status: "ready", last_checked_at: now }).eq("id", row.id).neq("status", "removed"));
  return said(true, null, name);
}

export async function markUnread(job: CompetitorJob, reason: string): Promise<void> {
  ok(await serviceDb().from("competitors").update({ status: "failed", last_checked_at: new Date().toISOString(), last_change: { failed: reason } }).eq("id", job.competitorId).is("card", null).neq("status", "removed"));
}

/** Tells the owner only when a buyer could now choose differently, and only with numbers that are in the two readings. */
async function reportChange(b: BrandRef, competitor: { id: string; name: string }, before: Snapshot, after: Snapshot): Promise<void> {
  const db = serviceDb();
  const { text } = await brandContext(b.workspaceId, b.brandId);
  const [was, is] = [JSON.stringify(before.card), JSON.stringify(after.card)];
  const change = await ask.competitorChange(b, { brandContext: text, name: competitor.name, beforeDate: before.takenAt.slice(0, 10), before: was, afterDate: after.takenAt.slice(0, 10), after: is });
  if (!change.worthTelling || !change.what || !change.why) return;
  const said = [change.what, change.why, change.idea ?? ""].join(" ");
  const known = `${was} ${is} ${text}`;
  // A difference worked out from two prices is fine in the explanation, but what changed has to be on their site
  if (unknownNumbers(known, change.what).length > 0) return;
  ok(await db.from("competitors").update({ last_change: asJson({ at: after.takenAt, what: change.what, why: change.why, idea: change.idea, changes: change.changes.filter((c) => c.matters) }) }).eq("id", competitor.id));
  const key = `market_change:${competitor.id}:${createHash("sha256").update(is).digest("hex").slice(0, 12)}`;
  const evidence = change.changes.filter((c) => c.matters).slice(0, 4).map((c) => ({ label: c.before ? `Was: ${c.before}` : "New", value: c.after ?? "No longer on their site" }));
  const insight = await db.from("insights").insert({
    workspace_id: b.workspaceId, brand_id: b.brandId, kind: "market_change", severity: "info", what: change.what, why: [change.why, change.idea].filter(Boolean).join(" "), money_at_stake: null,
    action_label: "Open your market", evidence: asJson(evidence), dedupe_key: key, source: await sourceFor(b.workspaceId),
  }).select("id").maybeSingle();
  // The same change found twice keeps the first insight
  if (insight.error && insight.error.code !== "23505") throw new Error(`Database: ${insight.error.message}`);
  if (insight.data) ok(await db.from("suggested_actions").insert({ workspace_id: b.workspaceId, insight_id: insight.data.id, payload: { type: "open", href: routes.market, label: "Open your market" }, label: "Open your market", reason: change.idea, moves_money: false }));
  await notify({ workspaceId: b.workspaceId, kind: "market_change", title: change.what, body: said.slice(change.what.length).trim(), href: routes.market, dedupeKey: key });
}

/** Pages of competitors the person removed are cleared away with them. */
export async function clearRemoved(b: BrandRef): Promise<void> {
  const gone = must(await serviceDb().from("competitors").select("id").eq("brand_id", b.brandId).eq("status", "removed"));
  await inBatches(gone, 4, async (c) => { ok(await serviceDb().from("web_pages").delete().eq("competitor_id", c.id)); });
}
