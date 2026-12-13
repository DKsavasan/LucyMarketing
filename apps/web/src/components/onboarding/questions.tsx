"use client";
import countryToCurrency from "country-to-currency";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button, ChoiceCards, cn, Combobox, Field, PlatformMarks, toast, WorkingMark } from "@marketone/ui";
import type { Goal, OnboardingAnswers } from "@marketone/core";
import { saveAnswers } from "@/server/brand/actions.ts";
import type { Questions as Asked } from "@/server/brand/loaders.ts";
import type { MarketView } from "@/server/brand/view.ts";
import { nowDoing } from "../brand/activity.tsx";
import { useBrandLive } from "../brand/hooks.ts";
import { countryName, list, placeName } from "../brand/words.ts";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

const ORDER = ["win", "locations", "monthlyBudget", "has", "specialCategories"] as const;
type Key = (typeof ORDER)[number];
type Answers = { [K in Key]: NonNullable<OnboardingAnswers[K]> | null };
const TITLES: Record<Key, string> = { win: "What counts as a win?", locations: "Where are the people you want to reach?", monthlyBudget: "Roughly what can you spend on ads?", has: "What do you have?", specialCategories: "Do you sell any of these?" };
const NONE = "none";
const HAVE = [{ value: "shop", title: "An online shop", words: "an online shop" }, { value: "booking", title: "A booking page", words: "a booking page" }, { value: "app", title: "An app", words: "an app" }] as const;

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Five taps that write one sentence: the same plain sentence a campaign starts from later. */
export function Questions({ brandId, told, questions: q, countries, market, canEdit }: { brandId: string; /** No website: the answers below were suggested by what the person wrote. */ told: boolean; questions: Asked; countries: string[]; market: MarketView | null; canEdit: boolean }) {
  const router = useRouter();
  useBrandLive(brandId, market?.status === "working" || market?.status === "waiting");
  const [a, setA] = useState<Answers>({
    win: q.win.answer ?? q.win.suggested, locations: q.locations.answer ?? q.locations.suggested ?? (countries.length ? { countries, cities: [] } : null), monthlyBudget: q.monthlyBudget.answer, has: q.has.answer ?? q.has.suggested, specialCategories: q.specialCategories.answer ?? q.specialCategories.suggested,
  });
  const asked = Number(useSearchParams().get("q")) - 1, open = ORDER.findIndex((k) => q[k].answer === null);
  const [reached, setReached] = useState(open < 0 ? ORDER.length - 1 : open);
  const [at, setAt] = useState(asked >= 0 && asked <= reached ? asked : Math.max(open, 0));
  const [busy, setBusy] = useState(false);
  const [moving, move] = useTransition();
  const top = useRef<HTMLHeadingElement>(null);
  const start = useRef(at);
  const key = ORDER[at]!;

  const show = (next: number) => { setAt(next); setReached((r) => Math.max(r, next)); requestAnimationFrame(() => { top.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }); };
  // Each question is a place in the browser's history, so its back button goes one question back and not out of the questions
  const go = (next: number) => { window.history.pushState(null, "", `${stepHref("questions")}&q=${next + 1}`); show(next); };
  useEffect(() => {
    const back = () => { const asked = new URLSearchParams(window.location.search); if (asked.get("step") === "questions") show(Math.min(Math.max(Number(asked.get("q") ?? start.current + 1) - 1, 0), ORDER.length - 1)); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const keep = async (k: Key, value: Answers[Key]) => {
    if (value === null || busy) return;
    setBusy(true);
    const r = await saveAnswers({ [k]: value });
    setBusy(false);
    if (!r.ok) return void toast.bad(r.error.message);
    if (at < ORDER.length - 1) go(at + 1); else move(() => router.push(stepHref("market")));
  };
  const budgetOf = (min: string): Answers["monthlyBudget"] => { const o = q.monthlyBudget.options.find((x) => String(x.min) === min); return o ? { min: o.min, max: o.max } : null; };

  const range = (b: Answers["monthlyBudget"]) => q.monthlyBudget.options.find((o) => b && o.min === b.min && (o.max ?? null) === (b.max ?? null));
  const categories = useMemo(() => new Map(q.specialCategories.options.map((o) => [o.value, o.label])), [q.specialCategories.options]);
  const has = a.has && HAVE.filter((h) => a.has![h.value]);
  const budget = range(a.monthlyBudget);
  const said: Record<Key, string | null> = {
    win: a.win ? lower(q.win.options.find((o) => o.value === a.win)?.label ?? "") : null,
    locations: a.locations ? list([...a.locations.cities, ...a.locations.countries.map((c) => placeName(c))], 3) : null,
    monthlyBudget: budget ? lower(budget.label) : null,
    has: has ? (has.length ? list(has.map((h) => h.words)) : "no shop, booking page or app yet") : null,
    specialCategories: a.specialCategories ? (a.specialCategories.length ? `the ad rules for ${list(a.specialCategories.map((c) => lower(categories.get(c) ?? c)))}` : "no special ad rules") : null,
  };
  const before: Record<Key, string> = { win: "I want to ", locations: " in ", monthlyBudget: ", with ", has: " to spend. I have ", specialCategories: ", and " };

  const places = useMemo(() => Object.keys(countryToCurrency).map((code) => ({ value: code, label: countryName(code) })).filter((o) => o.label !== o.value).sort((x, y) => x.label.localeCompare(y.label)), []);
  const from = (k: Key) => (q[k].answer === null && q[k].suggested !== null ? (told ? "From what you told us" : "From your website") : undefined);
  const ready = key === "locations" ? Boolean(a.locations?.countries.length) : a[key] !== null;
  const doing = market?.status === "working" ? nowDoing(market.progress) : null;

  return (
    <>
      <Body className="pb-14 pt-8 md:pt-[7vh]">
        <div className="grid gap-x-20 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <p className="type-verdict self-start !text-[clamp(21px,2.5vw,36px)] lg:sticky lg:top-24" aria-label="Your answers so far">
            {ORDER.slice(0, Math.max(reached, at) + 1).map((k, i) => (
              <span key={k}>
                {before[k]}
                <span role="button" tabIndex={0} onClick={() => go(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(i); } }} aria-label={`${TITLES[k]} ${said[k] ?? "Not answered yet"}`} aria-current={i === at ? "step" : undefined}
                  className={cn("cursor-pointer rounded-[4px] underline decoration-[0.07em] underline-offset-[0.16em] transition-colors", i === at ? "text-accent-ink decoration-current" : "decoration-line-strong hover:decoration-current")}>
                  {(i < reached || q[k].answer !== null || i === at) && said[k] ? said[k] : <span aria-hidden className="inline-block w-[4.2ch] border-b-[0.07em] border-current">&nbsp;</span>}
                </span>
              </span>
            ))}
            {Math.max(reached, at) === ORDER.length - 1 && said.specialCategories ? " apply." : ""}
          </p>

          <section key={key} aria-labelledby="question" className="animate-fade-in">
            <h1 id="question" ref={top} tabIndex={-1} className="type-heading outline-none">{TITLES[key]}</h1>
            <p className="mt-1.5 max-w-[56ch] text-ink-2">{q[key].why}</p>
            <div className="mt-6">
              {key === "win" && <ChoiceCards<Goal> aria-labelledby="question" disabled={!canEdit} value={a.win} onChange={(win) => setA({ ...a, win })} options={q.win.options.map((o) => ({ value: o.value, title: o.label, reason: o.detail ?? undefined, tag: o.value === q.win.suggested ? from("win") : undefined }))} />}

              {key === "locations" && (
                <div className="flex flex-col gap-5">
                  <Field label="Countries" hint={from("locations") ? `We took these from ${told ? "what you told us" : "your website"}. Add or remove any.` : "Pick every country you sell to."}>
                    <Combobox multiple size="lg" options={places} disabled={!canEdit} value={a.locations?.countries ?? []} placeholder="Search for a country" onChange={(v) => setA({ ...a, locations: { countries: v, cities: a.locations?.cities ?? [] } })} />
                  </Field>
                  <Field label="Cities" optional hint="Only if you serve a few places. Ads then stay close to them.">
                    <Combobox multiple size="lg" disabled={!canEdit} options={(a.locations?.cities ?? []).map((c) => ({ value: c, label: c }))} value={a.locations?.cities ?? []} placeholder="Type a city and press Enter" emptyText="Type a city name"
                      onChange={(v) => setA({ ...a, locations: { countries: a.locations?.countries ?? [], cities: v } })} onCreate={(c) => setA((now) => ({ ...now, locations: { countries: now.locations?.countries ?? [], cities: [...new Set([...(now.locations?.cities ?? []), c.trim()])] } }))} />
                  </Field>
                </div>
              )}

              {key === "monthlyBudget" && (
                <ChoiceCards aria-labelledby="question" disabled={!canEdit} value={budget ? String(budget.min) : null}
                  onChange={(v) => setA({ ...a, monthlyBudget: budgetOf(v) })}
                  options={q.monthlyBudget.options.map((o) => ({ value: String(o.min), title: o.label, reason: o.buys, aside: <PlatformMarks platforms={o.platforms} size={20} className="max-sm:hidden" /> }))} />
              )}

              {key === "has" && (
                <ChoiceCards multiple aria-labelledby="question" disabled={!canEdit} value={a.has ? (has?.length ? has.map((h) => h.value as string) : [NONE]) : []}
                  onChange={(v) => { const none = v.includes(NONE) && Boolean(has?.length || !a.has); setA({ ...a, has: v.length === 0 ? null : { shop: !none && v.includes("shop"), booking: !none && v.includes("booking"), app: !none && v.includes("app") } }); }}
                  options={[...HAVE.map((h) => ({ value: h.value as string, title: h.title, tag: q.has.suggested?.[h.value] ? from("has") : undefined })), { value: NONE, title: "None of these yet" }]} />
              )}

              {key === "specialCategories" && (
                <ChoiceCards multiple aria-labelledby="question" columns={2} disabled={!canEdit} value={a.specialCategories ? (a.specialCategories.length ? a.specialCategories : [NONE]) : []}
                  onChange={(v) => { const none = v.includes(NONE) && Boolean(a.specialCategories?.length || !a.specialCategories); setA({ ...a, specialCategories: v.length === 0 ? null : none ? [] : v.filter((x) => x !== NONE) }); }}
                  options={[{ value: NONE, title: "None of these" }, ...q.specialCategories.options.map((o) => ({ value: o.value, title: o.label, reason: o.detail ?? undefined, tag: q.specialCategories.suggested?.includes(o.value) ? from("specialCategories") : undefined }))]} />
              )}
            </div>
          </section>
        </div>
      </Body>
      <Foot
        secondary={at > 0 ? <Button size="lg" onClick={() => go(at - 1)}>Back</Button> : undefined}
        action={<Button variant="primary" size="lg" disabled={!ready || !canEdit} loading={busy || moving} loadingLabel="Saving" onClick={() => void keep(key, a[key])}>{at === ORDER.length - 1 ? "See your market" : "Continue"}</Button>}
      >
        {doing && <p className="flex items-center gap-2.5 text-ink-2" aria-live="polite"><WorkingMark className="text-[12px] text-accent-ink" /><span className="min-w-0 truncate">Meanwhile: {lower(doing)}</span></p>}
        {market?.status === "ready" && <p className="text-ink-2">Your market is ready to look at.</p>}
      </Foot>
    </>
  );
}
