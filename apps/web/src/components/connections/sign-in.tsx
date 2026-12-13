"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr/LockSimple";
import { Button, cn, Dialog, DemoBadge, Logo, PlatformMark, WorkingMark } from "@marketone/ui";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { connectDemo } from "@/server/brand/connection-actions.ts";
import type { ConnectionCard } from "@/server/brand/connections.ts";
import { ConnectedUntil, Details } from "./details.tsx";
import { LOOKS } from "./looks.ts";

const SHORTEST_WAIT = 1500;
type Stage = "ask" | "wait" | "done";

/**
 * Signing in to a platform, without leaving the app. The page inside looks like that platform's own, says Demo at the top, and has no
 * password field because it never needs one.
 */
export function SignIn({ card, permissions, brandName, open, onClose }: { card: ConnectionCard; permissions: string[]; brandName: string; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("ask");
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const before = useRef(card.account?.connectedAt ?? null);
  const look = LOOKS[card.platform];
  const again = card.account !== null && stage === "ask";

  useEffect(() => { if (open) { setStage("ask"); setError(null); setMore(false); before.current = card.account?.connectedAt ?? null; } }, [open]);
  // The details come from the page itself, so the last step waits until the new account is in it
  useEffect(() => { if (stage === "wait" && card.account && card.account.connectedAt !== before.current) setStage("done"); }, [stage, card.account]);

  const allow = async () => {
    setStage("wait"); setError(null);
    const [r] = await Promise.all([connectDemo({ platform: card.platform }), new Promise((done) => setTimeout(done, SHORTEST_WAIT))]);
    if (!r.ok) { setStage("ask"); return setError(r.error.message); }
    router.refresh();
  };
  if (card.mode === "live") return <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title={`Connect ${card.name}`} footer={<Button variant="primary" onClick={onClose}>Close</Button>}><p className="py-1">Signing in to a real {card.name} account is not switched on yet. Set {card.name} to demo in the demo controls to carry on with a sample account.</p></Dialog>;
  const shown = more ? permissions : permissions.slice(0, 4);

  return (
    <Dialog
      open={open} onOpenChange={(o) => { if (!o && stage !== "wait") onClose(); }} persistent={stage === "wait"}
      title={<span className="flex items-center gap-2.5">{stage === "done" ? `${card.name} is connected` : `${again ? "Reconnect" : "Connect"} ${card.name}`}<DemoBadge title="A sample account, not a real one" /></span>}
      description={stage === "done" ? undefined : "This signs in to a sample account. Nothing is shared and no password is asked for."}
      footer={stage === "done" ? <Button variant="primary" size="lg" onClick={onClose}>Done</Button> : undefined}
    >
      {stage === "done" && card.account ? (
        <div className="animate-fade-in pb-3 pt-2">
          {card.issues.length
            ? <ul className="mb-5 flex flex-col gap-2">{card.issues.map((i) => <li key={i.key} className={cn("rounded-control px-3.5 py-3", i.severity === "block" ? "bg-bad-soft text-bad-ink" : "bg-warn-soft text-warn-ink")}>{i.message}</li>)}</ul>
            : <p className="mb-5 flex items-center gap-2.5 rounded-control bg-good-soft px-3.5 py-3 text-good-ink"><CheckIcon weight="bold" className="size-4 shrink-0" />Everything needed to publish was found. Check it once.</p>}
          <Details card={card} canManage permissions={permissions} />
          {card.reconnectEveryDays && <p className="type-note mt-5 text-ink-2">{card.name} asks you to connect again every {card.reconnectEveryDays} days, next on <ConnectedUntil account={card.account} />. We remind you a few days before, and your ads keep running.</p>}
        </div>
      ) : (
        <div className="relative mb-5 mt-1 overflow-hidden rounded-panel text-[15px] shadow-[0_0_0_1px_color-mix(in_oklab,var(--ink)_16%,transparent)]" style={{ background: look.page, color: look.ink, colorScheme: look.scheme, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', fontStretch: "100%" }}>
          <div className="flex h-11 items-center gap-2 px-4 text-sm" style={{ background: look.band, borderBottom: `1px solid ${look.line}`, color: card.platform === "snapchat" ? "#16191c" : look.soft }}><LockSimpleIcon className="size-3.5" />Sample {card.name} sign-in</div>
          <div className="px-5 pb-5 pt-6 sm:px-7" aria-busy={stage === "wait"}>
            <div className="flex items-center gap-3">
              <PlatformMark platform={card.platform} size={44} decorative />
              <span aria-hidden className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-1 rounded-full" style={{ background: look.soft }} />)}</span>
              <Logo variant="tile" size={44} title="" />
            </div>
            <h3 className="mt-5 text-balance text-xl font-[700] leading-[1.25] tracking-[-0.01em]">{look.wants(PRODUCT_NAME)}</h3>
            <div className="mt-4 flex items-center gap-3 px-3.5 py-3" style={{ border: `1px solid ${look.line}`, borderRadius: Math.min(look.radius, 12) }}>
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full font-[700]" style={{ background: look.line }}>{[...brandName][0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1"><span className="block truncate font-[650]">{brandName}</span><span className="block text-sm" style={{ color: look.soft }}>Sample ad account</span></span>
            </div>
            <p className="mt-5 text-sm font-[650]">This lets {PRODUCT_NAME}:</p>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm" style={{ color: look.soft }}>{shown.map((p) => <li key={p} className="flex gap-2.5"><CheckIcon weight="bold" aria-hidden className="mt-[3px] size-3.5 shrink-0" style={{ color: look.ink }} />{p}</li>)}</ul>
            {permissions.length > 4 && !more && <button type="button" onClick={() => setMore(true)} className="mt-2 rounded-[4px] text-sm font-[650] underline underline-offset-4">Show {permissions.length - 4} more</button>}
            {error && <p role="alert" className="mt-4 rounded-control bg-[#fde8e8] px-3 py-2.5 text-sm text-[#9b1c1c]">{error}</p>}
            <div className="mt-6 flex flex-col gap-2">
              <button type="button" data-autofocus onClick={() => void allow()} disabled={stage === "wait"} className="flex h-12 items-center justify-center text-[17px] font-[700] outline-offset-4 hover:brightness-95 disabled:cursor-wait" style={{ background: look.button, color: look.onButton, borderRadius: look.radius, outlineColor: look.ink }}>
                {stage === "wait" ? <span className="flex items-center gap-3"><WorkingMark className="text-[15px]" />Signing in</span> : "Allow"}
              </button>
              <button type="button" onClick={onClose} disabled={stage === "wait"} className="h-10 text-sm font-[620] disabled:opacity-40" style={{ color: look.soft, borderRadius: look.radius }}>Not now</button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
