import "server-only";
import { cache } from "react";
import { AdFormat, CampaignPlan, Platform, VideoScript, VisualSpec, type ConceptDraft, type LineageResponse } from "@marketone/core";
import { ok, serviceDb } from "@/server/db.ts";
import { requireAd, requireCampaign, requireWorkspace } from "@/server/access.ts";
import { sourceFor } from "@/server/clock.ts";
import type { Role } from "@/server/contract.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { rulesFor } from "@/server/connectors.ts";
import { signedUrl } from "@/server/media.ts";
import { rpc } from "@/server/rpc.ts";
import { capOf } from "./context.ts";
import { TASTE } from "./record.ts";
import { buttonLabel, buttonsFor, maxFor } from "./limits.ts";
import { localLineage } from "./lineage-fallback.ts";
import { generationSettings } from "./settings.ts";
import { adCards, adResults, criticView, ideaView, judgeRound, studyView, type AdCard, type AdResults, type CriticView, type IdeaView, type JudgeRound, type StudyView } from "./views.ts";

const canEdit = (role: Role) => role !== "viewer";

export interface GalleryGroup {
  id: string; name: string; description: string; isTest: boolean;
  /** Ads that will run: ready or approved, best first. */
  picked: AdCard[]; runnerUps: AdCard[]; inProgress: AdCard[]; setAside: AdCard[];
  /** Ideas that were never built, with the reason. Any of them can be made into an ad. */
  ideas: IdeaView[]; studies: StudyView[];
}
export interface GenericView { status: "none" | "running" | "ready" | "failed"; request: string | null; headline: string | null; body: string | null; button: string | null; imageUrl: string | null; error: string | null }
export interface GalleryView {
  campaign: { id: string; name: string; status: string; goal: string; currency: string; error: string | null; isLaunched: boolean };
  platforms: Platform[]; groups: GalleryGroup[]; counts: { wanted: number; ready: number; approved: number; generating: number; failed: number };
  spend: { usd: number; capUsd: number }; generic: GenericView;
  /** Set when some ads use the brand's own photos because new pictures could not be made. */
  retryImages: { adIds: string[]; text: string } | null;
  warnings: { groupId: string; groupName: string; text: string }[]; canEdit: boolean;
}

/** Everything the ads step of a campaign shows, grouped by who the ads are for. */
export async function loadGallery(campaignId: string): Promise<GalleryView> {
  const { campaign, workspace, role } = await requireCampaign(campaignId);
  const db = serviceDb();
  const [groups, ads, concepts, studies, launched, spent, platforms] = await Promise.all([
    db.from("audience_groups").select("*").eq("campaign_id", campaign.id).neq("status", "merged").order("position").then(ok),
    db.from("ads").select("*").eq("campaign_id", campaign.id).neq("status", "archived").order("created_at").then(ok),
    db.from("concepts").select("*").eq("campaign_id", campaign.id).order("score", { ascending: false, nullsFirst: false }).then(ok),
    db.from("brox_studies").select("*").eq("campaign_id", campaign.id).order("round").then(ok),
    db.from("platform_entities").select("ad_id").eq("campaign_id", campaign.id).eq("level", "ad").then(ok),
    rpc("generation_spend", { p_workspace: workspace.id, p_campaign: campaign.id }),
    db.from("campaign_platforms").select("platform, status").eq("campaign_id", campaign.id).then(ok),
  ]);
  const cards = await adCards(db, ads ?? [], { liveAdIds: new Set((launched ?? []).flatMap((e) => e.ad_id ?? [])) });
  const plan = CampaignPlan.safeParse(campaign.plan);
  const built = new Set((ads ?? []).map((a) => a.concept_id));
  const order = (a: AdCard, b: AdCard) => (a.judge?.rank ?? 99) - (b.judge?.rank ?? 99) || a.createdAt.localeCompare(b.createdAt);
  const view = (groups ?? []).map((g): GalleryGroup => {
    const mine = cards.filter((c) => c.groupId === g.id);
    return {
      id: g.id, name: g.name, description: g.description, isTest: g.is_test,
      picked: mine.filter((c) => c.status === "ready" || c.status === "approved").sort(order), runnerUps: mine.filter((c) => c.status === "runner_up").sort(order),
      inProgress: mine.filter((c) => c.status === "generating"), setAside: mine.filter((c) => c.status === "declined" || c.status === "failed"),
      ideas: (concepts ?? []).filter((c) => c.group_id === g.id && !built.has(c.id)).map(ideaView), studies: (studies ?? []).filter((s) => s.group_id === g.id).map(studyView),
    };
  });
  const shown = new Set(view.map((g) => g.id));
  const mine = cards.filter((c) => shown.has(c.groupId));
  const settings = generationSettings(workspace, plan.success ? plan.data.size : "standard");
  const own = mine.filter((c) => c.notice?.canRetry && c.notice.code !== "cap" && c.status !== "declined");
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, goal: campaign.goal, currency: campaign.currency, error: campaign.error, isLaunched: (launched ?? []).length > 0 },
    platforms: (platforms ?? []).filter((p) => p.status !== "excluded").map((p) => Platform.parse(p.platform)), groups: view,
    counts: { wanted: view.length * (plan.success ? plan.data.adsPerGroup : 3), ready: mine.filter((c) => c.status === "ready").length, approved: mine.filter((c) => c.status === "approved").length, generating: mine.filter((c) => c.status === "generating").length, failed: mine.filter((c) => c.status === "failed").length },
    spend: { usd: Number(spent[0]?.campaign_total ?? 0), capUsd: capOf(workspace, campaign, settings) }, generic: await genericView(campaign.compare_generic, campaign.request_text),
    retryImages: own.length ? { adIds: own.map((c) => c.id), text: own.length === 1 ? "One ad was finished without a new picture." : `${own.length} ads were finished without new pictures.` } : null,
    warnings: (studies ?? []).filter((s) => s.status === "complete" && s.summary && s.round === 1).map((s) => ({ groupId: s.group_id, groupName: view.find((g) => g.id === s.group_id)?.name ?? "", text: s.summary as string })), canEdit: canEdit(role),
  };
}

async function genericView(saved: unknown, request: string | null): Promise<GenericView> {
  const g = (saved ?? null) as { status?: GenericView["status"]; request?: string; headline?: string; body?: string; button?: string; imagePath?: string | null; error?: string | null } | null;
  return { status: g?.status ?? "none", request: g?.request ?? request, headline: g?.headline ?? null, body: g?.body ?? null, button: g?.button ?? null, imageUrl: await signedUrl(g?.imagePath ?? null), error: g?.error ?? null };
}

export interface AdDetail {
  ad: AdCard; campaign: { id: string; name: string; status: string; currency: string; isLaunched: boolean }; group: { id: string; name: string; description: string };
  recipe: {
    idea: { angle: string; hook: string; offer: string; visualIdea: string; explores: boolean; buyerPhrase: string | null; answersObjection: string | null } | null;
    framework: { key: string; name: string; description: string } | null;
    facts: { id: string; kind: string; text: string; quote: string | null; sourceUrl: string | null; addedByYou: boolean }[];
    phrases: { kind: string; text: string; sourceUrl: string | null; fromTwins: boolean }[];
    references: { id: string; title: string; url: string | null; takeaway: string }[];
    look: VisualSpec | null; script: VideoScript | null;
    made: { id: string; kind: string; aspect: string | null; model: string; task: string | null; seed: number | null; costUsd: number; prompt: string | null }[];
    prompts: { key: string; version: number }[]; costUsd: number; traits: Record<string, unknown> | null;
  };
  judge: JudgeRound[]; critic: CriticView | null; results: AdResults | null;
  lineage: { source: "memory" | "app"; graph: LineageResponse };
  edits: { id: string; field: string; instruction: string | null; before: unknown; after: unknown; at: string }[];
  versions: { id: string; name: string; version: number; status: string; createdAt: string }[];
  /** What each platform allows, for counters and the button list while editing. */
  limits: Partial<Record<Platform, { headline: number | null; body: number | null; buttons: { value: string; label: string }[] }>>; canEdit: boolean;
}

/** One ad with the full story of how it was made and how it is doing. */
export async function loadAd(adId: string): Promise<AdDetail> {
  const { ad, workspace, role } = await requireAd(adId);
  const db = serviceDb();
  const source = await sourceFor(workspace.id);
  const [campaign, group, concept, assets, facts, scores, edits, versions, launched, costs, refs, results] = await Promise.all([
    db.from("campaigns").select("id, name, status, currency, goal").eq("id", ad.campaign_id).single().then(ok), db.from("audience_groups").select("id, name, description").eq("id", ad.group_id).single().then(ok),
    ad.concept_id ? db.from("concepts").select("*").eq("id", ad.concept_id).maybeSingle().then(ok) : null,
    db.from("assets").select("*").eq("ad_id", ad.id).eq("status", "ready").not("model_id", "is", null).order("created_at").then(ok),
    ad.fact_ids.length ? db.from("facts").select("*").in("id", ad.fact_ids).then(ok) : [],
    db.from("judge_scores").select("*, brox_studies (*)").or(`ad_id.eq.${ad.id}${ad.concept_id ? `,concept_id.eq.${ad.concept_id}` : ""}`).order("round", { ascending: false }).then(ok),
    db.from("ad_edits").select("*").eq("ad_id", ad.id).neq("field", TASTE).order("created_at", { ascending: false }).limit(50).then(ok),
    db.from("ads").select("id, name, version, status, created_at").or(`id.eq.${ad.based_on_ad_id ?? ad.id},based_on_ad_id.eq.${ad.based_on_ad_id ?? ad.id}`).order("version").then(ok),
    db.from("platform_entities").select("ad_id").eq("campaign_id", ad.campaign_id).eq("level", "ad").then(ok),
    db.from("usage_costs").select("cost_usd").eq("ad_id", ad.id).then(ok),
    db.from("design_references").select("*").or(`ad_id.eq.${ad.id}${ad.concept_id ? `,concept_id.eq.${ad.concept_id}` : ""}`).then(ok),
    adResults(db, [ad.id], source),
  ]);
  const live = new Set((launched ?? []).flatMap((e) => e.ad_id ?? []));
  const [card] = await adCards(db, [ad], { liveAdIds: live });
  const draft = (concept?.draft ?? null) as unknown as ConceptDraft | null;
  const said = [draft?.buyerPhrase ? { kind: "phrase", text: draft.buyerPhrase } : null, draft?.answersObjection ? { kind: "objection", text: draft.answersObjection } : null].filter((p): p is { kind: string; text: string } => p !== null);
  const [framework, sources, graph] = await Promise.all([
    concept?.framework_key ? db.from("frameworks").select("key, name, description").eq("key", concept.framework_key).maybeSingle().then(ok) : null,
    said.length ? db.from("phrases").select("text, source_url, source_type").eq("brand_id", ad.brand_id).in("text", said.map((p) => p.text)).then(ok) : [],
    lineageOf(workspace.id, ad.id),
  ]);
  const limits = Object.fromEntries(await Promise.all((card as AdCard).platforms.map(async (p) => {
    const rules = await rulesFor(p), goal = campaign?.goal ?? "";
    return [p, { headline: maxFor(rules, goal, "headline"), body: maxFor(rules, goal, "body"), buttons: buttonsFor(rules, goal).values.map((value) => ({ value, label: buttonLabel(value) })) }] as const;
  })));
  const seen = new Set<string>();
  return {
    limits, ad: card as AdCard, campaign: { id: ad.campaign_id, name: campaign?.name ?? "", status: campaign?.status ?? "", currency: campaign?.currency ?? workspace.currency, isLaunched: live.size > 0 }, group: group as AdDetail["group"],
    recipe: {
      idea: draft ? { angle: draft.angle, hook: draft.hook, offer: draft.offer, visualIdea: draft.visualIdea, explores: draft.explores, buyerPhrase: draft.buyerPhrase ?? null, answersObjection: draft.answersObjection ?? null } : null, framework,
      facts: (facts ?? []).map((f) => ({ id: f.id, kind: f.kind, text: f.text, quote: f.quote, sourceUrl: f.source_url, addedByYou: f.source === "user" })),
      phrases: said.map((p) => { const s = sources?.find((x) => x.text === p.text); return { ...p, sourceUrl: s?.source_url ?? null, fromTwins: s?.source_type === "twin" }; }),
      references: (refs ?? []).filter((r) => !seen.has(r.reference_id) && seen.add(r.reference_id)).map((r) => ({ id: r.reference_id, title: r.title, url: r.source_url, takeaway: r.takeaway })),
      look: VisualSpec.safeParse(ad.visual_spec).data ?? null, script: VideoScript.safeParse(ad.video_script).data ?? null,
      made: (assets ?? []).map((a) => ({ id: a.id, kind: a.kind, aspect: a.aspect, model: a.model_id as string, task: a.task, seed: a.seed, costUsd: Number(a.cost_usd), prompt: a.prompt })),
      prompts: Object.entries((ad.prompt_versions ?? {}) as Record<string, number>).map(([key, version]) => ({ key, version })), costUsd: (costs ?? []).reduce((s, c) => s + Number(c.cost_usd), 0), traits: (ad.traits ?? null) as Record<string, unknown> | null,
    },
    judge: (scores ?? []).filter((s) => s.brox_studies).map((s) => judgeRound(s, s.brox_studies)), critic: criticView(ad), results: results.get(ad.id) ?? null, lineage: graph,
    edits: (edits ?? []).map((e) => ({ id: e.id, field: e.field, instruction: e.instruction, before: e.before, after: e.after, at: e.created_at })),
    versions: (versions ?? []).map((v) => ({ id: v.id, name: v.name, version: v.version, status: v.status, createdAt: v.created_at })), canEdit: canEdit(role),
  };
}

/** The recipe as the memory graph holds it. When the graph is down or has not caught up yet, the same shape is built from our own rows. */
async function lineageOf(workspaceId: string, adId: string): Promise<AdDetail["lineage"]> {
  const late = new Promise<null>((r) => setTimeout(() => r(null), 1500));
  const graph = await Promise.race([integrationsFor(workspaceId).then((ai) => ai.memory.lineage(workspaceId, adId)).catch(() => null), late]);
  return graph && graph.nodes.length ? { source: "memory", graph } : { source: "app", graph: await localLineage(serviceDb(), adId) };
}

export interface LibraryFilter { status?: AdCard["status"] | "all"; platform?: Platform; format?: AdFormat; campaignId?: string; search?: string; sort?: "newest" | "best"; page?: number }
export interface LibraryView { ads: (AdCard & { campaignName: string; groupName: string; results: AdResults | null })[]; total: number; page: number; pages: number; campaigns: { id: string; name: string }[]; canEdit: boolean }
const PAGE = 24;

/** Every ad this brand has made, across campaigns. */
export async function loadLibrary(filter: LibraryFilter = {}): Promise<LibraryView> {
  const { workspace, brand, role } = await requireWorkspace();
  const db = serviceDb();
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  let q = db.from("ads").select("*, campaigns (name), audience_groups (name)", { count: "exact" }).eq("workspace_id", workspace.id);
  if (brand) q = q.eq("brand_id", brand.id);
  q = filter.status && filter.status !== "all" ? q.eq("status", filter.status) : q.in("status", ["ready", "approved", "runner_up"]);
  if (filter.format) q = q.eq("format", AdFormat.parse(filter.format));
  if (filter.campaignId && /^[0-9a-f-]{36}$/i.test(filter.campaignId)) q = q.eq("campaign_id", filter.campaignId);
  if (filter.platform) q = q.not(`copy->platforms->${Platform.parse(filter.platform)}`, "is", null);
  if (filter.search?.trim()) q = q.ilike("name", `%${filter.search.trim().replace(/[%_\\]/g, "\\$&").slice(0, 80)}%`);
  q = filter.sort === "best" ? q.order("judge_score", { ascending: false, nullsFirst: false }) : q.order("created_at", { ascending: false });
  const [{ data, count, error }, campaigns, source] = await Promise.all([
    q.order("id").range((page - 1) * PAGE, page * PAGE - 1), db.from("campaigns").select("id, name").eq("workspace_id", workspace.id).neq("status", "draft").order("created_at", { ascending: false }).limit(100).then(ok), sourceFor(workspace.id),
  ]);
  if (error && error.code !== "PGRST103") throw new Error(`Database: ${error.message}`);
  const rows = data ?? [];
  const ids = rows.map((r) => r.id);
  const live = ids.length ? ok(await db.from("platform_entities").select("ad_id").in("ad_id", ids)) : [];
  const [cards, results] = await Promise.all([adCards(db, rows, { liveAdIds: new Set((live ?? []).flatMap((e) => e.ad_id ?? [])) }), adResults(db, ids, source)]);
  return {
    ads: cards.map((c, i) => ({ ...c, campaignName: rows[i]?.campaigns?.name ?? "", groupName: rows[i]?.audience_groups?.name ?? "", results: results.get(c.id) ?? null })), total: count ?? 0, page, pages: Math.max(1, Math.ceil((count ?? 0) / PAGE)), campaigns: campaigns ?? [], canEdit: canEdit(role),
  };
}

/** For pages that only need to know whether a campaign is still being made. */
export const loadGenerationState = cache(async (campaignId: string): Promise<{ status: string; error: string | null }> => {
  const { campaign } = await requireCampaign(campaignId);
  return { status: campaign.status, error: campaign.error };
});
