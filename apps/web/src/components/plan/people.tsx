"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardsIcon } from "@phosphor-icons/react/dist/ssr/Cards";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/ssr/ImageSquare";
import { MinusIcon } from "@phosphor-icons/react/dist/ssr/Minus";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { TextTIcon } from "@phosphor-icons/react/dist/ssr/TextT";
import type { AdFormat, AspectRatio, CampaignPlan } from "@marketone/core";
import { Badge, Button, Checkbox, cn, EditableText, FRAME_SHAPES, IconButton, Lineup, Menu, percent, Popover, type LineupFrame } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { addGroup } from "@/server/plan/actions.ts";
import type { PlanScreen } from "@/server/plan/screen.ts";
import { Notes } from "./notes.tsx";
import { PersonRead, PersonSheet } from "./person-sheet.tsx";
import type { PlanEditor } from "./use-plan.ts";
import { FORMATS, formatWords, perDay, plural, whoLine } from "./words.ts";

type Group = CampaignPlan["groups"][number];
const SHAPE: Record<AdFormat, AspectRatio> = { image: "4:5", carousel: "1:1", video: "9:16", text: "1.91:1" };
const GLYPH: Record<AdFormat, typeof PlayIcon> = { image: ImageSquareIcon, carousel: CardsIcon, video: PlayIcon, text: TextTIcon };

const TALL = 112;

/** Empty frames for the ads this person will get: one video when videos are on, the rest in the other shapes. */
function framesFor(id: string, count: number, formats: readonly AdFormat[], test: boolean): LineupFrame[] {
  const still = formats.filter((f) => f !== "video"), video = formats.includes("video");
  return Array.from({ length: count }, (_, i) => {
    const format: AdFormat = video && (i === 0 || !still.length) ? "video" : (still[(i - (video ? 1 : 0)) % still.length] ?? "image"), Glyph = GLYPH[format];
    return {
      id: `${id}-${i}`, aspect: SHAPE[format],
      element: (
        <span className={cn("absolute inset-0 flex items-end rounded-media rounded-b-[3px] p-2", test ? "bg-ground text-ink-3 shadow-[inset_0_0_0_1.5px_var(--line-strong)]" : "bg-accent-soft text-accent-ink shadow-[inset_0_0_0_1.5px_var(--accent-line)]")}>
          {test && <span aria-hidden className="hatch absolute inset-0 rounded-media opacity-25" />}
          <Glyph aria-hidden weight={format === "video" ? "fill" : "regular"} className="relative size-[18px]" />
        </span>
      ),
    };
  });
}

/** Who the ads are for, each person standing under the ads they will get. */
export function People({ editor, personas, editable }: { editor: PlanEditor; personas: PlanScreen["personas"]; editable: boolean }) {
  const router = useRouter();
  const { view, commit, run, campaignId } = editor, { plan, groupIds } = view;
  const [open, setOpen] = useState<string | null>(null);
  const n = plan.groups.length, spare = personas.filter((p) => !plan.groups.some((g) => g.personaId === p.id)), at = groupIds.indexOf(open ?? "");
  const add = (personaId: string) => void run(() => addGroup({ campaignId, personaId })).then((r) => { if (r.ok) router.refresh(); });

  return (
    <section aria-labelledby="people">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="people" className="type-heading">Who will see it</h2>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 max-sm:-mx-1">
          {editable ? (
            <>
              <div role="group" aria-label="Ads for each person" className="flex items-center">
                <IconButton size="sm" label="One ad fewer" disabled={plan.adsPerGroup <= 1} onClick={() => void commit({ adsPerGroup: plan.adsPerGroup - 1 })}><MinusIcon weight="bold" className="size-3.5" /></IconButton>
                <span aria-live="polite" className="min-w-[74px] text-center text-sm font-[580] tabular">{plan.adsPerGroup} {plan.adsPerGroup === 1 ? "ad" : "ads"} {n > 1 && "each"}</span>
                <IconButton size="sm" label="One ad more" disabled={plan.adsPerGroup >= 5} onClick={() => void commit({ adsPerGroup: plan.adsPerGroup + 1 })}><PlusIcon weight="bold" className="size-3.5" /></IconButton>
              </div>
              <FormatsField editor={editor} />
              {n < 4 && (
                <Menu
                  trigger={<Button size="sm" variant="ghost" icon={<PlusIcon weight="bold" className="size-3.5" />}>Add people</Button>}
                  items={[
                    ...spare.slice(0, 8).map((p) => ({ label: p.name, hint: p.description, onSelect: () => add(p.id) })),
                    ...(spare.length ? [{ type: "separator" as const }] : []),
                    { label: "Describe someone new", hint: spare.length ? undefined : "Everyone you saved is already here.", onSelect: () => router.push(routes.buyers) },
                  ]}
                />
              )}
            </>
          ) : <span className="text-sm text-ink-2">{plural(plan.adsPerGroup, "ad")}{n > 1 && " each"}, {formatWords(plan.formats).toLowerCase()}</span>}
        </div>
      </header>

      <div className={cn("mt-5 grid gap-y-9", n === 2 && "md:grid-cols-2", n === 3 && "md:grid-cols-3", n === 4 && "sm:grid-cols-2 xl:grid-cols-4")}>
        {plan.groups.map((g, i) => {
          const id = groupIds[i]!;
          return <Person key={id} id={id} group={g} editor={editor} editable={editable} solo={n === 1} onOpen={() => setOpen(id)} />;
        })}
      </div>
      <Notes editor={editor} place="people" editable={editable} className="mt-5" />
      {at >= 0 && !editable && <PersonRead group={plan.groups[at]!} onClose={() => setOpen(null)} />}
      {at >= 0 && editable && <PersonSheet key={open} editor={editor} group={plan.groups[at]!} id={open!} removable={n > 1} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Person({ id, group, editor, editable, solo, onOpen }: { id: string; group: Group; editor: PlanEditor; editable: boolean; solo: boolean; onOpen: () => void }) {
  const { view: { plan, split }, commit } = editor, unfunded = group.budgetShare === 0, daily = split.filter((s) => s.groupId === id).reduce((n, s) => n + s.dailyBudget, 0);
  const save = (change: { name?: string; description?: string; situation?: string }) => async () => {
    const { situation, ...rest } = change, r = await commit({ groups: [{ id, ...rest, ...(situation !== undefined ? { brief: { situation } } : {}) }] }, { quiet: true });
    if (!r.ok) throw new Error(r.message);
  };
  const frames = framesFor(id, plan.adsPerGroup, plan.formats, group.isTest);
  // Frames keep one scale whatever the mix, so without a tall one the room above them is taken back
  const spare = Math.round(TALL * (1 - Math.max(...frames.map((f) => FRAME_SHAPES[f.aspect].t))));
  return (
    <article className="min-w-0">
      <div className={cn("border-b-2 border-ink", unfunded && "opacity-45")} style={{ marginTop: -spare }}>
        <Lineup mode="filled" baseline={false} height={TALL} minHeight={60} gap={6} frames={frames} className="pr-5" />
      </div>
      <div className={cn("pr-6 pt-3.5", solo && "grid gap-x-12 md:grid-cols-2")}>
        <div className={cn(unfunded && "text-ink-3")}>
          <div className="flex items-start gap-2">
            <h3 className="min-w-0 flex-1"><EditableText label="Name of these people" required maxLength={120} disabled={!editable} value={group.name} onSave={(name) => save({ name })()} className="type-subheading" /></h3>
            {group.isTest && <Badge tone="learning" shape>Test</Badge>}
            {unfunded && <Badge tone="warn" shape>No budget yet</Badge>}
          </div>
          <div className="mt-1"><EditableText label="Their situation" multiline maxLength={400} disabled={!editable} value={group.brief.situation || group.description} onSave={(situation) => save({ situation })()} /></div>
        </div>
        <div className={cn("type-note text-ink-2", solo ? "max-md:mt-2.5" : "mt-2.5")}>
          <p>{whoLine(group.targeting)}</p>
          {!unfunded && <p className="mt-0.5">{solo ? `All of the budget, about ${perDay(daily, plan.currency)}` : `${percent(group.budgetShare, { digits: 0 })} of the budget, about ${perDay(daily, plan.currency)}`}</p>}
          <button type="button" onClick={onOpen} className="-mx-1 mt-1.5 rounded-[5px] px-1 py-0.5 font-[580] text-accent-ink hover:underline" aria-label={`${editable ? "Edit who" : "See more about"} ${group.name}`}>{editable ? "Edit who this is" : "See more"}</button>
        </div>
      </div>
    </article>
  );
}

function FormatsField({ editor }: { editor: PlanEditor }) {
  const { view: { plan, chosen }, inputs, commit } = editor;
  // Text posts only where one of the platforms in the plan takes them
  const offered = FORMATS.filter((f) => f.value !== "text" || plan.formats.includes("text") || plan.platforms.some((p) => inputs.platforms.find((x) => x.platform === p.platform)?.accepts?.formats.includes("text")));
  return (
    <Popover aria-label="Kinds of ads" align="end" className="w-[300px]" trigger={<Button size="sm" variant="ghost">{formatWords(plan.formats)}</Button>}>
      <div className="type-body flex flex-col gap-3">
        {offered.map((f) => {
          const on = plan.formats.includes(f.value), last = on && plan.formats.length === 1;
          return <Checkbox key={f.value} checked={on} disabled={last} label={f.label} hint={last ? "Keep at least one kind" : f.detail} onChange={() => void commit({ formats: on ? plan.formats.filter((x) => x !== f.value) : [...plan.formats, f.value] })} />;
        })}
        {chosen.formats && <Button size="sm" variant="ghost" className="-mx-1 self-start" onClick={() => void commit({ formats: null })}>Use what suits each platform</Button>}
      </div>
    </Popover>
  );
}
