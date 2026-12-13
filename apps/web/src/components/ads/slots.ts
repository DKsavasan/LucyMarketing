import type { AdFormat } from "@marketone/core";
import type { GalleryGroup } from "@/server/generation/loaders.ts";
import type { AdCard } from "@/server/generation/views.ts";
import type { Audience, Reaction } from "./load.ts";

/** One place in a group's row. It starts as an idea and becomes the ad made from it, under the same id. */
export interface Slot { id: string; words: string; format: AdFormat; ad: AdCard | null; reaction: Reaction | null; /** Not going to be made, with what people held against it. */ dropped: boolean }
export type Phase = "writing" | "testing" | "making" | "picking";

export function slotsOf(group: GalleryGroup, audience: Audience): Slot[] {
  const { reactions, ideaOf, order } = audience, taken = new Set<string>();
  const ads = [...group.inProgress, ...group.picked, ...group.runnerUps, ...group.setAside.filter((a) => a.status === "failed")].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const made = ads.map((ad): Slot => {
    const idea = ideaOf[ad.id], id = idea && !taken.has(idea) ? idea : ad.id;
    taken.add(id);
    return { id, words: ad.headline, format: ad.format, ad, reaction: reactions[idea ?? ""] ?? reactions[ad.id] ?? null, dropped: ad.status === "failed" };
  });
  const picked = isPicked(group);
  const ideas = group.ideas.filter((i) => i.status !== "rejected").map((i): Slot => ({ id: i.id, words: i.hook, format: i.format, ad: null, reaction: reactions[i.id] ?? null, dropped: picked && i.status !== "selected" }));
  return [...made, ...ideas].sort((a, b) => (order[a.id] ?? 999) - (order[b.id] ?? 999));
}

/** The choice of what to make has been taken once no idea is waiting for it. One picture may be started before that. */
export const isPicked = (group: GalleryGroup): boolean => group.ideas.some((i) => i.status === "runner_up" || i.status === "selected") || (group.inProgress.length > 1 && !group.ideas.some((i) => i.status === "candidate"));
const isDrawn = (ad: AdCard): boolean => ad.format === "text" ? ad.copy !== null : ad.media.length > 0 && !ad.media.every((m) => m.isDraft);

export function phaseOf(group: GalleryGroup): Phase {
  if (group.studies.some((s) => s.round === 2)) return "picking";
  if (isPicked(group)) return "making";
  return group.studies.some((s) => s.round === 1 && s.status !== "failed") ? "testing" : "writing";
}

export interface Totals { phase: Phase; ideas: number; ads: number; drawn: number; films: number; people: number; answered: number; simulated: boolean }
/** The whole campaign in a few counts. Groups run side by side, so the one furthest behind names the moment. */
export function totalsOf(groups: GalleryGroup[], slots: Slot[][]): Totals {
  const order: Phase[] = ["writing", "testing", "making", "picking"], studies = groups.flatMap((g) => g.studies.filter((s) => s.round === 1)), ads = slots.flat().flatMap((s) => (s.ad && s.ad.status !== "failed" ? [s.ad] : []));
  return {
    phase: order[Math.min(...groups.map((g) => order.indexOf(phaseOf(g))), 3)] ?? "writing", ideas: slots.flat().length, ads: ads.length, drawn: ads.filter(isDrawn).length, films: ads.filter((a) => a.format === "video" && !a.media.some((m) => m.kind === "video")).length,
    people: studies.reduce((n, s) => n + (s.panel?.matched ?? 0), 0), answered: studies.length ? studies.reduce((n, s) => n + s.progress, 0) / Math.max(1, groups.length) : 0, simulated: groups.some((g) => g.studies.some((s) => s.simulated)),
  };
}
export { isDrawn };
