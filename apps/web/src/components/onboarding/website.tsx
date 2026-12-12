"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, cn, Lineup } from "@marketone/ui";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { startScan } from "@/server/brand/actions.ts";
import { Body } from "./foot.tsx";
import { stepHref } from "./steps.ts";

/** One field and nothing else to think about. */
export function Website({ known }: { known: string }) {
  const router = useRouter();
  const [url, setUrl] = useState(known);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [moving, move] = useTransition();
  const working = busy || moving;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (working) return;
    if (!url.trim()) return setError("Paste your website address.");
    setBusy(true); setError(null);
    const r = await startScan({ url: url.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    move(() => router.push(stepHref("card")));
  };
  return (
    <Body className="justify-between gap-12 pb-0 pt-[7vh] md:pt-[12vh]">
      <form onSubmit={submit} noValidate className="w-full max-w-[860px]">
        <h1 className="type-display max-w-[15ch]">What is your website?</h1>
        <div className={cn("mt-8 flex items-center gap-2 rounded-panel bg-raised p-2 shadow-[inset_0_0_0_1.5px_var(--edge)] transition-shadow focus-within:shadow-[inset_0_0_0_2.5px_var(--accent-ink)] max-md:flex-col max-md:items-stretch md:mt-11", error && "shadow-[inset_0_0_0_2px_var(--bad)]")}>
          <input
            autoFocus type="url" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-label="Your website address" aria-invalid={Boolean(error) || undefined} aria-describedby="website-note"
            placeholder="yourbusiness.com" value={url} disabled={working} onChange={(e) => { setUrl(e.target.value); setError(null); }}
            className="h-14 min-w-0 flex-1 bg-transparent px-3.5 text-xl max-md:flex-none md:text-2xl font-[560] tracking-[-0.015em] outline-none placeholder:font-[430] md:h-16"
          />
          <Button type="submit" variant="primary" size="lg" className="md:h-16 md:px-8" loading={working} loadingLabel="Opening your website">Read my website</Button>
        </div>
        <p id="website-note" role={error ? "alert" : undefined} className={cn("mt-3.5 max-w-[60ch]", error ? "text-bad-ink" : "text-ink-2")}>{error ?? `${PRODUCT_NAME} reads what anyone can see there and fills in your brand for you. A shop page or a booking page works too.`}</p>
      </form>
      <div aria-hidden className="-mr-5 md:-mr-12"><Lineup mode={working ? "loading" : "empty"} height={230} align="start" gap={14} /></div>
    </Body>
  );
}
