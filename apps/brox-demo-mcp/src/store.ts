import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { BroxTwinAnswer, TwinProfileLlm, TwinStance } from "@marketone/core";
import { must, ok, type Database, type Db, type Json } from "@marketone/core/db";
import { StudyInput, type NewStudy, type Store, type StudyResult, type StudyRow, type Twin, type TwinPlan } from "./types.ts";

type Table<Row, Optional extends keyof Row> = { Row: Row; Insert: Omit<Row, Optional> & Partial<Pick<Row, Optional>>; Update: Partial<Row>; Relationships: [] };
type Stamp = string | null;
type TwinRecord = { ref: string; audience_key: string; position: number; panel_name: string; sector: string; age: number; country: string; interests: string[]; plan: Json; profile: Json; created_at: string; profiled_at: Stamp };
type StudyRecord = {
  id: string; idempotency_key: string; round: number; sector: string; input: Json; item_ids: string[]; twin_refs: string[]; requested: number; match_quality: number;
  status: string; progress: number; result: Json; error: string | null; owner: string | null; heartbeat_at: Stamp; attempts: number; created_at: string; completed_at: Stamp;
};
type AnswerRecord = { study_id: string; twin_ref: string; item_order: string[]; gut_reaction: string | null; answers: Json; created_at: string };
type Own = {
  broxdemo_twins: Table<TwinRecord, "interests" | "profile" | "created_at" | "profiled_at">;
  broxdemo_studies: Table<StudyRecord, "status" | "progress" | "result" | "error" | "owner" | "heartbeat_at" | "attempts" | "created_at" | "completed_at">;
  broxdemo_answers: Table<AnswerRecord, "gut_reaction" | "created_at">;
};
type Shared = Database["public"];
/** The app's generated types plus this server's own three tables, whether or not they have been generated yet. */
export type BroxDb = SupabaseClient<{ public: Omit<Shared, "Tables"> & { Tables: Omit<Shared["Tables"], keyof Own> & Own } }>;
export const asBroxDb = (db: Db): BroxDb => db as unknown as BroxDb;

const Plan = z.object({ position: z.number(), age: z.number(), country: z.string(), interests: z.array(z.string()), stance: TwinStance, scepticism: z.number(), priceSensitivity: z.number(), money: z.string(), lifeEvent: z.string() }) satisfies z.ZodType<TwinPlan>;
const STUDY = "id, round, sector, item_ids, twin_refs, requested, match_quality, status, progress, result, error, attempts" as const;
const TWIN = "ref, audience_key, panel_name, sector, plan, profile" as const;
const OPEN = ["queued", "running"];
const PAGE = 1000;
const SECTOR_TTL_MS = 60_000;

const asJson = (value: unknown) => value as Json;
const toTwin = (r: Pick<TwinRecord, "ref" | "audience_key" | "panel_name" | "sector" | "plan" | "profile">): Twin => ({
  ref: r.ref, audienceKey: r.audience_key, panelName: r.panel_name, sector: r.sector, plan: Plan.parse(r.plan), profile: r.profile === null ? null : TwinProfileLlm.parse(r.profile),
});
const toStudy = (r: Pick<StudyRecord, "id" | "round" | "sector" | "item_ids" | "twin_refs" | "requested" | "match_quality" | "status" | "progress" | "result" | "error" | "attempts">): StudyRow => ({
  id: r.id, round: r.round, sector: r.sector, itemIds: r.item_ids, twinRefs: r.twin_refs, requested: r.requested, matchQuality: Number(r.match_quality),
  status: r.status as StudyRow["status"], progress: Number(r.progress), result: r.result as unknown as StudyResult | null, error: r.error, attempts: r.attempts,
});

export function createStore(db: BroxDb): Store {
  const twins = () => db.from("broxdemo_twins");
  const studies = () => db.from("broxdemo_studies");
  let sectors: { at: number; rows: { key: string; label: string; prior: number }[] } | null = null;

  return {
    async ping() { ok(await studies().select("id").limit(1)); },

    async members() {
      const out = [];
      for (let page = 0; page < 20; page++) {
        const rows = must(await twins().select("audience_key, panel_name, sector, age, country, interests, profiled_at").order("audience_key").order("position").range(page * PAGE, (page + 1) * PAGE - 1));
        out.push(...rows.map((r) => ({ audienceKey: r.audience_key, panelName: r.panel_name, sector: r.sector, age: r.age, country: r.country, interests: r.interests, ready: r.profiled_at !== null })));
        if (rows.length < PAGE) break;
      }
      return out;
    },
    async panel(audienceKey) { return must(await twins().select(TWIN).eq("audience_key", audienceKey).order("position")).map(toTwin); },
    async twins(refs) {
      const found = new Map(must(await twins().select(TWIN).in("ref", refs)).map((r) => [r.ref, toTwin(r)]));
      return refs.flatMap((r) => found.get(r) ?? []);
    },
    async addTwins(list) {
      ok(await twins().upsert(list.map((t) => ({
        ref: t.ref, audience_key: t.audienceKey, position: t.plan.position, panel_name: t.panelName, sector: t.sector, age: t.plan.age, country: t.plan.country, interests: t.plan.interests, plan: asJson(t.plan),
      })), { onConflict: "ref", ignoreDuplicates: true }));
    },
    async saveProfile(ref, profile) {
      ok(await twins().update({ profile: asJson(profile), profiled_at: new Date().toISOString() }).eq("ref", ref).is("profile", null));
      return toTwin(must(await twins().select(TWIN).eq("ref", ref).single()));
    },

    async createStudy(s: NewStudy, owner) {
      const made = must(await studies().upsert({
        id: s.id, idempotency_key: s.idempotencyKey, round: s.round, sector: s.sector, input: asJson(s.input), item_ids: s.itemIds, twin_refs: s.twinRefs, requested: s.requested, match_quality: s.matchQuality,
        owner, heartbeat_at: new Date().toISOString(), attempts: 1,
      }, { onConflict: "id", ignoreDuplicates: true }).select(STUDY));
      if (made[0]) return { study: toStudy(made[0]), created: true };
      return { study: toStudy(must(await studies().select(STUDY).eq("id", s.id).single())), created: false };
    },
    async study(id) { const r = ok(await studies().select(STUDY).eq("id", id).maybeSingle()); return r && toStudy(r); },
    async studyInput(id) { const r = ok(await studies().select("input").eq("id", id).maybeSingle()); return r && StudyInput.parse(r.input); },
    async reopen(id, owner) {
      return must(await studies().update({ status: "queued", owner, heartbeat_at: new Date().toISOString(), attempts: 1, error: null, completed_at: null }).eq("id", id).eq("status", "failed").select("id")).length === 1;
    },
    async claimStale(owner, staleBefore) {
      const quiet = `heartbeat_at.is.null,heartbeat_at.lt.${staleBefore.toISOString()}`;
      const left = must(await studies().select("id, attempts").in("status", OPEN).or(quiet).order("created_at").limit(20));
      const claimed = await Promise.all(left.map(async (s) => {
        // The conditions are checked again inside the update, so two processes can never both take the same study
        const r = ok(await studies().update({ owner, heartbeat_at: new Date().toISOString(), attempts: s.attempts + 1 }).eq("id", s.id).eq("attempts", s.attempts).in("status", OPEN).or(quiet).select(STUDY).maybeSingle());
        return r ? [toStudy(r)] : [];
      }));
      return claimed.flat();
    },
    async beat(id, owner, now) { ok(await studies().update({ status: now.status, progress: now.progress, heartbeat_at: new Date().toISOString() }).eq("id", id).eq("owner", owner).in("status", OPEN)); },
    async release(owner) {
      const mine = must(await studies().select("id, attempts").eq("owner", owner).in("status", OPEN));
      await Promise.all(mine.map(async (s) => ok(await studies().update({ heartbeat_at: null, attempts: Math.max(0, s.attempts - 1) }).eq("id", s.id).eq("owner", owner).in("status", OPEN))));
    },
    async finish(id, owner, end) {
      const patch = end.status === "complete" ? { result: asJson(end.result), progress: 1, error: null } : { error: end.error };
      ok(await studies().update({ status: end.status, completed_at: new Date().toISOString(), ...patch }).eq("id", id).eq("owner", owner).in("status", OPEN));
    },
    async saveReply(studyId, r) {
      ok(await db.from("broxdemo_answers").upsert({ study_id: studyId, twin_ref: r.twinRef, item_order: r.itemOrder, gut_reaction: r.gutReaction, answers: asJson(r.answers) }, { onConflict: "study_id,twin_ref", ignoreDuplicates: true }));
    },
    async replies(studyId) {
      const rows = must(await db.from("broxdemo_answers").select("twin_ref, item_order, gut_reaction, answers").eq("study_id", studyId));
      return rows.map((r) => ({ twinRef: r.twin_ref, itemOrder: r.item_order, gutReaction: r.gut_reaction, answers: z.array(BroxTwinAnswer).parse(r.answers) }));
    },

    async sectorPrior(sector) {
      if (!sectors || Date.now() - sectors.at > SECTOR_TTL_MS) sectors = { at: Date.now(), rows: must(await db.from("sectors").select("key, label, brox_prior")).map((r) => ({ key: r.key, label: r.label, prior: Number(r.brox_prior) })) };
      const { rows } = sectors;
      if (!rows.length) return null;
      const typical = rows.map((r) => r.prior).sort((a, b) => a - b)[Math.floor(rows.length / 2)]!;
      const wanted = sector.trim().toLowerCase();
      const row = rows.find((r) => r.key.toLowerCase() === wanted || r.label.toLowerCase() === wanted);
      return row ? { label: row.label, prior: row.prior, typical, known: true } : { label: sector, prior: typical, typical, known: false };
    },
    async platformNames() { return Object.fromEntries(must(await db.from("platforms").select("key, name")).map((r) => [r.key, r.name])); },
  };
}
