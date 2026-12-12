import { cn, DemoBadge } from "@marketone/ui";

/** The test audience's score out of five, always marked when the audience is simulated. */
export function AudienceScore({ score, simulated, size = "md", className }: { score: number; simulated: boolean; size?: "sm" | "md"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)}>
      <span className="tabular" title="How the test audience scored it, from 0 to 5">
        <span className={cn("font-[660]", size === "md" ? "text-lg" : "text-base")}>{score.toFixed(1)}</span>
        <span className="text-sm text-ink-2"> of 5</span>
      </span>
      {simulated && <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>}
    </span>
  );
}
