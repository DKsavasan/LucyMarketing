import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { Button, DemoBadge, Field, FRAME_SHAPES, Input, Wordmark, type LineupFrame } from "@marketone/ui";
import { useAutoClick, useBeats, useElapsed, useStage, useTyping } from "../stage.tsx";
import { EXAMPLES, framesFor } from "./opening/example-ads.tsx";
import "./opening/opening.css";

/** Lucy's real sign-up page: the form on the left, one sentence turning into five ads on the right. */
export default function Signup() {
  return (
    <div className="flex min-h-dvh flex-col lg:grid lg:h-dvh lg:min-h-[660px] lg:grid-cols-[minmax(380px,29%)_1fr]">
      <header className="flex h-14 shrink-0 items-center justify-between px-5 sm:px-10 lg:hidden"><Wordmark size={21} /><DemoBadge /></header>
      <main className="flex flex-col px-5 pb-10 pt-7 max-lg:order-last sm:px-10 lg:pb-10 lg:pt-12">
        <div className="max-lg:hidden"><Wordmark size={24} /></div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col lg:justify-center"><Form /></div>
        <div className="max-lg:hidden"><DemoBadge title="Sample ad accounts and simulated results" /></div>
      </main>
      <Hero />
    </div>
  );
}

const EMAIL = "marketing@ikea.example", PASSWORD = "billy-kallax-365";

function Form() {
  const { next, paused, speed } = useStage();
  const beat = useBeats([200, 900]);
  const email = useTyping(EMAIL, beat >= 1, 34), password = useTyping(PASSWORD, beat >= 2 && email.done, 34);
  const [own, setOwn] = useState<{ email?: string; password?: string }>({});
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useAutoClick(button, password.done && !busy, 2450);
  const made = useBeats([650], busy);
  useEffect(() => { if (made) next(); }, [made, next]);
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (busy) next(); else setBusy(true); }} style={{ "--speed": speed, "--play": paused ? "paused" : "running" } as CSSProperties}>
      <h1 className="type-title">Create your account</h1>
      <p className="mt-2 text-ink-2">Next, you paste your website. That is all it takes to start.</p>
      <div className="mt-7 flex flex-col gap-4">
        <Field label="Email"><Input size="lg" type="email" autoComplete="off" spellCheck={false} value={own.email ?? email.typed} onChange={(e) => setOwn({ ...own, email: e.target.value })} /></Field>
        <Field label="Password" hint="At least 8 characters.">
          <Input
            size="lg" type={visible ? "text" : "password"} autoComplete="off" value={own.password ?? password.typed} onChange={(e) => setOwn({ ...own, password: e.target.value })}
            after={<button type="button" aria-label={visible ? "Hide the password" : "Show the password"} aria-pressed={visible} onClick={() => setVisible(!visible)} className="-mr-1.5 flex size-8 items-center justify-center rounded-chip text-[19px] hover:text-ink">{visible ? <EyeSlashIcon /> : <EyeIcon />}</button>}
          />
        </Field>
        <Button ref={button} type="submit" variant="primary" size="lg" block className="mt-1" loading={busy} loadingLabel="Creating your account">Create account</Button>
      </div>
      <p className="mt-8 text-ink-2">Already have an account? <span className="font-[600] text-accent-ink underline underline-offset-4">Sign in</span></p>
    </form>
  );
}

/** The first line of the sentence is already there, so the whole of it stands still within a second. */
const TYPE_FROM = 150, PER_LETTER = 32, FRAME_EVERY = 130, LOOP = 16_000;
const ADS = EXAMPLES.map((e) => framesFor(e));
const SUM = ADS[0]!.reduce((n, f) => n + FRAME_SHAPES[f.aspect].w, 0);

/** The product in one picture. The first example is all a quick visitor sees; stay longer and other businesses follow. */
function Hero() {
  const { paused, speed } = useStage();
  const ms = useElapsed();
  const round = Math.floor(ms / LOOP), at = round % EXAMPLES.length, now = ms - round * LOOP;
  const example = EXAMPLES[at]!;
  const ahead = example.idea.indexOf("\n") + 1;
  const letters = Math.max(ahead, Math.min(example.idea.length, Math.floor((now - TYPE_FROM) / PER_LETTER) + ahead));
  const typing = letters < example.idea.length;
  const up = Math.max(0, Math.floor((now - TYPE_FROM - (example.idea.length - ahead) * PER_LETTER - 150) / FRAME_EVERY) + 1);
  return (
    <aside
      data-theme="dark" aria-label="Examples" className="relative flex flex-col overflow-hidden px-5 pb-6 pt-6 text-white sm:px-10 lg:justify-between lg:pb-9 lg:pt-11"
      style={{ background: `color-mix(in oklab, ${example.color} 66%, black)`, transition: "background-color 900ms cubic-bezier(.4,0,.2,1)", "--speed": speed, "--play": paused ? "paused" : "running" } as CSSProperties}
    >
      <div>
        <p className="text-lg text-white/85 max-lg:hidden">{example.kind[0]!.toUpperCase() + example.kind.slice(1)} typed this</p>
        <p className="mt-3 whitespace-pre-line font-[690] leading-[0.94] tracking-[-0.042em] lg:mt-5" style={{ fontSize: "clamp(40px, min(7.7vw, 12.6dvh), 132px)", fontStretch: "125%" }}>
          <span className="sr-only">{example.idea}</span>
          <span aria-hidden>{example.idea.slice(0, letters)}{typing && <span className="relative inline-block h-[0.74em] w-0 align-baseline"><span className="absolute bottom-0 left-[0.05em] h-full w-[0.06em] bg-white" /></span>}<span className="invisible">{example.idea.slice(letters)}</span></span>
        </p>
      </div>
      <div className="mt-8">
        {/* The line runs on to the edge of the window, the way the real product's shelf does */}
        <div className="-mr-5 border-b-2 border-white sm:-mr-10">
          <div className="mr-5 [container-type:inline-size] sm:mr-10">
            <div className="flex items-end gap-[10px]" style={{ "--H": `calc((100cqi - 41px) / ${SUM})` } as CSSProperties}>{ADS[at]!.map((f, i) => <Stand key={f.id} frame={f} on={up > i} />)}</div>
          </div>
        </div>
        <div className="[container-type:inline-size]"><div className="type-dense flex gap-[10px] text-[14px] pt-2.5 [&_*]:!text-white" style={{ "--H": `calc((100cqi - 41px) / ${SUM})` } as CSSProperties}>{ADS[at]!.map((f, i) => <span key={f.id} className={`shrink-0 transition-opacity duration-220 ${up > i ? "" : "opacity-40"}`} style={{ width: `calc(var(--H) * ${FRAME_SHAPES[f.aspect].w})` }}>{f.caption}</span>)}</div></div>
        <div className="mt-6 flex items-end justify-between gap-6 max-lg:hidden">
          <p className="text-[28px] font-[620] leading-none tracking-[-0.02em]">One sentence becomes five ads</p>
          <div aria-hidden className="flex items-end gap-2">{EXAMPLES.map((e, i) => <span key={e.key} className={`block w-3.5 rounded-[4px] rounded-b-[2px] transition-[height,background-color] duration-220 ${i === at ? "h-6 bg-white" : "h-3.5 bg-white/35"}`} />)}</div>
        </div>
      </div>
    </aside>
  );
}

const Stand = memo(function Stand({ frame, on }: { frame: LineupFrame; on: boolean }) {
  const shape = FRAME_SHAPES[frame.aspect];
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-media rounded-b-none shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.24)]" style={{ width: `calc(var(--H) * ${shape.w})`, height: `calc(var(--H) * ${shape.t})` }}>
      {on && <span className="op-unfold absolute inset-0 block">{frame.element}</span>}
    </span>
  );
});
