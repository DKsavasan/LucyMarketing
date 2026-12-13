import { Goal, MarketGap, Positioning } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { z } from "zod";
import { monthOf, monthsIn } from "./dates.ts";

export type SuggestionKind = "offer" | "product" | "season" | "gap" | "lesson";
/** One tap on "What should we advertise". `request` is the sentence to send to createCampaign. */
export interface Suggestion { key: string; kind: SuggestionKind; title: string; why: string; request: string; goal: Goal; productId: string | null; imageAssetId: string | null }

export interface SuggestionInput {
  today: string; southern: boolean; defaultGoal: Goal;
  products: Pick<Row<"products">, "id" | "name" | "kind" | "price_text" | "best_seller" | "active">[];
  photos: { id: string; productId: string | null }[];
  facts: Pick<Row<"facts">, "id" | "kind" | "text" | "product_id" | "active" | "rating">[];
  seasonality: { when: string; why: string }[]; gaps: MarketGap[];
  lessons: (Pick<Row<"lessons">, "id" | "text" | "effect" | "created_at"> & { /** It comes from an example campaign, not from ads the brand ran. */ example?: boolean })[];
  /** Products already in a campaign that is running or being made. */
  busyProductIds: string[];
  /** Products that were in any earlier campaign. */
  advertisedProductIds: string[];
}

export const readPositioning = (v: unknown): Partial<Positioning> => Positioning.partial().safeParse(v).data ?? {};
export const readGaps = (v: unknown): MarketGap[] => {
  const raw = (v && typeof v === "object" && "gaps" in v ? (v as { gaps: unknown }).gaps : []) as unknown;
  return z.array(MarketGap.catch({ title: "", evidence: "", angle: "" })).safeParse(raw).data?.filter((g) => g.title) ?? [];
};

const sentence = (s: string) => { const t = s.trim(); return /[.!?]$/.test(t) ? t : `${t}.`; };

/** Up to six ideas, most useful first, with at most two of any kind so the list stays varied. */
export function buildSuggestions(i: SuggestionInput, max = 6): Suggestion[] {
  const busy = new Set(i.busyProductIds), advertised = new Set(i.advertisedProductIds);
  const products = i.products.filter((p) => p.active);
  const photoOf = (id: string) => i.photos.find((p) => p.productId === id)?.id ?? null;
  const proofOf = (id: string) => i.facts.filter((f) => f.active && f.product_id === id);
  const goalFor = (kind: string): Goal => (kind === "app" ? "app_installs" : i.defaultGoal);
  const ideas: (Suggestion & { score: number })[] = [];

  for (const p of products.filter((x) => x.kind === "offer" || x.kind === "event")) ideas.push({
    key: `offer:${p.id}`, kind: "offer", title: p.name, why: p.kind === "event" ? "It has a date, so it is worth telling people soon." : `A clear offer${p.price_text ? ` at ${p.price_text}` : ""}, so people know what they get.`,
    request: p.kind === "event" ? `Get people to come to ${p.name}` : `Promote ${p.name}`, goal: goalFor(p.kind), productId: p.id, imageAssetId: photoOf(p.id), score: 9 - (busy.has(p.id) ? 6 : 0),
  });
  for (const f of i.facts.filter((x) => x.active && x.kind === "offer" && !products.some((p) => p.id === x.product_id && p.kind === "offer")).slice(0, 2)) ideas.push({
    key: `fact:${f.id}`, kind: "offer", title: f.text, why: "You already make this offer, and a clear number is easy to act on.", request: `Promote this offer: ${f.text}`, goal: i.defaultGoal, productId: f.product_id, imageAssetId: f.product_id ? photoOf(f.product_id) : null, score: 7.5,
  });
  for (const p of products.filter((x) => x.kind !== "offer" && x.kind !== "event")) {
    const proof = proofOf(p.id), photo = photoOf(p.id);
    const why = p.best_seller ? `One of your best sellers${p.price_text ? `, at ${p.price_text}` : ""}.` : proof.length ? `We have ${proof.length === 1 ? "a fact" : `${proof.length} facts`} to back it up${photo ? ", and a photo" : ""}.` : photo ? "You have a photo of it to build the ads on." : advertised.has(p.id) ? "You have advertised it before and can run it again." : "You have not advertised it yet.";
    ideas.push({ key: `product:${p.id}`, kind: "product", title: p.name, why, request: `Advertise ${p.name}${p.price_text ? ` (${p.price_text})` : ""}`, goal: goalFor(p.kind), productId: p.id, imageAssetId: photo,
      score: (p.best_seller ? 8 : 4) + Math.min(proof.length, 4) * 0.4 + (photo ? 0.8 : 0) - (busy.has(p.id) ? 5 : 0) });
  }
  const month = monthOf(i.today), next = (month % 12) + 1;
  for (const s of i.seasonality) {
    const months = monthsIn(s.when, i.southern), now = months.includes(month);
    if (!now && !months.includes(next)) continue;
    ideas.push({ key: `season:${s.when}`, kind: "season", title: now ? `${s.when}: this is your season` : `Get ready for ${s.when}`, why: sentence(s.why), request: `Run a campaign for ${s.when}. ${sentence(s.why)}`, goal: i.defaultGoal, productId: null, imageAssetId: null, score: now ? 8.5 : 7 });
  }
  for (const [n, g] of i.gaps.slice(0, 3).entries()) ideas.push({
    key: `gap:${g.title}`, kind: "gap", title: g.title, why: sentence(g.evidence), request: `Make ads about this: ${sentence(g.title)} ${sentence(g.angle)}`, goal: i.defaultGoal, productId: null, imageAssetId: null, score: 6 - n * 0.5,
  });
  for (const [n, l] of i.lessons.filter((x) => x.effect === null || Number(x.effect) > 0).sort((a, b) => Number(!!a.example) - Number(!!b.example) || b.created_at.localeCompare(a.created_at)).slice(0, 2).entries()) ideas.push({
    key: `lesson:${l.id}`, kind: "lesson", title: l.example ? "Build on what the examples showed" : "Build on what worked last time", why: sentence(l.text), request: l.example ? "Run a campaign that builds on what worked in the example campaigns" : "Run another campaign that builds on what worked last time", goal: i.defaultGoal, productId: null, imageAssetId: null, score: 8.2 - n,
  });

  const used = new Map<SuggestionKind, number>(), titles = new Set<string>(), out: Suggestion[] = [];
  for (const { score: _score, ...idea } of ideas.sort((a, b) => b.score - a.score)) {
    const title = idea.title.toLowerCase();
    if ((used.get(idea.kind) ?? 0) >= 2 || titles.has(title)) continue;
    used.set(idea.kind, (used.get(idea.kind) ?? 0) + 1); titles.add(title); out.push(idea);
    if (out.length === max) break;
  }
  return out;
}
