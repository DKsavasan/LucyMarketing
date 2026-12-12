import { AdTraits, LineagePayload, MemoryKind, OutcomePayload, type LineageResponse, type RecallResponse } from "@marketone/core";
import { z } from "zod";
import { callVendor } from "../lib/call.ts";
import { IntegrationError, type IntegrationConfig, type IntegrationDeps, type MemoryClient } from "../types.ts";

type Branch = "demo" | "main";
interface Store {
  keys: Map<string, string>; lineage: Map<string, LineagePayload>; platformAds: Record<string, unknown>[]; outcomes: Map<string, OutcomePayload>;
  insights: RecallResponse["insights"]; objections: Map<string, number>; phrases: Map<string, number>; runs: { round: number; items: { itemId: string; rank: number }[] }[]; commits: LineageResponse["commits"];
}
interface Workspace { branch: Branch; demo: Store; main: Store }

const empty = (): Store => ({ keys: new Map(), lineage: new Map(), platformAds: [], outcomes: new Map(), insights: [], objections: new Map(), phrases: new Map(), runs: [], commits: [] });

/** Kept on globalThis so every client in the process, and every reload in development, sees the same memory. */
const workspaces: Map<string, Workspace> = ((globalThis as { __memoryDouble?: Map<string, Workspace> }).__memoryDouble ??= new Map());
const at = (id: string): Workspace => { let w = workspaces.get(id); if (!w) workspaces.set(id, (w = { branch: "demo", demo: empty(), main: empty() })); return w; };
const add = (m: Map<string, number>, words: unknown) => { for (const w of Array.isArray(words) ? words : []) if (typeof w === "string" && w) m.set(w, (m.get(w) ?? 0) + 1); };
const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The two payloads the service reads that have no schema in core. */
const BroxRunPayload = z.object({ studyId: z.string(), round: z.number().int(), items: z.array(z.object({ targetId: z.string(), rank: z.number().nullish(), objections: z.array(z.string()).default([]) })) });
const InsightPayload = z.object({ insightId: z.string(), brandId: z.string(), text: z.string(), adIds: z.array(z.string()).default([]) });

export function createMemoryDouble(_config: IntegrationConfig, deps: IntegrationDeps): MemoryClient {
  const run = async <T>(task: string, workspaceId: string | null, make: () => T): Promise<T> => (await callVendor(deps, { vendor: "memory", task, ctx: { workspaceId }, timeoutMs: 5_000, retries: 0, run: async () => ({ value: make() }) })).value;
  return {
    send: ({ idempotencyKey, workspaceId, source, kind, payload, occurredAt }) => run(kind, workspaceId, () => {
      const known = MemoryKind.safeParse(kind);
      if (!known.success) throw bad(`Unknown memory kind "${kind}"`);
      const s = at(workspaceId)[source === "real" ? "main" : "demo"];
      const earlier = s.keys.get(idempotencyKey);
      if (earlier) return { applied: false, commit: earlier };
      write(s, known.data, payload, occurredAt);
      const commit = `c${String(s.commits.length + 1).padStart(6, "0")}`;
      s.keys.set(idempotencyKey, commit);
      s.commits.push({ id: commit, at: occurredAt, message: `${known.data} ${idempotencyKey}` });
      return { applied: true, commit };
    }),
    recall: (req) => run("recall", req.workspaceId, () => recall(at(req.workspaceId), req)),
    lineage: (workspaceId, adId) => run("lineage_read", workspaceId, () => { const w = at(workspaceId); return graph(w[w.branch], w.branch, adId); }),
    gradeJudge: ({ workspaceId, sector, campaignId }) => run("grade_judge", workspaceId, () => {
      const w = at(workspaceId);
      const s = w[w.branch];
      const results = latest(s);
      const ours = [...s.lineage.values()].filter((l) => l.campaignId === campaignId && results.has(l.adId)).map((l) => l.adId);
      return [1, 2].flatMap((roundNo) => {
        const rank = new Map(s.runs.filter((r) => r.round === roundNo).flatMap((r) => r.items.map((i) => [i.itemId, i.rank] as const)));
        const idOf = (adId: string) => (roundNo === 1 ? s.lineage.get(adId)!.concept.id : adId);
        const pairs = ours.flatMap((a, i) => ours.slice(i + 1).map((b) => [a, b] as const)).filter(([a, b]) => rank.has(idOf(a)) && rank.has(idOf(b)) && rank.get(idOf(a)) !== rank.get(idOf(b)));
        if (pairs.length === 0) return [];
        const right = pairs.filter(([a, b]) => (rank.get(idOf(a))! < rank.get(idOf(b))!) === (results.get(a)!.index > results.get(b)!.index)).length;
        const matchRate = round(right / pairs.length);
        return [{ scope: { sector, platform: "all", round: roundNo }, comparisons: pairs.length, matchRate, weight: round(0.5 + (matchRate - 0.5) * Math.min(1, pairs.length / 20)) }];
      });
    }),
    setMode: (workspaceId, branch) => run("mode", workspaceId, () => { at(workspaceId).branch = branch; }),
    resetDemo: (workspaceId) => run("reset_demo", workspaceId, () => {
      const w = at(workspaceId);
      if (w.branch === "main") throw bad("Refusing to empty the main branch");
      w.demo = empty();
    }),
    embed: (texts) => run("embed", null, () => texts.map(embedText)),
    health: async () => ({ ok: true, turingdb: false, detail: "Test double, kept in memory" }),
  };
}

const bad = (message: string) => new IntegrationError({ vendor: "memory", kind: "invalid_input", message, plain: "The request was not accepted." });

function write(s: Store, kind: MemoryKind, payload: unknown, occurredAt: string) {
  if (kind === "lineage") { const l = must(LineagePayload, payload); s.lineage.set(l.adId, l); add(s.phrases, l.phrases.map((p) => p.text)); }
  else if (kind === "outcome") { const o = must(OutcomePayload, payload); s.outcomes.set(o.outcomeId, o); }
  else if (kind === "platform_ads") s.platformAds.push(...(Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[]);
  else if (kind === "brox_run") { const r = must(BroxRunPayload, payload); s.runs.push({ round: r.round, items: r.items.map((i) => ({ itemId: i.targetId, rank: i.rank ?? 0 })) }); for (const i of r.items) add(s.objections, i.objections); }
  else if (kind === "insight") { const i = must(InsightPayload, payload); s.insights.push({ id: i.insightId, text: i.text, evidence: i.adIds, createdAt: occurredAt }); }
}

function must<S extends z.ZodType>(schema: S, payload: unknown): z.infer<S> {
  const r = schema.safeParse(payload);
  if (!r.success) throw bad(z.prettifyError(r.error).slice(0, 300));
  return r.data;
}

/** The last result per ad that had enough spend to mean something. */
function latest(s: Store): Map<string, OutcomePayload> {
  const out = new Map<string, OutcomePayload>();
  for (const o of s.outcomes.values()) if (o.enoughSpend && o.day >= (out.get(o.adId)?.day ?? 0)) out.set(o.adId, o);
  return out;
}

const TRAITS = ["hookType", "format", "style", "angle", "framework", "hasPerson", "hasPrice", "hasProof", "realProductPhoto", "concreteOffer"] as const;

function recall(w: Workspace, req: Parameters<MemoryClient["recall"]>[0]): RecallResponse {
  const s = w[w.branch];
  const ads = [...latest(s)].flatMap(([adId, o]) => {
    const l = s.lineage.get(adId);
    return l && l.brandId === req.brandId && (!req.audience || l.group.name === req.audience || l.groupId === req.audience) && (!req.platforms.length || req.platforms.includes(o.platform)) && (!req.goal || l.campaign.goal === req.goal) ? [{ l, o }] : [];
  });
  const groups = new Map<string, { trait: string; value: string; scores: number[]; platforms: Set<string> }>();
  for (const { l, o } of ads) for (const trait of TRAITS) {
    const value = String(l.traits[trait]);
    const key = `${trait}|${value}`;
    const g = groups.get(key) ?? { trait, value, scores: [], platforms: new Set<string>() };
    g.scores.push(o.index); g.platforms.add(o.platform); groups.set(key, g);
  }
  const results = [...groups.values()].map((g) => ({ trait: g.trait, value: g.value, ads: g.scores.length, wins: g.scores.filter((n) => n > 1).length, index: round(g.scores.reduce((a, b) => a + b, 0) / g.scores.length), platforms: [...g.platforms] }));
  const used = new Set([...s.lineage.values()].filter((l) => l.brandId === req.brandId).flatMap((l) => TRAITS.map((t) => `${t}|${String(l.traits[t])}`)));
  const options = { hookType: AdTraits.shape.hookType.options, style: AdTraits.shape.style.options, format: AdTraits.shape.format.options } as Record<string, readonly string[]>;
  return {
    branch: w.branch, adsSeen: ads.length,
    winning: results.filter((r) => r.index > 1.02).sort((a, b) => b.index - a.index).slice(0, 8), losing: results.filter((r) => r.index < 0.98).sort((a, b) => a.index - b.index).slice(0, 8),
    untried: Object.entries(options).flatMap(([trait, values]) => values.filter((v) => !used.has(`${trait}|${v}`)).map((value) => ({ trait, value }))),
    insights: s.insights.slice(-10).reverse(), objections: top(s.objections, 8), phrases: top(s.phrases, 12),
    topAds: ads.sort((a, b) => b.o.index - a.o.index).slice(0, 5).map(({ l, o }) => ({ adId: l.adId, hook: l.concept.hook, index: o.index })),
  };
}

function graph(s: Store, branch: Branch, adId: string): LineageResponse | null {
  const l = s.lineage.get(adId);
  if (!l) return null;
  const nodes: LineageResponse["nodes"] = [];
  const edges: LineageResponse["edges"] = [];
  const node = (id: string, label: string, title: string, detail: Record<string, unknown> = {}) => { if (!nodes.some((n) => n.id === id)) nodes.push({ id, label, title, detail }); return id; };
  const link = (from: string, type: string, to: string) => edges.push({ from, to, type });
  const ad = node(l.adId, "Ad", l.concept.hook, { version: l.version, ...l.traits });
  const campaign = node(l.campaignId, "Campaign", l.campaign.name, { goal: l.campaign.goal });
  link(campaign, "FOR", node(l.brandId, "Brand", "Brand"));
  const group = node(l.groupId, "AudienceGroup", l.group.name, { description: l.group.description });
  link(campaign, "HAS_GROUP", group);
  const concept = node(l.concept.id, "Concept", l.concept.angle, { ...l.concept });
  link(concept, "FOR", group); link(ad, "IN_GROUP", group); link(ad, "FROM_CONCEPT", concept);
  link(ad, "FOLLOWS", node(`framework:${l.framework.key}`, "Framework", l.framework.name, { version: l.framework.version }));
  for (const f of l.facts) link(ad, "USES_FACT", node(f.id, "Fact", f.text, { sourceUrl: f.sourceUrl ?? null }));
  for (const p of l.phrases) link(ad, "USES_PHRASE", node(`phrase:${p.text}`, "Phrase", p.text, { kind: p.kind }));
  for (const r of l.references) link(concept, "INSPIRED_BY", node(r.id, "Reference", r.title, { takeaway: r.takeaway }));
  for (const p of l.prompts) link(ad, "USED_PROMPT", node(`prompt:${p.templateKey}@${p.version}`, "PromptTemplate", p.templateKey, { version: p.version }));
  for (const a of l.assets) link(ad, "MADE_FROM", node(a.id, "Asset", a.kind, { ...a }));
  if (l.basedOnAdId) link(ad, "BASED_ON", node(l.basedOnAdId, "Ad", s.lineage.get(l.basedOnAdId)?.concept.hook ?? "Earlier ad"));
  for (const o of s.outcomes.values()) if (o.adId === adId) link(ad, "SCORED", node(o.outcomeId, "Outcome", `Day ${o.day} on ${o.platform}`, { ...o }));
  return { adId, branch, nodes, edges, commits: s.commits.slice(-20) };
}

/** 384 numbers like the real model. Texts that share words point the same way, which is enough for a sameness check. */
export function embedText(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  const bump = (token: string, weight: number) => { let h = 2166136261; for (const c of token) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); h >>>= 0; v[h % 384]! += (h & 1024 ? 1 : -1) * weight; };
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) { bump(w, 1); for (let i = 0; i + 3 <= w.length; i++) bump(w.slice(i, i + 3), 0.3); }
  const length = Math.hypot(...v);
  if (length === 0) v[0] = 1;
  return v.map((n) => n / (length || 1));
}
