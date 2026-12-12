import type { CampaignPlan, ModelTask } from "@marketone/core";

/** model_registry.price for the tasks that making ads uses. */
export type Prices = Partial<Record<ModelTask, { unit: string; input?: number; output?: number }>>;
/** The numbers from the app's generation settings that decide how much gets made. */
export interface Workload { conceptsPerGroup: number; sparePerGroup: number; videosPerGroup: number; maxVideoSeconds: number; carouselFrames: number; panelSize: number; criticRetries: number }
export interface CostLine { key: "images" | "videos" | "judge" | "writing"; label: string; count: number; costUsd: number }
export interface CostEstimate {
  totalUsd: number; lines: CostLine[];
  campaignCapUsd: number; monthLeftUsd: number;
  /** Set when the cap is below what this plan needs, so making ads would stop part way. */
  overCap: "campaign" | "month" | null; note: string;
}

type Per = "group" | "ad" | "video";
/** Typical size of each writing job, in tokens read and written. Sizes, not prices: prices come from model_registry. */
const WRITING: { task: ModelTask; per: Per; read: number; write: number }[] = [
  { task: "concepts", per: "group", read: 9000, write: 3500 },
  { task: "visual_spec", per: "ad", read: 5000, write: 700 },
  { task: "copy", per: "ad", read: 6500, write: 900 },
  { task: "critic_fast", per: "ad", read: 2500, write: 250 },
  { task: "critic", per: "ad", read: 7000, write: 500 },
  { task: "trait_tag", per: "ad", read: 1500, write: 150 },
  { task: "video_script", per: "video", read: 6000, write: 800 },
];
const JUDGE: { task: ModelTask; read: number; write: number; rounds: number }[] = [
  { task: "twin_profile", read: 1200, write: 350, rounds: 1 },
  { task: "twin_answer", read: 4500, write: 1400, rounds: 2 },
];
/** One in four finished ads is expected to need a second try. */
const RETRY_SHARE = 0.25;
const VOICE_CHARS_PER_VIDEO = 250;
/** Share of still ads that become carousels when single images are allowed too. */
const CAROUSEL_SHARE = 0.25;

const round2 = (n: number) => Math.round(n * 100) / 100;
export const formatUsd = (n: number) => {
  const cents = n < 100 && !Number.isInteger(round2(n));
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
};

export interface EstimateInput { plan: Pick<CampaignPlan, "groups" | "adsPerGroup" | "formats">; work: Workload; prices: Prices; campaignCapUsd: number; monthLeftUsd: number }

/** What making this plan's ads should cost, before any of it is spent. */
export function estimateCost({ plan, work, prices, campaignCapUsd, monthLeftUsd }: EstimateInput): CostEstimate {
  const writingCost = (task: ModelTask, read: number, write: number) => ((prices[task]?.input ?? 0) * read + (prices[task]?.output ?? 0) * write) / 1_000_000;
  const made = (task: ModelTask) => prices[task]?.output || prices[task]?.input || 0;

  const groups = plan.groups.length;
  const visual = plan.formats.filter((f) => f !== "text");
  const ads = groups * (plan.adsPerGroup + work.sparePerGroup);
  const videosPerGroup = !visual.includes("video") ? 0 : visual.length === 1 ? plan.adsPerGroup + work.sparePerGroup : Math.min(work.videosPerGroup, plan.adsPerGroup);
  const videos = groups * videosPerGroup;
  const stills = visual.some((f) => f !== "video") ? ads - videos : 0;
  const carousels = visual.includes("carousel") ? Math.round(stills * (visual.includes("image") ? CAROUSEL_SHARE : 1)) : 0;
  const tries = 1 + Math.min(work.criticRetries, 1) * RETRY_SHARE;
  // Every video starts from a still, so it needs one picture too
  const pictures = Math.ceil((stills - carousels + carousels * work.carouselFrames + videos) * tries);
  const seconds = videos * work.maxVideoSeconds;

  const times: Record<Per, number> = { group: groups, ad: ads * tries, video: videos };
  const writing = WRITING.reduce((sum, w) => sum + times[w.per] * writingCost(w.task, w.read, w.write), 0);
  const judge = JUDGE.reduce((sum, j) => sum + groups * work.panelSize * j.rounds * writingCost(j.task, j.read, j.write), 0);
  const video = seconds * made("video_standard") + ((videos * VOICE_CHARS_PER_VIDEO) / 1000) * made("voiceover") + (seconds / 60) * made("music");

  const lines = ([
    { key: "images", label: `${pictures} ${pictures === 1 ? "image" : "images"}`, count: pictures, costUsd: round2(pictures * made("image_final")) },
    { key: "videos", label: `${videos} ${videos === 1 ? "video" : "videos"}, up to ${work.maxVideoSeconds} seconds each`, count: videos, costUsd: round2(video) },
    { key: "judge", label: `${groups * 2} audience tests with ${work.panelSize} simulated people`, count: groups * 2, costUsd: round2(judge) },
    { key: "writing", label: "Ideas, ad text and checks", count: ads, costUsd: round2(writing) },
  ] satisfies CostLine[]).filter((l) => l.count > 0);

  const totalUsd = round2(lines.reduce((s, l) => s + l.costUsd, 0));
  const left = Math.max(0, round2(monthLeftUsd));
  const overCap = totalUsd > left ? "month" : totalUsd > campaignCapUsd ? "campaign" : null;
  const about = `Making these ads should cost about ${formatUsd(totalUsd)}`;
  const note = overCap === "month" ? `${about}, but only ${formatUsd(left)} of this month's limit is left.`
    : overCap === "campaign" ? `${about}, which is over your limit of ${formatUsd(campaignCapUsd)} for one campaign.`
      : `${about}. We stop at ${formatUsd(Math.min(campaignCapUsd, left))}.`;
  return { totalUsd, lines, campaignCapUsd, monthLeftUsd: left, overCap, note };
}
