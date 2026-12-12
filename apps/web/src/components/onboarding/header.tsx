"use client";
import Link from "next/link";
import { useRef } from "react";
import { Avatar, cn, IconButton, Menu, Wordmark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { STEP_NAMES, STEPS, stepHref, type Step } from "./steps.ts";

/** Where you are, as six small frames on a line: filled when done, tall when you are on it. */
export function SetupHeader({ step, done, open, email, canLeave }: { step: Step; done: Record<Step, boolean>; open: boolean; email: string; canLeave: boolean }) {
  const signOut = useRef<HTMLFormElement>(null);
  const at = STEPS.indexOf(step);
  return (
    <header className="sticky top-0 z-30 grid h-16 shrink-0 grid-cols-[auto_1fr_auto] items-center gap-4 bg-ground px-5 md:grid-cols-[1fr_auto_1fr] md:px-12">
      <Wordmark size={21} />
      <nav aria-label="Setup steps" className="flex items-center gap-3 max-md:justify-self-end">
        <ol className="flex items-end gap-1">
          {STEPS.map((s, i) => {
            const frame = <span className={cn("block w-3 rounded-[3.5px] rounded-b-[1.5px] transition-[height,background-color] duration-220", i === at ? "h-5 bg-mark" : done[s] ? "h-3 bg-mark opacity-60" : "h-3 bg-line-strong")} />;
            const title = `${STEP_NAMES[s]}${i === at ? ", you are here" : done[s] ? ", done" : ""}`;
            return (
              <li key={s} title={STEP_NAMES[s]}>
                {open && i !== at ? <Link href={stepHref(s)} aria-label={title} className="flex h-8 items-end rounded-chip px-0.5 hover:opacity-70">{frame}</Link> : <span aria-label={title} aria-current={i === at ? "step" : undefined} role="img" className="flex h-8 items-end px-0.5">{frame}</span>}
              </li>
            );
          })}
        </ol>
        <span className="type-label self-end pb-px text-ink-2 max-md:hidden">{STEP_NAMES[step]}</span>
      </nav>
      <div className="flex items-center gap-2 justify-self-end">
        {canLeave && <Link href={routes.results} className="rounded-control px-3 py-2 text-ink-2 hover:bg-ink/7 hover:text-ink max-md:hidden">Finish later</Link>}
        <Menu
          Link={Link} trigger={<IconButton label="Your account"><Avatar name={email} size={28} /></IconButton>}
          items={[{ type: "heading", label: email }, ...(canLeave ? [{ label: "Finish later", hint: "Your answers are kept", href: routes.results }] : []), { label: "Sign out", onSelect: () => signOut.current?.requestSubmit() }]}
        />
        <form ref={signOut} action="/auth/signout" method="post" hidden />
      </div>
    </header>
  );
}
