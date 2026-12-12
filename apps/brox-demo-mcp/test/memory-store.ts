import type { NewStudy, Store, StudyRow, Twin, TwinReply } from "../src/types.ts";

type Held = StudyRow & { owner: string | null; beatAt: number | null; input: NewStudy["input"] };
export interface MemoryStore extends Store { data: { twins: Map<string, Twin>; studies: Map<string, Held>; replies: Map<string, TwinReply[]> } }

/** Follows the same rules as the Postgres store. test/store.test.ts runs one set of checks against both. */
export function createMemoryStore(priors: { key: string; label: string; prior: number }[] = [{ key: "skincare", label: "Skincare", prior: 0.85 }, { key: "fitness", label: "Fitness", prior: 0.85 }, { key: "restaurants", label: "Restaurants", prior: 0.5 }]): MemoryStore {
  const twins = new Map<string, Twin>();
  const studies = new Map<string, Held>();
  const replies = new Map<string, TwinReply[]>();
  const open = (s: Held | undefined): s is Held => s !== undefined && (s.status === "queued" || s.status === "running");
  const copy = <T>(v: T): T => structuredClone(v);
  const head = ({ owner: _o, beatAt: _b, input: _i, ...s }: Held): StudyRow => copy(s);
  return {
    data: { twins, studies, replies },
    async ping() {},
    async members() { return [...twins.values()].map((t) => ({ audienceKey: t.audienceKey, panelName: t.panelName, sector: t.sector, age: t.plan.age, country: t.plan.country, interests: t.plan.interests, ready: t.profile !== null })); },
    async panel(key) { return copy([...twins.values()].filter((t) => t.audienceKey === key).sort((a, b) => a.plan.position - b.plan.position)); },
    async twins(refs) { return copy(refs.flatMap((r) => twins.get(r) ?? [])); },
    async addTwins(list) { for (const t of list) if (!twins.has(t.ref)) twins.set(t.ref, copy(t)); },
    async saveProfile(ref, profile) { const t = twins.get(ref)!; t.profile ??= copy(profile); return copy(t); },
    async createStudy({ idempotencyKey: _k, input, ...s }, owner) {
      const there = studies.get(s.id);
      if (there) return { study: head(there), created: false };
      const made: Held = { ...copy(s), input: copy(input), status: "queued", progress: 0, result: null, error: null, attempts: 1, owner, beatAt: Date.now() };
      studies.set(s.id, made);
      return { study: head(made), created: true };
    },
    async study(id) { const s = studies.get(id); return s ? head(s) : null; },
    async studyInput(id) { return copy(studies.get(id)?.input ?? null); },
    async reopen(id, owner) { const s = studies.get(id); if (s?.status !== "failed") return false; Object.assign(s, { status: "queued", owner, beatAt: Date.now(), attempts: 1, error: null }); return true; },
    async claimStale(owner, before) {
      const left = [...studies.values()].filter((s) => open(s) && (s.beatAt === null || s.beatAt < before.getTime()));
      for (const s of left) Object.assign(s, { owner, beatAt: Date.now(), attempts: s.attempts + 1 });
      return left.map(head);
    },
    async beat(id, owner, now) { const s = studies.get(id); if (open(s) && s.owner === owner) Object.assign(s, now, { beatAt: Date.now() }); },
    async release(owner) { for (const s of studies.values()) if (open(s) && s.owner === owner) Object.assign(s, { beatAt: null, attempts: Math.max(0, s.attempts - 1) }); },
    async finish(id, owner, end) { const s = studies.get(id); if (open(s) && s.owner === owner) Object.assign(s, copy(end), end.status === "complete" ? { progress: 1, error: null } : {}); },
    async saveReply(id, r) { const list = replies.get(id) ?? []; if (!list.some((x) => x.twinRef === r.twinRef)) replies.set(id, [...list, copy(r)]); },
    async replies(id) { return copy(replies.get(id) ?? []); },
    async sectorPrior(sector) {
      if (!priors.length) return null;
      const typical = priors.map((p) => p.prior).sort((a, b) => a - b)[Math.floor(priors.length / 2)]!;
      const row = priors.find((p) => p.key === sector.toLowerCase());
      return row ? { label: row.label, prior: row.prior, typical, known: true } : { label: sector, prior: typical, typical, known: false };
    },
    async platformNames() { return { meta: "Meta", tiktok: "TikTok" }; },
  };
}
