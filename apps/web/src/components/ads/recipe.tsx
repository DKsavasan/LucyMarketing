"use client";
import type { AspectRatio } from "@marketone/core";
import { Badge, DemoBadge, FrameWords, Lineup, money, RecipeTrail, type LineupFrame, type RecipeStep } from "@marketone/ui";
import type { AdDetail } from "@/server/generation/loaders.ts";
import { SimulatedBadge } from "./crowd.tsx";
import { FORMAT_WORDS, plural, stillOf } from "./words.ts";

const hostOf = (url: string | null): string | null => { try { return url ? new URL(url).hostname.replace(/^www\./, "") : null; } catch { return null; } };
const isWeb = (url: string | null): url is string => !!url && /^https?:\/\//.test(url);
const FEW = 4;
/** "bytedance/seedream/v5.5/edit" as people know it: Seedream v5.5. */
const modelName = (id: string): string => { const name = id.split("/").slice(id.includes("/") ? 1 : 0).filter((p) => !/^(edit|(text|image|audio)-to-.+)$/.test(p)).join(" ").replace(/-/g, " "); return name ? name.charAt(0).toUpperCase() + name.slice(1) : id; };
/** A place in the trail that a frame above it can jump to. */
const Spot = ({ name }: { name: string }) => <span id={`made-${name}`} className="scroll-mt-28" />;
const jump = (name: string) => () => document.getElementById(`made-${name}`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** The four things an ad grew out of, each taller than the last, ending with the ad itself. */
export function Growth({ detail }: { detail: AdDetail }) {
  const { recipe, ad } = detail, still = stillOf(ad), frames: LineupFrame[] = [];
  const fact = [...recipe.facts].sort((a, b) => a.text.length - b.text.length)[0], said = recipe.phrases[0];
  const add = (name: string, aspect: AspectRatio, words: string, caption: string, className?: string) => frames.push({ id: name, aspect, alt: caption, element: <FrameWords aspect={aspect} className={className}>{words}</FrameWords>, caption, onSelect: jump(name) });
  if (fact) add("facts", "1.91:1", fact.text, plural(recipe.facts.length, "fact"));
  if (said) add("phrases", "1:1", `“${said.text}”`, recipe.phrases.length === 1 ? "A buyer's words" : `${recipe.phrases.length} lines from buyers`);
  if (recipe.idea) add("idea", "4:5", recipe.idea.hook, "The idea", "bg-accent text-on-accent");
  if (still) frames.push({ id: "ad", aspect: ad.media.some((m) => m.aspect === "9:16") ? "9:16" : still.aspect, src: (ad.media.find((m) => m.aspect === "9:16" && m.kind !== "video") ?? ad.media.find((m) => m.aspect === "9:16"))?.posterUrl ?? ad.media.find((m) => m.aspect === "9:16" && m.kind !== "video")?.url ?? still.src, alt: ad.headline, caption: "The ad", onSelect: jump("model") });
  return frames.length < 3 ? null : <Lineup frames={frames} height={330} minHeight={210} label="What this ad was made from" />;
}

/** Every ingredient of one ad in the order it was used, with where it came from. */
export function HowItWasMade({ detail }: { detail: AdDetail }) {
  const { recipe, judge, ad, critic } = detail, round = judge[0], first = judge.length > 1 ? judge.at(-1) : null, steps: RecipeStep[] = [];
  if (recipe.facts.length) steps.push({ kind: "facts", badge: <Spot name="facts" />, title: recipe.facts.every((f) => f.addedByYou) ? "Facts you gave us" : undefined, full: recipe.facts.length > FEW ? recipe.facts.slice(FEW).map((f) => `${f.text}${f.addedByYou ? " (added by you)" : hostOf(f.sourceUrl) ? ` (${hostOf(f.sourceUrl)})` : ""}`).join("\n\n") : undefined, items: recipe.facts.slice(0, FEW).map((f) => ({ id: f.id, text: f.text, detail: f.addedByYou ? "Added by you" : isWeb(f.sourceUrl) ? <>{f.quote && f.quote !== f.text ? `“${f.quote.slice(0, 140)}” on ` : "From "}<a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-3 hover:decoration-ink">{hostOf(f.sourceUrl)}</a></> : undefined })) });
  if (recipe.phrases.length) steps.push({ kind: "phrases", badge: <Spot name="phrases" />, items: recipe.phrases.map((p, i) => ({ id: String(i), text: `“${p.text}”`, detail: `${p.kind === "objection" ? "A worry this ad answers" : "How buyers say it"}${p.fromTwins ? ", from the test audience" : isWeb(p.sourceUrl) ? `, from ${hostOf(p.sourceUrl)}` : ""}` })) });
  if (recipe.references.length) steps.push({ kind: "references", title: "Designs we learned from", items: recipe.references.slice(0, 5).map((r) => ({ id: r.id, text: r.title, detail: r.takeaway ? `What we took: ${r.takeaway}` : undefined, href: isWeb(r.url) ? r.url : undefined })) });
  if (recipe.framework) steps.push({ kind: "framework", items: [{ text: recipe.framework.name, detail: recipe.framework.description }] });
  if (recipe.idea) steps.push({ kind: "concept", badge: <><Spot name="idea" />{recipe.idea.explores && <Badge tone="learning" shape>Tries something new</Badge>}</>, items: [{ text: recipe.idea.hook, detail: recipe.idea.visualIdea }, ...(recipe.idea.offer ? [{ text: recipe.idea.offer, detail: "The offer" }] : [])] });
  const files = recipe.made.filter((m) => m.kind !== "poster"), models = [...new Set(files.map((m) => m.model))], prompt = files.find((m) => m.prompt)?.prompt;
  if (prompt) steps.push({ kind: "prompt", title: "What we asked the picture model for", items: [], full: prompt });
  if (files.length || recipe.costUsd > 0) {
    steps.push({ kind: "model", badge: <Spot name="model" />, title: ad.format === "video" ? "What made the video" : undefined, items: [...models.map((m) => ({ id: m, text: modelName(m), detail: plural(files.filter((p) => p.model === m).length, "file") })), { id: "cost", text: "Making this ad cost", detail: detail.campaign.currency === "USD" ? undefined : "In US dollars, the currency this work is billed in", value: money(recipe.costUsd, "USD") }] });
  }
  if (critic && critic.claims.length > 0 && critic.claims.every((c) => c.supported)) steps.push({ kind: "facts", title: `Checked: ${plural(critic.claims.length, "claim")} backed by your facts`, items: critic.claims.slice(0, 4).map((c, i) => ({ id: String(i), text: c.claim })) });
  if (round) {
    const q = round.questions;
    steps.push({
      kind: "scores", title: ad.changedSinceTest || ad.basedOnAdId !== null ? "What the test audience said before the change" : "What the test audience said", badge: round.simulated ? <SimulatedBadge /> : undefined,
      note: `${plural(round.panelSize, "person", "people")} compared ${plural(round.of, round.round === 1 ? "idea" : "finished ad")}. This one came ${round.rank === 1 ? "first" : `number ${round.rank}`}.${first ? ` As an idea it scored ${first.score.toFixed(1)}.` : ""}${round.confidence !== null ? ` Estimated confidence ${Math.round(round.confidence * 100)}%.` : ""}${round.caveats.map((c) => ` ${c}`).join("")}`,
      items: [{ id: "score", text: "Overall", value: `${round.score.toFixed(1)} of 5` }, { id: "stop", text: "Would stop scrolling", value: q.stop.toFixed(1) }, { id: "relevance", text: "Feels it is for them", value: q.relevance.toFixed(1) }, { id: "trust", text: "Believes it", value: q.trust.toFixed(1) }, { id: "intent", text: "Would act on it", value: q.intent.toFixed(1) }, { id: "understood", text: "Understood what it sells", value: `${Math.round(round.understood * 100)}%` }],
    });
  }
  if (detail.results && detail.results.spend > 0) {
    const r = detail.results;
    steps.push({ kind: "results", title: r.source === "demo" ? "The results" : undefined, badge: r.source === "demo" ? <DemoBadge>{detail.campaign.isExample ? "Example" : undefined}</DemoBadge> : undefined, items: [{ id: "spend", text: "Spent", value: money(r.spend, detail.campaign.currency) }, { id: "results", text: "Results", value: String(r.results) }, { id: "cost", text: "Cost per result", value: money(r.costPerResult, detail.campaign.currency) }] });
  }
  if (!steps.length) return <p className="text-ink-2">{FORMAT_WORDS[ad.format]} without a saved recipe. It fills in as the ad is made.</p>;
  return <RecipeTrail steps={steps} />;
}
