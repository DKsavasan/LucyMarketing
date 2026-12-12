import { Badge, DemoBadge, money, RecipeTrail, TwinQuote, type RecipeStep } from "@marketone/ui";
import type { AdDetail } from "@/server/generation/loaders.ts";
import { FORMAT_WORDS, plural } from "./words.ts";

const hostOf = (url: string | null): string | null => { try { return url ? new URL(url).hostname.replace(/^www\./, "") : null; } catch { return null; } };
const isWeb = (url: string | null): url is string => !!url && /^https?:\/\//.test(url);
/** "priya-34-leeds" or an id: readable references are shown as they are, the rest by number. */
const personOf = (ref: string, i: number): string => (/[a-z]{3,}/i.test(ref) && /\s|,/.test(ref) ? ref : `Person ${i + 1} from the test audience`);
const moodOf = (score: number | null) => (score === null ? undefined : score >= 3.6 ? { tone: "good" as const, label: "Would act on it" } : score >= 2.6 ? { tone: "warn" as const, label: "Not sure yet" } : { tone: "bad" as const, label: "Would scroll past" });

/** Every ingredient of one ad in the order it was used, then what the audience said. */
export function HowItWasMade({ detail }: { detail: AdDetail }) {
  const { recipe, judge, ad } = detail, round = judge[0], steps: RecipeStep[] = [];
  if (recipe.facts.length) steps.push({ kind: "facts", title: recipe.facts.every((f) => f.addedByYou) ? "Facts you gave us" : undefined, items: recipe.facts.map((f) => ({ id: f.id, text: f.text, detail: f.addedByYou ? "Added by you" : isWeb(f.sourceUrl) ? <>From <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-3 hover:decoration-ink">{hostOf(f.sourceUrl)}</a></> : undefined })) });
  if (recipe.phrases.length) steps.push({ kind: "phrases", items: recipe.phrases.map((p, i) => ({ id: String(i), text: `“${p.text}”`, detail: `${p.kind === "objection" ? "A worry this ad answers" : "How buyers say it"}${p.fromTwins ? ", from the test audience" : isWeb(p.sourceUrl) ? `, from ${hostOf(p.sourceUrl)}` : ""}` })) });
  if (recipe.references.length) steps.push({ kind: "references", items: recipe.references.slice(0, 5).map((r) => ({ id: r.id, text: r.title, detail: r.takeaway, href: isWeb(r.url) ? r.url : undefined })) });
  if (recipe.framework) steps.push({ kind: "framework", items: [{ text: recipe.framework.name, detail: recipe.framework.description }] });
  if (recipe.idea) steps.push({ kind: "concept", badge: recipe.idea.explores ? <Badge tone="learning" shape>Tries something new</Badge> : undefined, items: [{ text: recipe.idea.hook, detail: recipe.idea.visualIdea }, ...(recipe.idea.offer ? [{ text: recipe.idea.offer, detail: "The offer" }] : [])] });
  const pictures = recipe.made.filter((m) => m.kind !== "poster"), models = [...new Set(pictures.map((m) => m.model))];
  if (pictures.length || recipe.costUsd > 0) {
    steps.push({
      kind: "model", title: ad.format === "video" ? "What made the video" : undefined, full: pictures.find((m) => m.prompt)?.prompt ?? undefined,
      items: [...models.map((m) => ({ id: m, text: m, detail: plural(pictures.filter((p) => p.model === m).length, "file") })), { id: "cost", text: "Making this ad cost", value: money(recipe.costUsd, "USD") }],
    });
  }
  if (round) {
    steps.push({
      kind: "scores", title: "What the test audience said", badge: round.simulated ? <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge> : undefined,
      note: `${plural(round.panelSize, "person", "people")} compared ${plural(round.of, round.round === 1 ? "idea" : "finished ad")}. This one came ${round.rank === 1 ? "first" : `number ${round.rank}`}.`,
      items: [
        { id: "score", text: "Overall", value: `${round.score.toFixed(1)} of 5` }, { id: "stop", text: "Would stop scrolling", value: round.questions.stop.toFixed(1) }, { id: "trust", text: "Believes it", value: round.questions.trust.toFixed(1) }, { id: "intent", text: "Would act on it", value: round.questions.intent.toFixed(1) },
        ...(round.reasons[0] ? [{ id: "liked", text: round.reasons[0], detail: "What people said most" }] : []), ...(round.objections[0] ? [{ id: "worry", text: round.objections[0], detail: "What held them back" }] : []),
      ],
    });
  }
  if (detail.results && detail.results.spend > 0) {
    const r = detail.results;
    steps.push({ kind: "results", badge: r.source === "demo" ? <DemoBadge /> : undefined, items: [{ id: "spend", text: "Spent", value: money(r.spend, detail.campaign.currency) }, { id: "results", text: "Results", value: String(r.results) }, { id: "cost", text: "Cost per result", value: money(r.costPerResult, detail.campaign.currency) }] });
  }
  if (!steps.length) return <p className="text-ink-2">{FORMAT_WORDS[ad.format]} without a saved recipe. It fills in as the ad is made.</p>;
  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <RecipeTrail steps={steps} />
      {round && round.quotes.length > 0 && (
        <div className="flex flex-col gap-7">
          <h3 className="type-subheading flex items-center gap-2.5">In their own words {round.simulated && <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>}</h3>
          {round.quotes.slice(0, 4).map((q, i) => <TwinQuote key={q.twinRef} person={personOf(q.twinRef, i)} reaction={moodOf(q.score)}>{q.answer}</TwinQuote>)}
        </div>
      )}
    </div>
  );
}
