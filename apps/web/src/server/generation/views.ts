import "server-only";
import { AdCopy, Platform, type AdFormat, type AspectRatio, type BroxItemResult, type BroxStudy, type ConceptDraft, type CriticVerdict } from "@marketone/core";
import { ok, type Db, type Row } from "@marketone/core/db";
import { signedUrls } from "@/server/media.ts";
import { metaOf } from "./asset-meta.ts";
import { buttonLabel } from "./limits.ts";
import { wantsPhoto } from "./photos.ts";

export interface FileView { id: string; aspect: AspectRatio; url: string; width: number | null; height: number | null }
export interface MediaView {
  kind: "image" | "carousel" | "video"; aspect: AspectRatio; width: number | null; height: number | null;
  /** The picture, the first frame, or the film. */
  url: string; posterUrl: string | null; durationSeconds: number | null; frames: FileView[]; isDraft: boolean;
}
export interface AdNotice { /** `needs_photo`: only a photo of the product settles it. */ code: "needs_photo" | "own_photo" | "still_instead" | "cap"; text: string; canRetry: boolean }
export interface AdCard {
  id: string; name: string; version: number; basedOnAdId: string | null; campaignId: string; groupId: string; format: AdFormat;
  status: "generating" | "ready" | "approved" | "runner_up" | "declined" | "failed" | "archived";
  /** What is happening while status is generating. */
  stage: "writing" | "picture" | "video" | "testing" | null;
  headline: string; copy: AdCopy | null; frames: { headline: string; sub: string | null }[]; media: MediaView[]; platforms: Platform[];
  /** The button per platform in plain words. The copy itself holds the platform's own spelling. */
  buttons: Partial<Record<Platform, string>>;
  why: string[]; explores: boolean; judge: { score: number; rank: number | null } | null; /** The test audience saw this ad before it was changed, so it has no score of its own. */ changedSinceTest: boolean; notice: AdNotice | null; error: string | null; locks: string[]; isLive: boolean; createdAt: string; updatedAt: string;
}
export interface IdeaView { id: string; hook: string; offer: string; angle: string; framework: string; format: AdFormat; visualIdea: string; status: string; explores: boolean; score: number | null; reason: string | null }
export interface StudyView { id: string; round: 1 | 2; status: string; progress: number; simulated: boolean; panel: { matched: number; quality: number } | null; confidence: number | null; caveats: string[]; warning: string | null }

const MEDIA = ["image", "carousel_frame", "video", "poster"];

/** Turns ad rows into cards, with one batch of signed links for everything on screen. */
export async function adCards(db: Db, ads: Row<"ads">[], o: { liveAdIds?: Set<string> } = {}): Promise<AdCard[]> {
  if (!ads.length) return [];
  const ids = ads.map((a) => a.id);
  const assets: Row<"assets">[] = [];
  for (let i = 0; i < ids.length; i += 100) assets.push(...(ok(await db.from("assets").select("*").in("ad_id", ids.slice(i, i + 100)).in("kind", [...MEDIA, "raw_image", "raw_video"]).order("position")) ?? []));
  const urls = await signedUrls(assets.filter((a) => a.status === "ready" && MEDIA.includes(a.kind)).map((a) => a.storage_path));
  const byAd = new Map<string, Row<"assets">[]>();
  for (const a of assets) if (a.ad_id) byAd.set(a.ad_id, [...(byAd.get(a.ad_id) ?? []), a]);
  return ads.map((ad) => toCard(ad, byAd.get(ad.id) ?? [], urls, o.liveAdIds?.has(ad.id) ?? false));
}

function toCard(ad: Row<"ads">, assets: Row<"assets">[], urls: Record<string, string>, isLive: boolean): AdCard {
  const parsed = AdCopy.safeParse(ad.copy);
  const copy = parsed.success ? parsed.data : null;
  const media = mediaOf(assets, urls);
  const status = ad.status as AdCard["status"];
  const isFilm = media.some((m) => m.kind === "video");
  return {
    id: ad.id, name: ad.name, version: ad.version, basedOnAdId: ad.based_on_ad_id, campaignId: ad.campaign_id, groupId: ad.group_id, format: ad.format as AdFormat, status,
    stage: status !== "generating" ? null : !copy ? "writing" : !media.length && ad.format !== "text" ? "picture" : media.some((m) => m.isDraft) ? "picture" : ad.format === "video" && !isFilm ? "video" : "testing",
    headline: copy?.overlay.headline ?? ad.name, copy, frames: framesOf(ad), media, platforms: copy ? (Object.keys(copy.platforms) as Platform[]) : [],
    buttons: Object.fromEntries(Object.entries(copy?.platforms ?? {}).map(([p, t]) => [p, buttonLabel(t?.button ?? "")])),
    changedSinceTest: ad.tested !== null,
    // The reasons it was picked are about the ad people were shown
    why: Array.isArray(ad.why) && ad.tested === null ? ad.why.filter((w): w is string => typeof w === "string") : [], explores: ad.explores, judge: ad.judge_score === null ? null : { score: Number(ad.judge_score), rank: ad.judge_rank },
    notice: noticeOf(ad, assets), error: status === "failed" ? ad.error : null, locks: ad.locks, isLive, createdAt: ad.created_at, updatedAt: ad.updated_at,
  };
}

export const framesOf = (ad: Pick<Row<"ads">, "copy">): { headline: string; sub: string | null }[] =>
  ((ad.copy as { frames?: { headline: string; sub?: string | null }[] } | null)?.frames ?? []).map((f) => ({ headline: f.headline, sub: f.sub ?? null }));

/** A plain note on an ad that was finished another way. The text itself is kept in ads.error while the ad is usable. */
function noticeOf(ad: Row<"ads">, assets: Row<"assets">[]): AdNotice | null {
  if (ad.status === "failed" || !ad.error) return null;
  const own = assets.some((a) => metaOf(a).stage === "own_photo" && a.status === "ready");
  const film = assets.some((a) => a.kind === "video" && a.status === "ready");
  return { code: wantsPhoto(ad.error) ? "needs_photo" : own ? "own_photo" : ad.format === "video" && !film ? "still_instead" : "cap", text: ad.error, canRetry: true };
}

function mediaOf(assets: Row<"assets">[], urls: Record<string, string>): MediaView[] {
  const ready = assets.filter((a) => a.status === "ready" && a.storage_path && urls[a.storage_path]);
  const url = (a: Row<"assets">) => urls[a.storage_path as string] as string;
  const base = (a: Row<"assets">) => ({ aspect: (a.aspect ?? "1:1") as AspectRatio, width: a.width, height: a.height });
  const videos: MediaView[] = ready.filter((a) => a.kind === "video").map((a) => {
    const poster = ready.find((p) => p.kind === "poster" && p.aspect === a.aspect && p.position === 0);
    return { kind: "video", ...base(a), url: url(a), posterUrl: poster ? url(poster) : null, durationSeconds: a.duration_seconds === null ? null : Number(a.duration_seconds), frames: [], isDraft: false };
  });
  const frames = ready.filter((a) => a.kind === "carousel_frame");
  const carousels: MediaView[] = [...new Set(frames.map((f) => f.aspect))].flatMap((aspect) => {
    const list = frames.filter((f) => f.aspect === aspect).sort((a, b) => a.position - b.position);
    const first = list[0];
    return first ? [{ kind: "carousel" as const, ...base(first), url: url(first), posterUrl: null, durationSeconds: null, frames: list.map((f) => ({ id: f.id, ...base(f), url: url(f) })), isDraft: metaOf(first).stage === "draft" }] : [];
  });
  const images: MediaView[] = ready.filter((a) => a.kind === "image").map((a) => ({ kind: "image", ...base(a), url: url(a), posterUrl: null, durationSeconds: null, frames: [], isDraft: metaOf(a).stage === "draft" }));
  return [...videos, ...carousels, ...images];
}

export function ideaView(c: Row<"concepts">): IdeaView {
  const d = c.draft as unknown as ConceptDraft & { reason?: string };
  return { id: c.id, hook: d.hook, offer: d.offer, angle: d.angle, framework: d.frameworkKey, format: d.format, visualIdea: d.visualIdea, status: c.status, explores: c.explores, score: c.score === null ? null : Number(c.score), reason: d.reason ?? null };
}

export function studyView(s: Row<"brox_studies">): StudyView {
  const r = s.result as unknown as BroxStudy | null;
  return {
    id: s.id, round: s.round as 1 | 2, status: s.status, progress: Number(s.progress), simulated: s.adapter === "simulated", panel: r ? { matched: r.panel.matched, quality: r.panel.matchQuality } : null,
    confidence: r?.confidence.overall ?? null, caveats: r?.confidence.caveats ?? [], warning: s.status === "complete" ? s.summary : null,
  };
}

export interface JudgeRound {
  studyId: string; round: 1 | 2; simulated: boolean; score: number; rank: number; of: number; confidence: number | null; panelSize: number; caveats: string[];
  questions: BroxItemResult["questions"]; understood: number; reasons: string[]; objections: string[]; feelings: string[]; quotes: { twinRef: string; question: string; score: number | null; answer: string }[];
}
const QUOTE_ORDER = ["stop", "intent", "trust", "barrier", "relevance", "offer", "head_to_head"];
export function judgeRound(score: Row<"judge_scores">, study: Row<"brox_studies">): JudgeRound {
  const item = score.result as unknown as BroxItemResult, full = study.result as unknown as BroxStudy | null;
  const itemId = score.ad_id ?? score.concept_id;
  const order = (question: string) => { const at = QUOTE_ORDER.indexOf(question); return at < 0 ? QUOTE_ORDER.length : at; };
  const answers = (full?.twinAnswers ?? []).filter((a) => a.itemId === itemId && a.answer.trim().length > 15).sort((a, b) => order(a.question) - order(b.question));
  const quotes: JudgeRound["quotes"] = [];
  // One answer per person, and nothing that was already said in the same words
  for (const a of answers) if (quotes.length < 8 && !quotes.some((q) => q.twinRef === a.twinRef || q.answer === a.answer)) quotes.push({ twinRef: a.twinRef, question: a.question, score: a.score ?? null, answer: a.answer });
  return {
    studyId: study.id, round: study.round as 1 | 2, simulated: study.adapter === "simulated", score: Number(score.score), rank: score.rank, of: full?.items.length ?? 0, confidence: score.confidence === null ? null : Number(score.confidence), panelSize: full?.panel.matched ?? 0,
    caveats: full?.confidence.caveats ?? [], questions: item.questions, understood: item.understoodCorrectly, reasons: item.topReasons, objections: item.objections, feelings: item.feelings, quotes,
  };
}

export interface AdResults { source: string; spend: number; impressions: number; linkClicks: number; results: number; costPerResult: number | null; /** 1 is this brand's own average. */ index: number | null; day: number | null; enoughSpend: boolean; byPlatform: { platform: Platform; spend: number; results: number; index: number | null }[] }
/** Real results per ad, next to what the audience test predicted. */
export async function adResults(db: Db, adIds: string[], source: "demo" | "live"): Promise<Map<string, AdResults>> {
  const out = new Map<string, AdResults>();
  if (!adIds.length) return out;
  const [rows, outcomes] = await Promise.all([
    db.from("metrics_rollup_daily").select("ad_id, platform, spend, impressions, link_clicks, results").in("ad_id", adIds).eq("source", source).limit(20_000).then(ok),
    db.from("outcomes").select("ad_id, platform, day, quality_index, enough_spend").in("ad_id", adIds).eq("source", source).order("day", { ascending: false }).then(ok),
  ]);
  for (const r of rows ?? []) {
    const a = out.get(r.ad_id) ?? { source, spend: 0, impressions: 0, linkClicks: 0, results: 0, costPerResult: null, index: null, day: null, enoughSpend: false, byPlatform: [] };
    a.spend += Number(r.spend); a.impressions += Number(r.impressions); a.linkClicks += Number(r.link_clicks); a.results += Number(r.results);
    const platform = Platform.parse(r.platform);
    let p = a.byPlatform.find((x) => x.platform === platform);
    if (!p) a.byPlatform.push((p = { platform, spend: 0, results: 0, index: null }));
    p.spend += Number(r.spend); p.results += Number(r.results);
    out.set(r.ad_id, a);
  }
  for (const [adId, a] of out) {
    a.costPerResult = a.results > 0 ? a.spend / a.results : null;
    const latest = new Map<string, NonNullable<typeof outcomes>[number]>();
    for (const o of outcomes ?? []) if (o.ad_id === adId && !latest.has(o.platform)) latest.set(o.platform, o);
    const used = [...latest.values()];
    for (const o of used) { const p = a.byPlatform.find((x) => x.platform === o.platform); if (p) p.index = Number(o.quality_index); }
    const enough = used.filter((o) => o.enough_spend);
    const basis = enough.length ? enough : used;
    if (basis.length) { a.index = basis.reduce((s, o) => s + Number(o.quality_index), 0) / basis.length; a.day = Math.max(...basis.map((o) => o.day)); a.enoughSpend = enough.length > 0; }
  }
  return out;
}

export interface CriticView { passed: boolean; specificity: number; attempts: number; claims: { claim: string; supported: boolean }[]; problems: string[]; note: string | null }
export function criticView(ad: Row<"ads">): CriticView | null {
  const c = ad.critic as unknown as CriticVerdict | null;
  if (!c) return null;
  return {
    passed: c.pass, specificity: c.specificity, attempts: ad.critic_attempts, claims: c.claims.map(({ claim, supported }) => ({ claim, supported })),
    problems: [...c.bannedPhrases.map((p) => `Uses "${p}"`), ...(c.swapTest.pass ? [] : [c.swapTest.reason]), ...(c.visual?.artifacts ?? []), ...c.policyRisks.map((r) => r.risk)], note: c.note || null,
  };
}
