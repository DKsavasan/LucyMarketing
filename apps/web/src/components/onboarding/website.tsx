"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type CSSProperties } from "react";
import { Button, cn } from "@marketone/ui";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { startScan } from "@/server/brand/actions.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { Body } from "./foot.tsx";
import { stepHref } from "./steps.ts";
import { Told } from "./told.tsx";

/** One field and nothing else to think about, or a few lines for someone who has no website. */
export function Website({ brand, tell }: { brand: BrandView | null; tell?: boolean }) {
  const told = brand?.described ? brand : null;
  const [without, setWithout] = useState(tell || told !== null);
  return without ? <Told known={told} onWebsite={() => setWithout(false)} /> : <Address known={told ? "" : (brand?.host ?? "")} onWithout={() => setWithout(true)} />;
}

/** The address is as large as the line allows. A long one gets smaller instead of running off the end. */
const sizeOf = (text: string): CSSProperties => ({ "--fit": Math.min(1, 15 / Math.max(1, text.length)), fontSize: "max(22px, calc(clamp(38px, 8.1cqi, 108px) * var(--fit)))", fontStretch: "125%" } as CSSProperties);

function Address({ known, onWithout }: { known: string; onWithout: () => void }) {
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
    <Body className="pb-10">
      <form onSubmit={submit} noValidate className="pt-[clamp(36px,13dvh,132px)] [container-type:inline-size]">
        <h1 className="type-verdict">Paste your website</h1>
        <div className={cn("mt-[clamp(56px,15dvh,150px)] transition-colors md:flex md:items-end md:gap-8 md:border-b-2", error ? "border-bad" : "border-ink")}>
          <input
            autoFocus type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-label="Your website address" aria-invalid={Boolean(error) || undefined} aria-describedby="website-note"
            placeholder="yourshop.com" value={url} disabled={working} onChange={(e) => { setUrl(e.target.value.replace(/^https:\/\//i, "")); setError(null); }}
            className={cn("h-[clamp(64px,10cqi,132px)] w-full min-w-0 flex-1 bg-transparent font-[660] leading-none tracking-[-0.045em] text-ink caret-accent-ink outline-none placeholder:text-ink/25 max-md:border-b-2", error ? "border-bad" : "border-ink")}
            style={sizeOf(url || "yourshop.com")}
          />
          <Button type="submit" variant="primary" size="lg" className="h-16 shrink-0 px-8 text-lg max-md:mt-5 max-md:w-full md:mb-4" loading={working} loadingLabel="Opening your website">Read my website</Button>
        </div>
        <p id="website-note" role={error ? "alert" : undefined} className={cn("mt-5 max-w-[60ch] text-lg", error ? "text-bad-ink" : "text-ink-2")}>{error ?? `${PRODUCT_NAME} reads what anyone can see there and fills in your brand for you.`}</p>
        <Button type="button" variant="quiet" size="lg" className="mt-9 max-md:w-full" disabled={working} onClick={onWithout}>I don't have a website</Button>
      </form>
    </Body>
  );
}
