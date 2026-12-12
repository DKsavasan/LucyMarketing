import { z } from "zod";
import { BroxStudyInput, type BroxStudy, type BroxTwinAnswer, type TwinProfileLlm } from "@marketone/core";
import type { CallContext } from "@marketone/integrations";

/** Whose spending the model calls belong to. Kept with the study, so one that is picked up after a restart is still charged to the right campaign. */
export const ChargeTo = z.object({ workspaceId: z.guid(), campaignId: z.guid().nullish() });
export type ChargeTo = z.infer<typeof ChargeTo>;
export const contextOf = (to: ChargeTo | undefined): CallContext => (to ? { workspaceId: to.workspaceId, campaignId: to.campaignId ?? null } : { workspaceId: null });

/** What a study was asked to do, as it is stored. */
export const StudyInput = BroxStudyInput.extend({ chargeTo: ChargeTo.optional() });
export type StudyInput = z.infer<typeof StudyInput>;

/** What is decided about a person in code, from a seed, before the language model writes the rest. */
export interface TwinPlan {
  position: number; age: number; country: string; interests: string[];
  stance: TwinProfileLlm["stance"]; scepticism: number; priceSensitivity: number; money: string; lifeEvent: string;
}
export interface Twin { ref: string; audienceKey: string; panelName: string; sector: string; plan: TwinPlan; profile: TwinProfileLlm | null }
export interface ReadyTwin extends Twin { profile: TwinProfileLlm }

export interface TwinReply { twinRef: string; itemOrder: string[]; gutReaction: string | null; answers: BroxTwinAnswer[] }
export type StudyResult = Pick<BroxStudy, "panel" | "confidence" | "items">;
export interface StudyRow {
  id: string; round: number; sector: string; itemIds: string[]; twinRefs: string[]; requested: number; matchQuality: number;
  status: BroxStudy["status"]; progress: number; result: StudyResult | null; error: string | null; attempts: number;
}
export interface NewStudy extends Pick<StudyRow, "id" | "round" | "sector" | "itemIds" | "twinRefs" | "requested" | "matchQuality"> { idempotencyKey: string; input: StudyInput }
export interface PanelMember { audienceKey: string; panelName: string; sector: string; age: number; country: string; interests: string[]; ready: boolean }
export interface SectorPrior { label: string; prior: number; typical: number; known: boolean }

/** Everything the server remembers. Backed by Postgres in production and by a map in tests. */
export interface Store {
  ping(): Promise<void>;
  members(): Promise<PanelMember[]>;
  panel(audienceKey: string): Promise<Twin[]>;
  twins(refs: string[]): Promise<Twin[]>;
  /** People who are already there are left as they are. */
  addTwins(twins: Twin[]): Promise<void>;
  /** The first profile saved for a person stays. Returns the person as stored. */
  saveProfile(ref: string, profile: TwinProfileLlm): Promise<Twin>;

  /** Creates the study for this process to run, or returns the one that already has the key. */
  createStudy(study: NewStudy, owner: string): Promise<{ study: StudyRow; created: boolean }>;
  study(id: string): Promise<StudyRow | null>;
  studyInput(id: string): Promise<StudyInput | null>;
  /** Puts a failed study back in the queue for this process. False when it was not failed. */
  reopen(id: string, owner: string): Promise<boolean>;
  /** Takes over open studies whose owner has gone quiet. */
  claimStale(owner: string, staleBefore: Date): Promise<StudyRow[]>;
  /** Says this process is still on it. beat and finish do nothing once another process has taken the study over. */
  beat(id: string, owner: string, now: { status: "queued" | "running"; progress: number }): Promise<void>;
  /** Gives this process's open studies back, ready to be claimed at once. */
  release(owner: string): Promise<void>;
  finish(id: string, owner: string, end: { status: "complete"; result: StudyResult } | { status: "failed"; error: string }): Promise<void>;
  saveReply(studyId: string, reply: TwinReply): Promise<void>;
  replies(studyId: string): Promise<TwinReply[]>;

  sectorPrior(sector: string): Promise<SectorPrior | null>;
  platformNames(): Promise<Record<string, string>>;
}

/** A mistake by the caller. The message is safe to send back. */
export class ToolError extends Error {}

export type Log = (event: string, detail?: Record<string, unknown>) => void;
