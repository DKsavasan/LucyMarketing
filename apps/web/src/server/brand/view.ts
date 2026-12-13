import "server-only";
import type { BrandCard, BuyerBrief, AudienceTargeting, CreativeSettings, DesignProfile, OnboardingAnswers, Platform, Positioning } from "@marketone/core";
import { BuyerBrief as Brief, CompetitorCard, AudienceTargeting as Targeting } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";
import { signedUrls } from "@/server/media.ts";
import { answersOf, settingsOf } from "./context.ts";
import { correctionsOf, designOf, positioningOf, wholeCard, type EditableField } from "./corrections.ts";
import { describedOf } from "./described.ts";
import { marketOf, type SavedGap } from "./market.ts";
import { productMeta } from "./offers.ts";
import { freeStoppedScans } from "./refresh.ts";
import { hostOf } from "./urls.ts";

/** Everything here is safe to hand to the browser: plain values, signed links, no internal rows. */
export interface ProgressLine { step: string; label: string; status: "running" | "done" | "failed" | "info"; at: string }
export interface PictureView { id: string; kind: string; url: string; width: number | null; height: number | null; description: string | null; productId: string | null; tone: "dark" | "light" | null; consent: boolean; chosen: boolean }
export interface ProductView { id: string; name: string; kind: string; description: string | null; price: number | null; currency: string | null; priceText: string | null; url: string | null; bestSeller: boolean; features: string[]; code: string | null; endsOn: string | null; photo: string | null; source: "website" | "user" }
export interface FactView { id: string; kind: string; text: string; quote: string | null; attribution: string | null; rating: number | null; sourceUrl: string | null; sourceHost: string | null; source: "website" | "user"; productId: string | null }
export interface BrandView {
  /** Set for someone without a website: what they wrote about their work. `url` is then the link people go to. */
  described: { name: string; offer: string } | null;
  id: string; url: string | null; host: string; name: string; status: "scanning" | "ready" | "partial" | "failed"; reason: string | null; lastReadAt: string | null; nextReadAt: string | null;
  /** False while the card has no sentence yet, so the screen can show lines as still being read. */
  cardReady: boolean; card: BrandCard; toCheck: { line: string; reason: string }[]; positioning: Positioning | null; design: DesignProfile | null;
  edited: Partial<Record<EditableField, { was: unknown; at: string }>>; logo: PictureView | null; logos: PictureView[]; photos: PictureView[]; products: ProductView[]; offers: ProductView[]; facts: FactView[];
  answers: OnboardingAnswers; settings: CreativeSettings; progress: ProgressLine[];
}
export interface CompetitorView { id: string; name: string; url: string; host: string; status: "queued" | "reading" | "ready" | "failed"; why: string | null; source: "found" | "user"; card: CompetitorCard | null; lastCheckedAt: string | null; change: { at: string; what: string; why: string; idea: string | null } | null; reason: string | null }
export interface MarketView { status: "waiting" | "working" | "ready"; summary: string; grid: NonNullable<ReturnType<typeof marketOf>>["grid"]; sameness: string[]; gaps: SavedGap[]; competitors: CompetitorView[]; canAddMore: boolean; progress: ProgressLine[] }
export interface PhraseView { id: string; text: string; kind: string; sourceUrl: string | null; sourceHost: string | null; sourceType: string | null; personaId: string | null }
export interface PersonaView { id: string; name: string; description: string; why: string | null; source: "ai" | "user" | "winner" | "split"; brief: BuyerBrief; targeting: AudienceTargeting; phrases: PhraseView[] }
export interface BuyersView { status: "waiting" | "working" | "ready"; personas: PersonaView[]; phrases: PhraseView[]; progress: ProgressLine[] }
export type PlatformName = { key: Platform; name: string; color: string };

const MARKET_STEPS = /^(market|searches|find-competitors|competitor-.*|voices|market-map|personas|competitor)$/;

/** The latest line of every step since the last time this job started. */
export async function progressOf(brandId: string, part: "scan" | "market"): Promise<ProgressLine[]> {
  const rows = must(await serviceDb().from("progress_events").select("step, label, status, created_at").eq("subject_type", "brand").eq("subject_id", brandId).order("id", { ascending: false }).limit(250));
  const mine = rows.filter((r) => MARKET_STEPS.test(r.step) === (part === "market"));
  const start = mine.findIndex((r) => r.step === part && r.status === "running");
  const latest = new Map<string, ProgressLine>();
  for (const r of (start < 0 ? mine : mine.slice(0, start + 1)).reverse()) latest.set(r.step, { step: r.step, label: r.label, status: r.status as ProgressLine["status"], at: r.created_at });
  return [...latest.values()];
}
/** A job with no news for ten minutes is not running any more, whatever its last line says. */
export const isWorking = (lines: ProgressLine[], part: string) => {
  const last = lines.reduce((t, l) => Math.max(t, Date.parse(l.at)), 0);
  return lines.some((l) => l.step === part && l.status === "running") && Date.now() - last < 10 * 60_000;
};

const productView = (p: Row<"products">, photos: PictureView[]): ProductView => {
  const m = productMeta(p);
  return {
    id: p.id, name: p.name, kind: p.kind, description: p.description, price: p.price === null ? null : Number(p.price), currency: p.currency, priceText: p.price_text, url: p.url, bestSeller: p.best_seller,
    features: m.features ?? [], code: m.code ?? null, endsOn: m.endsOn ?? null, photo: photos.find((a) => a.productId === p.id)?.url ?? null, source: m.siteName ? "website" : "user",
  };
};

export async function brandView(saved: Row<"brands">): Promise<BrandView> {
  const db = serviceDb();
  const stopped = saved.status === "scanning" && (await freeStoppedScans({ brandId: saved.id })).length > 0;
  const brand = stopped ? must(await db.from("brands").select("*").eq("id", saved.id).single()) : saved;
  const mine = { brand_id: brand.id, workspace_id: brand.workspace_id };
  const [assets, products, facts, progress] = await Promise.all([
    db.from("brand_assets").select("*").match({ ...mine, usable: true }).order("created_at").then(must), db.from("products").select("*").match({ ...mine, active: true }).order("best_seller", { ascending: false }).order("created_at").then(must),
    db.from("facts").select("*").match({ ...mine, active: true }).order("created_at").then(must), progressOf(brand.id, "scan"),
  ]);
  const links = await signedUrls(assets.map((a) => a.storage_path));
  const card = wholeCard(brand), told = describedOf(brand);
  const pictures = assets.flatMap((a): PictureView[] => {
    const url = a.storage_path && links[a.storage_path];
    const tone = (a.meta as { tone?: string } | null)?.tone;
    return url ? [{ id: a.id, kind: a.kind, url, width: a.width, height: a.height, description: a.description, productId: a.product_id, tone: tone === "dark" || tone === "light" ? tone : null, consent: a.consent, chosen: a.id === card.logoAssetId }] : [];
  });
  const logos = pictures.filter((p) => p.kind === "logo" || p.kind === "logo_light");
  const views = products.map((p) => productView(p, pictures));
  const raw = (brand.card ?? {}) as { toCheck?: BrandView["toCheck"] };
  return {
    described: told && { name: told.name, offer: told.offer }, id: brand.id, url: brand.url, host: hostOf(brand.url ?? ""), name: card.name || brand.name, status: brand.status as BrandView["status"], reason: brand.scan_error, lastReadAt: brand.last_scanned_at, nextReadAt: brand.next_scan_at,
    cardReady: card.oneLiner !== "", card, toCheck: raw.toCheck ?? [], positioning: positioningOf(brand), design: designOf(brand),
    edited: Object.fromEntries(Object.entries(correctionsOf(brand)).map(([k, c]) => [k, { was: c.was, at: c.at }])), logo: logos.find((l) => l.chosen) ?? logos[0] ?? null, logos,
    photos: pictures.filter((p) => ["product_photo", "photo", "person", "upload", "product_cutout"].includes(p.kind)), products: views.filter((p) => p.kind !== "offer"), offers: views.filter((p) => p.kind === "offer"),
    // What someone told us about their own work has no page behind it. It is their own word
    facts: facts.map((f) => ({ id: f.id, kind: f.kind, text: f.text, quote: f.quote, attribution: f.attribution, rating: f.rating === null ? null : Number(f.rating), sourceUrl: f.source_url, sourceHost: f.source_url ? hostOf(f.source_url) : null, source: told && !f.source_url ? "user" : (f.source as FactView["source"]), productId: f.product_id })),
    answers: answersOf(brand), settings: settingsOf(brand), progress,
  };
}

export const MOST_COMPETITORS = 6;
export async function marketView(brand: Row<"brands">): Promise<MarketView> {
  const [rows, progress] = await Promise.all([
    serviceDb().from("competitors").select("*").match({ brand_id: brand.id, workspace_id: brand.workspace_id }).neq("status", "removed").order("created_at").order("id").then(must), progressOf(brand.id, "market"),
  ]);
  const map = marketOf(brand);
  const competitors = rows.map((c): CompetitorView => {
    const change = (c.last_change ?? {}) as { at?: string; what?: string; why?: string; idea?: string | null; failed?: string };
    return {
      id: c.id, name: c.name, url: c.url, host: hostOf(c.url), status: c.status as CompetitorView["status"], why: c.why, source: c.source as CompetitorView["source"], card: CompetitorCard.safeParse(c.card).data ?? null, lastCheckedAt: c.last_checked_at,
      change: change.what && change.why && change.at ? { at: change.at, what: change.what, why: change.why, idea: change.idea ?? null } : null, reason: c.status === "failed" ? (change.failed ?? "We could not read this site.") : null,
    };
  });
  const status = isWorking(progress, "market") ? "working" : map || competitors.length ? "ready" : "waiting";
  return { status, summary: map?.summary ?? "", grid: map?.grid ?? [], sameness: map?.sameness ?? [], gaps: map?.gaps ?? [], competitors, canAddMore: competitors.length < MOST_COMPETITORS, progress };
}

export async function buyersView(brand: Row<"brands">): Promise<BuyersView> {
  const db = serviceDb();
  const mine = { brand_id: brand.id, workspace_id: brand.workspace_id, active: true };
  const [personas, phrases, progress] = await Promise.all([
    db.from("personas").select("*").match(mine).order("created_at").order("id").then(must), db.from("phrases").select("id, text, kind, source_url, source_type, persona_id").match(mine).order("created_at").order("id").limit(300).then(must), progressOf(brand.id, "market"),
  ]);
  const said = phrases.map((p): PhraseView => ({ id: p.id, text: p.text, kind: p.kind, sourceUrl: p.source_url, sourceHost: p.source_url ? hostOf(p.source_url) : null, sourceType: p.source_type, personaId: p.persona_id }));
  const views = personas.flatMap((p): PersonaView[] => {
    const brief = Brief.safeParse(p.brief).data, targeting = Targeting.safeParse(p.targeting).data;
    return brief && targeting ? [{ id: p.id, name: p.name, description: p.description, why: p.why, source: p.source as PersonaView["source"], brief, targeting, phrases: said.filter((x) => x.personaId === p.id) }] : [];
  });
  return { status: isWorking(progress, "market") ? "working" : views.length ? "ready" : "waiting", personas: views, phrases: said, progress };
}
