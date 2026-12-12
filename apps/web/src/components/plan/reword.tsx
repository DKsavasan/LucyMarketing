"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Button, Dialog, Field, Textarea } from "@marketone/ui";
import { planAgain } from "@/server/plan/actions.ts";

/** Says it another way and plans again. Pass `open` to control it from a menu, or a trigger. */
export function RewordDialog({ campaignId, request, trigger, open, onOpenChange, replaces }: { campaignId: string; request: string; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; /** There is a plan that this will replace. */ replaces?: boolean }) {
  const router = useRouter();
  const [inner, setInner] = useState(false);
  const [text, setText] = useState(request);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const shown = open ?? inner, show = (next: boolean) => { if (next) { setText(request); setError(null); } (onOpenChange ?? setInner)(next); };
  const submit = () => start(async () => {
    const result = await planAgain({ campaignId, request: text.trim() }).catch(() => null);
    if (!result) return setError("That did not go through. Check your connection and try again.");
    if (!result.ok) return setError(result.error.message);
    show(false);
    router.refresh();
  });
  return (
    <Dialog
      open={shown} onOpenChange={show} trigger={trigger} title="Say it another way"
      description={replaces ? "Lucy plans again from this sentence. Changes you made to the plan are replaced." : undefined}
      footer={<><Button onClick={() => show(false)}>Cancel</Button><Button variant="primary" loading={busy} loadingLabel="Starting your plan" onClick={submit}>Plan it again</Button></>}
    >
      <Field label="What do you want to advertise?" error={error}>
        <Textarea data-autofocus rows={3} maxLength={1000} value={text} onChange={(e) => { setText(e.target.value.replace(/\n/g, " ")); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
      </Field>
    </Dialog>
  );
}
