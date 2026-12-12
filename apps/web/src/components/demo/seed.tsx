"use client";
import { useEffect, useState } from "react";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowsClockwise";
import { IconButton, Input } from "@marketone/ui";
import { setSeed } from "@/server/demo/actions.ts";
import type { Demo } from "./use-demo.ts";

/** The number every simulated result is drawn from. The same one gives the same story again. */
export function Seed({ seed, demo }: { seed: number; demo: Demo }) {
  const [text, setText] = useState(String(seed));
  useEffect(() => setText(String(seed)), [seed]);
  const save = async (next: string) => { if (next === String(seed)) return; if (!(await demo.act("seed", () => setSeed({ seed: Number(next) })))) setText(String(seed)); };
  const fresh = () => { const next = String(1000 + Math.floor(Math.random() * 9000)); setText(next); void save(next); };
  return (
    <div className="flex items-center gap-1.5">
      <Input aria-label="Seed" value={text} inputMode="numeric" maxLength={9} className="w-28" onChange={(e) => setText(e.target.value.replace(/\D/g, ""))} onBlur={() => void (text ? save(text) : setText(String(seed)))} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setText(String(seed)); }} />
      <IconButton label="Use a new seed" loading={demo.busy === "seed"} onClick={fresh}><ArrowsClockwiseIcon /></IconButton>
    </div>
  );
}
