"use client";
import { useState } from "react";
import { Button, Dialog, Field, Segmented, Textarea } from "@marketone/ui";
import type { AdCard } from "@/server/generation/views.ts";
import { plural } from "./words.ts";

/** New versions of an ad that works, each with its own opening and scene. */
export function MoreLikeThis({ ad, onMake, onClose }: { ad: AdCard | null; onMake: (ad: AdCard, count: number, instruction: string) => Promise<boolean>; onClose: () => void }) {
  const [count, setCount] = useState("2"), [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const make = async () => { if (!ad) return; setBusy(true); const done = await onMake(ad, Number(count), text.trim()); setBusy(false); if (done) { setText(""); onClose(); } };
  return (
    <Dialog open={ad !== null} onOpenChange={(open) => { if (!open) onClose(); }} size="sm" title="Make more like this" description={ad ? `New versions of “${ad.headline}”. They keep the idea and the offer, with a different opening and picture.` : undefined}
      footer={<Button variant="primary" loading={busy} onClick={() => void make()}>Make {plural(Number(count), "version")}</Button>}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4"><span className="type-label" id="how-many">How many</span><Segmented aria-label="How many" value={count} onChange={setCount} options={["1", "2", "3"].map((v) => ({ value: v, label: v }))} /></div>
        <Field label="Anything that should be different?" optional><Textarea rows={2} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder="Show it in the evening, and mention delivery" /></Field>
      </div>
    </Dialog>
  );
}
