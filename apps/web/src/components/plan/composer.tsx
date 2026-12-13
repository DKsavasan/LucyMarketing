"use client";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import type { Goal } from "@marketone/core";
import { addDays, Button, cn, money, useDates } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { createCampaign } from "@/server/plan/actions.ts";
import type { NewCampaign } from "@/server/plan/screen.ts";
import { inOwn, inWords } from "@/server/plan/said-money.ts";
import { readSentence } from "@/server/plan/sentence.ts";
import { carry } from "./plan-loading.tsx";
import { SuggestionLineup, type Suggestion } from "./suggestion-lineup.tsx";
import { plural } from "./words.ts";

const PER = { total: "in total", per_day: "a day", per_week: "a week", per_month: "a month" };

/** The budget in the account's own money, and what it was written as when that is another currency. */
function budgetHeard({ budget, written }: ReturnType<typeof readSentence>, { currency, rates }: NewCampaign): string | null {
  if (!budget) return null;
  const { amount, from } = inOwn(budget.amount, written, currency, rates);
  if (amount === null) return `${inWords(budget.amount, from!)} ${PER[budget.per]}. No exchange rate for it, so Lucy suggests a budget`;
  return `${money(amount, currency)} ${PER[budget.per]}${from ? `, which is ${inWords(budget.amount, from)} at today’s rate` : ""}`;
}

/** One sentence in. Everything else on the page helps write it. */
export function Composer({ screen, today, title = "What do you want to advertise?" }: { screen: NewCampaign; today: string; title?: string }) {
  const router = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Goal | null>(null);
  const [from, setFrom] = useState<(Omit<Suggestion, "goal"> & { goal: Goal | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, send] = useTransition();

  const dates = useDates(), read = useMemo(() => readSentence(text, today, screen.currency), [text, today, screen.currency]);
  // What a suggestion brought along counts only while its sentence is still there
  const kept = from && text.includes(from.request) ? from : null, goal = picked ?? kept?.goal ?? null;
  const heard = [
    read.budget && budgetHeard(read, screen),
    read.dates ? (read.dates.endsOn ? dates.range({ from: read.dates.startsOn, to: read.dates.endsOn }) : `From ${dates.day(read.dates.startsOn)}`) : read.days ? `${plural(read.days, "day")}, ${dates.range({ from: today, to: addDays(today, read.days - 1) })}` : null,
    goal && screen.goals.find((g) => g.key === goal)?.label,
  ].filter(Boolean);
  // Their own product, when it makes a short sentence like one they would type
  const example = screen.suggestions.find((s) => (s.kind === "product" || s.kind === "offer") && s.request.length <= 60)?.request ?? "Fill my Saturday class next month, £10 a day";

  const write = (value: string) => { setText(value); setError(null); };
  const choose = (s: Suggestion) => {
    write(s.request); setFrom(s); setPicked(null);
    field.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    go.current?.focus({ preventScroll: true });
  };
  const pickGoal = (g: NewCampaign["goals"][number]) => {
    const off = goal === g.key;
    setPicked(off ? null : g.key);
    if (off && kept) setFrom({ ...kept, goal: null });
    if (!text.trim() && !off) write(g.label);
    if (off && text === g.label) write("");
  };
  const submit = () => {
    if (text.trim().length < 3) { setError("Say in one sentence what you want to advertise."); field.current?.focus(); return; }
    send(async () => {
      const result = await createCampaign({ request: text.trim(), goal, productId: kept?.productId ?? null }).catch(() => null);
      if (!result) return setError("That did not go through. Check your connection and try again.");
      if (!result.ok) return setError(result.error.message);
      carry(text.trim());
      router.push(routes.plan(result.data.campaignId));
    });
  };

  return (
    <div className="flex flex-1 flex-col">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 className="type-subheading text-ink-2"><label htmlFor="request">{title}</label></h1>
        <div className="mt-3 border-b-2 border-ink pb-4 transition-colors focus-within:border-accent-ink">
          <textarea
            ref={field} id="request" name="request" rows={2} maxLength={1000} autoFocus autoComplete="off" enterKeyHint="go" disabled={sending}
            value={text} placeholder={example} aria-describedby="request-note" aria-invalid={Boolean(error) || undefined}
            onChange={(e) => write(e.target.value.replace(/\n/g, " "))}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
            className={cn("type-verdict field-sizing-content block min-h-[1.1em] w-full resize-none bg-transparent caret-accent-ink outline-none placeholder:text-ink-3 placeholder:opacity-60 disabled:text-ink", text.length > 110 && "text-[clamp(22px,2.4vw,32px)] leading-[1.16]")}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <p id="request-note" aria-live="polite" className="min-h-10 min-w-0 flex-1 basis-64 content-center">
            {error ? <span role="alert" className="text-bad-ink">{error}</span> : heard.length ? (
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
                <span className="mr-0.5 text-ink-2">Noted:</span>
                {heard.map((h) => <span key={String(h)} className="animate-fade-in rounded-chip bg-accent-soft px-2 py-0.5 font-[560]">{h}</span>)}
              </span>
            ) : <span className="text-ink-2">Add a budget or dates if you have them. Leave them out and Lucy suggests both.</span>}
          </p>
          <Button ref={go} type="submit" variant="primary" size="lg" loading={sending} loadingLabel="Starting your plan" className="max-sm:w-full">Make a plan</Button>
        </div>
      </form>

      {screen.suggestions.length > 0 && (
        <section aria-labelledby="ideas" className="mt-9 md:mt-12">
          <h2 id="ideas" className="type-subheading mb-4">Or start from one of these</h2>
          <SuggestionLineup suggestions={screen.suggestions} chosen={kept?.key ?? null} onChoose={choose} disabled={sending} />
        </section>
      )}

      <section aria-label="What you want to happen" className="mt-8 flex flex-wrap items-center gap-x-2 gap-y-2">
        <span className="mr-1 text-ink-2 max-md:w-full">What should it bring you?</span>
        {screen.goals.map((g) => (
          <button
            key={g.key} type="button" title={g.description} aria-pressed={goal === g.key} disabled={sending} onClick={() => pickGoal(g)}
            className={cn("h-9 rounded-control px-3 text-left font-[540] transition-[background-color,box-shadow]", goal === g.key ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent-ink)]" : "bg-raised shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_var(--ink-2)]")}
          >{g.label}</button>
        ))}
      </section>
    </div>
  );
}
