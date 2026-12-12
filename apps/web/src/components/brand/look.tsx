"use client";
import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/ssr/UploadSimple";
import { Button, cn, Dialog, Field, Input, Popover, retint, Select, Skeleton, toast } from "@marketone/ui";
import type { BrandColor } from "@marketone/core";
import { chooseLogo, pickColors } from "@/server/brand/actions.ts";
import type { BrandView, PictureView } from "@/server/brand/view.ts";
import { useEditing } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { primaryOf, textOn } from "./words.ts";

const ROLES: { value: BrandColor["role"]; label: string; description: string }[] = [
  { value: "primary", label: "Main colour", description: "The one ads and this app lead with" }, { value: "secondary", label: "Second colour", description: "Large areas next to the main one" }, { value: "accent", label: "Accent", description: "Buttons and small details" },
  { value: "background", label: "Background", description: "What everything sits on" }, { value: "text", label: "Text", description: "Words" }, { value: "other", label: "Other", description: "Used now and then" },
];

/** The colours as blocks. Tap one to change it; the main colour also changes the app. */
export function Colors({ view }: { view: BrandView }) {
  const { canEdit, ready } = useEditing();
  const { tell } = useSave();
  const [colors, setColors] = useState(view.card.colors);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => setColors(view.card.colors), [view.card.colors]);
  if (colors.length === 0 && !ready) return <Skeleton className="h-16 max-w-[320px] rounded-media" />;

  const save = async (next: BrandColor[]) => {
    const was = colors;
    setColors(next);
    if (primaryOf({ colors: next }) !== primaryOf({ colors: was })) retint(primaryOf({ colors: next }));
    if (!(await tell(pickColors({ colors: next })))) { setColors(was); retint(primaryOf({ colors: was })); }
  };
  const close = (i: number, draft: BrandColor | null) => {
    setOpen(null);
    if (!draft) return void save(colors.filter((_, n) => n !== i));
    // Only one colour can be the main one: the old one steps back
    const next = colors.map((c, n) => (n === i ? draft : draft.role === "primary" && c.role === "primary" ? { ...c, role: "other" as const } : c));
    if (JSON.stringify(next) !== JSON.stringify(colors)) void save(next);
  };
  return (
    <ul className="flex flex-wrap items-end gap-2">
      {colors.map((c, i) => {
        const face = (
          <span className="flex h-full w-full flex-col justify-end rounded-media p-2 text-left shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]" style={{ background: c.hex, color: textOn(c.hex) }}>
            <span className="type-dense block truncate font-[600]">{ROLES.find((r) => r.value === c.role)?.label}</span><span className="type-dense block opacity-85">{c.hex.toUpperCase()}</span>
          </span>
        );
        const size = c.role === "primary" ? "h-24 w-32" : "h-16 w-28";
        return (
          <li key={`${c.hex}-${i}`} className={cn("shrink-0", size)}>
            {canEdit
              ? <ColorPopover color={c} open={open === i} onOpen={() => setOpen(i)} onClose={(d) => close(i, d)} canRemove={colors.length > 1}><button type="button" aria-label={`${ROLES.find((r) => r.value === c.role)?.label}, ${c.hex}. Change`} className="h-full w-full rounded-media">{face}</button></ColorPopover>
              : face}
          </li>
        );
      })}
      {colors.length === 0 && <li className="text-ink-3">No colours found</li>}
      {canEdit && colors.length < 8 && <li><button type="button" aria-label="Add a colour" onClick={() => { setColors([...colors, { hex: "#888888", role: "other" }]); setOpen(colors.length); }} className="flex size-16 items-center justify-center rounded-media text-ink-2 shadow-[inset_0_0_0_1.5px_var(--line-strong)] hover:text-ink hover:shadow-[inset_0_0_0_1.5px_var(--edge)]"><PlusIcon /></button></li>}
    </ul>
  );
}

function ColorPopover({ color, open, onOpen, onClose, canRemove, children }: { color: BrandColor; open: boolean; onOpen: () => void; onClose: (draft: BrandColor | null) => void; canRemove: boolean; children: React.ReactNode }) {
  const [hex, setHex] = useState(color.hex);
  const [role, setRole] = useState(color.role);
  useEffect(() => { if (open) { setHex(color.hex); setRole(color.role); } }, [open, color]);
  const good = /^#[0-9a-fA-F]{6}$/.test(hex);
  return (
    <Popover trigger={children} open={open} onOpenChange={(o) => (o ? onOpen() : onClose(good ? { ...color, hex, role } : color))} aria-label="Change this colour" className="w-[264px]">
      <div className="flex flex-col gap-3.5">
        <div className="flex items-end gap-2.5">
          <input type="color" aria-label="Pick a colour" value={good ? hex : color.hex} onChange={(e) => setHex(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-control border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-control [&::-webkit-color-swatch]:border-0" />
          <Field label="Colour code" hideLabel className="flex-1"><Input value={hex} spellCheck={false} maxLength={7} aria-invalid={!good} onChange={(e) => setHex(e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`)} /></Field>
        </div>
        <Field label="Used as"><Select options={ROLES} value={role} onChange={setRole} /></Field>
        <div className="flex justify-between gap-2">
          <Button size="sm" variant="ghost" disabled={!canRemove} onClick={() => onClose(null)}>Remove</Button>
          <Button size="sm" variant="primary" disabled={!good} onClick={() => onClose({ ...color, hex, role })}>Use this colour</Button>
        </div>
      </div>
    </Popover>
  );
}

export async function upload(file: File, fields: Record<string, string>): Promise<{ id: string }> {
  const form = new FormData();
  form.set("file", file);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const r = await fetch("/api/media", { method: "POST", body: form }).catch(() => null);
  const body = (await r?.json().catch(() => null)) as { id?: string; error?: { message: string } } | null;
  if (!r?.ok || !body?.id) throw new Error(body?.error?.message ?? "The upload did not go through. Check your connection and try again.");
  return { id: body.id };
}

export const onGround = (p: PictureView | null): string => (p?.tone === "light" ? "#1c2224" : "#ffffff");

/** The logo on the ground it was made for, with the other ones found and a place to add your own. */
export function LogoPicker({ view }: { view: BrandView }) {
  const { canEdit } = useEditing();
  const { save } = useSave();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const use = async (key: string, run: () => Promise<string>) => {
    setBusy(key);
    try { await save(chooseLogo({ assetId: await run() })); toast.good("Logo saved"); setOpen(false); } catch (e) { toast.bad(e instanceof Error ? e.message : "That logo did not save. Try again."); }
    setBusy(null);
  };
  const face = view.logo
    ? <span className="flex h-24 w-40 items-center justify-center rounded-media p-4 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]" style={{ background: onGround(view.logo) }}><img src={view.logo.url} alt={`${view.name} logo`} className="max-h-full max-w-full object-contain" /></span>
    : view.status === "scanning" ? <Skeleton className="h-24 w-40 rounded-media" /> : <span className="flex h-24 w-40 items-center justify-center rounded-media text-ink-3 shadow-[inset_0_0_0_1.5px_var(--line-strong)]">No logo yet</span>;
  return (
    <div className="flex flex-wrap items-end gap-3">
      {face}
      {canEdit && (
        <Dialog open={open} onOpenChange={setOpen} title="Your logo" description="It goes on your ads, on a background it can be read on." trigger={<Button size="sm">{view.logo ? "Change logo" : "Add your logo"}</Button>}>
          <div className="grid grid-cols-2 gap-2.5 pb-2 sm:grid-cols-3">
            {view.logos.map((l) => (
              <button key={l.id} type="button" aria-pressed={l.id === view.logo?.id} aria-label={`Use this logo${l.tone ? `, ${l.tone} version` : ""}`} disabled={busy !== null} onClick={() => void use(l.id, async () => l.id)} className={cn("relative flex h-28 items-center justify-center rounded-media p-4", l.id === view.logo?.id ? "shadow-[inset_0_0_0_2.5px_var(--accent-ink)]" : "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1.5px_var(--edge)]", busy === l.id && "opacity-50")} style={{ background: onGround(l) }}>
                <img src={l.url} alt="" className="max-h-full max-w-full object-contain" />
                {l.id === view.logo?.id && <span className="absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-chip bg-accent text-xs text-on-accent"><CheckIcon weight="bold" /></span>}
              </button>
            ))}
            <button type="button" disabled={busy !== null} onClick={() => file.current?.click()} className="flex h-28 flex-col items-center justify-center gap-1.5 rounded-media text-ink-2 shadow-[inset_0_0_0_1.5px_var(--line-strong)] hover:text-ink hover:shadow-[inset_0_0_0_1.5px_var(--edge)]">
              <UploadSimpleIcon className="size-5" /><span className="type-label">{busy === "upload" ? "Uploading" : "Upload a file"}</span>
            </button>
          </div>
          <p className="type-note pb-3 text-ink-2">A PNG or SVG with a clear background works best.</p>
          <input ref={file} type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void use("upload", async () => (await upload(f, { kind: "logo" })).id); }} />
        </Dialog>
      )}
    </div>
  );
}
