"use client";
import { useEffect, useRef, useState } from "react";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr/DownloadSimple";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/ssr/UploadSimple";
import { Button, ChoiceCards, Field, Select } from "@marketone/ui";
import { downloadBroxSheet, importBroxResults, setJudgeSource } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { Group } from "./group.tsx";
import { useSave } from "./use-save.ts";

type Judge = SettingsScreen["judge"];
const plural = (n: number) => `${n} ${n === 1 ? "ad" : "ads"}`;
/** Who answers when ads are tested before they run. */
export function AudienceSource({ judge, canManage, canEdit }: { judge: Judge; canManage: boolean; canEdit: boolean }) {
  const { save } = useSave(), [source, setSource] = useState(judge.source);
  useEffect(() => setSource(judge.source), [judge.source]);
  const choose = async (next: Judge["source"]) => { const before = source; setSource(next); if (!(await save(() => setJudgeSource({ source: next }), { done: "Used for the next campaign" })).ok) setSource(before); };
  return (
    <Group id="audience" title="Who tests your ads" note="Before ads run, an audience picks between them.">
      <ChoiceCards aria-label="Who tests your ads" columns={1} value={source} onChange={(v) => void choose(v)} disabled={!canManage} options={judge.choices.map((c) => ({ value: c.key, title: c.label, reason: c.description }))} />
      {source === "brox_demo_import" && canEdit && <ImportFile judge={judge} />}
      {judge.imports.length > 0 && <ul className="mt-5 border-b border-line">{judge.imports.slice(0, 5).map((i) => <li key={i.id} className="flex justify-between gap-6 border-t border-line py-2.5"><span className="min-w-0 truncate">{i.campaignName}</span><span className="type-note shrink-0 text-ink-2">{plural(i.items)}, {new Date(i.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</span></li>)}</ul>}
    </Group>
  );
}

function ImportFile({ judge }: { judge: Judge }) {
  const { busy, save } = useSave(), [campaignId, setCampaign] = useState(judge.campaigns[0]?.id ?? ""), [note, setNote] = useState<{ text: string; more?: string; bad?: boolean } | null>(null), file = useRef<HTMLInputElement>(null);
  if (!judge.campaigns.length) return <p className="mt-4 text-ink-2">Make the ads of a campaign first. Then download the list, test it with Brox and bring the results back here.</p>;
  const download = async () => {
    const r = await save(() => downloadBroxSheet({ campaignId }));
    if (!r.ok) return;
    const url = URL.createObjectURL(new Blob([r.data.csv], { type: "text/csv" })), a = document.createElement("a");
    a.href = url; a.download = r.data.name; a.click(); URL.revokeObjectURL(url);
  };
  const upload = async (f: File) => {
    setNote(null);
    if (f.size > 1_500_000) { setNote({ text: "That file is too large. Export the summary instead of every answer.", bad: true }); return; }
    const text = await f.text(), r = await save(() => importBroxResults({ campaignId, text }), { quiet: true });
    setNote(r.ok ? { text: `${plural(r.data.matched)} matched and saved.`, more: r.data.unmatched.length ? `Not in this campaign: ${r.data.unmatched.join(", ")}` : r.data.caveats[0] } : { text: r.message, bad: true });
  };
  return (
    <div className="mt-5 rounded-panel bg-sunken p-4 sm:p-5">
      <Field label="Campaign" className="max-w-sm"><Select value={campaignId} onChange={setCampaign} options={judge.campaigns.map((c) => ({ value: c.id, label: c.name }))} /></Field>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button icon={<DownloadSimpleIcon />} disabled={busy} onClick={() => void download()}>Download the ads to test</Button>
        <Button icon={<UploadSimpleIcon />} loading={busy} loadingLabel="Reading the file" onClick={() => file.current?.click()}>Upload the results</Button>
        <input ref={file} type="file" accept=".json,.csv,application/json,text/csv" hidden aria-label="Results file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      </div>
      <div role="status">{note && <p className={`mt-3 ${note.bad ? "text-bad-ink" : "font-[580]"}`}>{note.text}{note.more && <span className="type-note block font-[430] text-ink-2">{note.more}</span>}</p>}</div>
    </div>
  );
}
