"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import countryToCurrency from "country-to-currency";
import type { CampaignPlan } from "@marketone/core";
import { Button, Combobox, Field, Input, RangeSlider, Segmented, Sheet, Switch, Textarea, toast, TwinQuote } from "@marketone/ui";
import { addGroup, removeGroup } from "@/server/plan/actions.ts";
import type { PlanEditor } from "./use-plan.ts";
import { countryName, whoLine } from "./words.ts";

type Group = CampaignPlan["groups"][number];
type Gender = "all" | "female" | "male";
const age = (n: number) => (n >= 65 ? "65 and over" : String(n));
const lines = (text: string) => text.split("\n").map((l) => l.replace(/^[-•]\s*/, "").trim()).filter(Boolean);

/** Everything about one audience, as a person rather than as targeting. What each platform makes of it is worked out later. */
export function PersonSheet({ editor, group, id, removable, onClose }: { editor: PlanEditor; group: Group; id: string; removable: boolean; onClose: () => void }) {
  const router = useRouter();
  const { campaignId, commit, run } = editor;
  const [g, setG] = useState(group), [pains, setPains] = useState(group.brief.pains.join("\n")), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const t = g.targeting, target = (change: Partial<Group["targeting"]>) => setG({ ...g, targeting: { ...t, ...change } }), brief = (change: Partial<Group["brief"]>) => setG({ ...g, brief: { ...g.brief, ...change } });
  const countries = useMemo(() => Object.keys(countryToCurrency).map((code) => ({ value: code, label: countryName(code) })).sort((a, b) => a.label.localeCompare(b.label)), []);
  const gender: Gender = t.genders.length === 1 && t.genders[0] !== "all" ? t.genders[0]! : "all";

  const save = async () => {
    setBusy(true);
    const r = await commit({ groups: [{ id, name: g.name.trim(), description: g.description.trim(), isTest: g.isTest, targeting: t, brief: { ...g.brief, pains: lines(pains) } }] }, { quiet: true });
    setBusy(false);
    if (r.ok) onClose(); else setError(r.message);
  };
  const remove = async () => {
    onClose();
    const r = await run(() => removeGroup({ campaignId, groupId: id }));
    if (!r.ok) return;
    router.refresh();
    const back = group.personaId;
    toast.show(`Removed ${group.name}`, back ? { action: { label: "Undo", onClick: () => void run(() => addGroup({ campaignId, personaId: back, isTest: group.isTest })).then(() => router.refresh()) } } : undefined);
  };

  return (
    <Sheet
      open onOpenChange={(open) => !open && onClose()} title={g.name || "These people"} description="Describe them the way you would to a friend. Each platform gets the details it understands."
      footer={<>{removable && <Button variant="danger" className="sm:mr-auto" onClick={() => void remove()}>Remove from plan</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button></>}
    >
      <div className="flex flex-col gap-5 pb-2">
        {error && <p role="alert" className="rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error}</p>}
        <Field label="Name"><Input value={g.name} maxLength={120} onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
        <Field label="Who they are, in one line"><Textarea rows={2} maxLength={400} value={g.description} onChange={(e) => setG({ ...g, description: e.target.value })} /></Field>
        <Field label="Their situation when your ad finds them"><Textarea rows={2} value={g.brief.situation} onChange={(e) => brief({ situation: e.target.value })} /></Field>
        <Field label="What bothers them" hint="One per line. The ads speak to these."><Textarea rows={3} value={pains} onChange={(e) => setPains(e.target.value)} /></Field>
        {g.brief.phrases[0] && <TwinQuote person="In buyers’ own words">{g.brief.phrases[0]}</TwinQuote>}

        <h3 className="type-subheading mt-2 border-t border-line pt-5">Where and who to show it to</h3>
        <Field label="Countries"><Combobox multiple options={countries} value={t.countries} onChange={(v) => target({ countries: v })} placeholder="Choose countries" searchPlaceholder="Search countries" /></Field>
        <Tags label="Cities" hint="Leave empty to reach the whole country." value={t.cities} placeholder="Type a city" onChange={(cities) => target({ cities })} />
        <Field label={`Ages ${t.ageMin} to ${age(t.ageMax)}`}><RangeSlider min={18} max={65} minGap={2} value={[Math.max(18, t.ageMin), t.ageMax]} format={age} onChange={([ageMin, ageMax]) => target({ ageMin, ageMax })} aria-label="Age" marks={[{ value: 18, label: "18" }, { value: 30, label: "30" }, { value: 45, label: "45" }, { value: 65, label: "65+" }]} /></Field>
        <div className="flex flex-col gap-1.5"><span className="type-label">Gender</span><Segmented<Gender> block aria-label="Gender" value={gender} onChange={(v) => target({ genders: [v] })} options={[{ value: "all", label: "Everyone" }, { value: "female", label: "Women" }, { value: "male", label: "Men" }]} /></div>
        <Tags label="Interests" value={t.interests} placeholder="Type an interest" onChange={(interests) => target({ interests })} />
        <Tags label="Reddit communities" hint="Reddit finds people by what they read, not by age." value={t.communities} prefix="r/" placeholder="Type a community" onChange={(communities) => target({ communities })} />
        <Switch side="end" checked={t.broad} onChange={(broad) => target({ broad })} label="Let platforms look a little wider" hint="Usually better: once they see who buys, they find more people like that." />
        {removable && <Switch side="end" checked={g.isTest} onChange={(isTest) => setG({ ...g, isTest })} label="Make this a small test" hint="Gets about a fifth of the budget, to find out whether these people buy." />}
      </div>
    </Sheet>
  );
}

function Tags({ label, hint, value, onChange, placeholder, prefix = "" }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; prefix?: string }) {
  const clean = (text: string) => (prefix && text.toLowerCase().startsWith(prefix) ? text.slice(prefix.length) : text).trim();
  return (
    <Field label={label} hint={hint}>
      <Combobox multiple options={value.map((v) => ({ value: v, label: `${prefix}${v}` }))} value={value} onChange={onChange} onCreate={(text) => { const next = clean(text); if (next && !value.includes(next)) onChange([...value, next]); }} placeholder={placeholder} searchPlaceholder={placeholder} emptyText="Type to add one" />
    </Field>
  );
}

/** The same person when the plan can no longer be changed: something to read, not a form. */
export function PersonRead({ group: g, onClose }: { group: Group; onClose: () => void }) {
  const t = g.targeting, rows: [string, string][] = [["Who they are", g.description], ["Their situation", g.brief.situation], ["What bothers them", g.brief.pains.join(". ")], ["Shown to", whoLine(t)], ["Interests", t.interests.join(", ")], ["Reddit communities", t.communities.map((c) => `r/${c}`).join(", ")]];
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title={g.name}>
      <dl className="flex flex-col gap-4 pb-2">
        {rows.filter(([, text]) => text).map(([label, text]) => <div key={label}><dt className="type-label text-ink-2">{label}</dt><dd className="mt-0.5">{text}</dd></div>)}
      </dl>
      {g.brief.phrases[0] && <div className="mt-5 border-t border-line pt-5"><TwinQuote person="In buyers’ own words">{g.brief.phrases[0]}</TwinQuote></div>}
    </Sheet>
  );
}
