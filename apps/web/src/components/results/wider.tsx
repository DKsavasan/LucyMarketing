"use client";
import { Button } from "@marketone/ui";
import { useResults } from "./nav.tsx";

export function WiderDates({ className }: { className?: string }) {
  const { state, set } = useResults();
  if (state.range === "last_90") return null;
  return <Button className={className} variant="primary" onClick={() => set({ range: "last_90", from: null, to: null, grain: null })}>Show the last 90 days</Button>;
}
