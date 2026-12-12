"use client";
import { useState, type FormEvent } from "react";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { Button, Field, Input, toast, Tooltip } from "@marketone/ui";
import { addBannedPhrase, removeBannedPhrase } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { Group } from "./group.tsx";
import { useSave } from "./use-save.ts";

type Phrase = SettingsScreen["banned"][number];
const SHOWN = 24;
export function WordsToAvoid({ banned, canEdit }: { banned: Phrase[]; canEdit: boolean }) {
  const { busy, save } = useSave(), [text, setText] = useState(""), [error, setError] = useState<string | null>(null), [all, setAll] = useState(false), [gone, setGone] = useState<string[]>([]);
  const rows = banned.filter((b) => !gone.includes(b.id)), shown = all ? rows : rows.slice(0, SHOWN);
  const add = async (phrase: string, reason?: string | null) => save(() => addBannedPhrase({ phrase, reason }), { quiet: true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await add(text);
    if (r.ok) { setText(""); setError(null); } else setError(r.message);
  };
  const remove = async (b: Phrase) => {
    setGone((g) => [...g, b.id]);
    const r = await save(() => removeBannedPhrase({ id: b.id }));
    if (!r.ok) { setGone((g) => g.filter((x) => x !== b.id)); return; }
    toast.show(`“${b.phrase}” is allowed again`, { id: "settings", action: { label: "Undo", onClick: () => void add(b.phrase, b.reason) } });
  };
  return (
    <Group id="words" title="Words to avoid" note="No ad of yours uses these. Lucy already leaves out worn-out ad phrases and words the platforms refuse.">
      {canEdit && (
        <form onSubmit={(e) => void submit(e)} className="flex items-start gap-2">
          <Field label="Word or phrase" hideLabel error={error ?? undefined} className="max-w-sm flex-1"><Input value={text} maxLength={120} placeholder="A word or phrase" onChange={(e) => { setText(e.target.value); setError(null); }} /></Field>
          <Button type="submit" loading={busy} loadingLabel="Adding" disabled={!text.trim()}>Add</Button>
        </form>
      )}
      {rows.length ? (
        <ul className="mt-4 flex flex-wrap gap-2">
          {shown.map((b) => (
            <li key={b.id} className="inline-flex h-8 max-w-full items-center rounded-chip bg-sunken pl-2.5">
              {b.learnedFrom || b.reason ? <Tooltip content={b.reason ?? "Learned from your edits"}><span tabIndex={0} className="truncate">{b.phrase}</span></Tooltip> : <span className="truncate">{b.phrase}</span>}
              {canEdit ? <button type="button" aria-label={`Allow ${b.phrase} again`} onClick={() => void remove(b)} className="flex size-8 shrink-0 items-center justify-center rounded-chip text-ink-2 hover:text-ink"><XIcon /></button> : <span className="w-2.5" />}
            </li>
          ))}
          {rows.length > SHOWN && <li><Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${rows.length - SHOWN} more`}</Button></li>}
        </ul>
      ) : <p className="mt-4 text-ink-2">Nothing on your own list yet.</p>}
    </Group>
  );
}
