import { BrandCard } from "@marketone/core";
import type { Json } from "@marketone/core/db";

const Colors = BrandCard.shape.colors;

/** The one colour the app wears: the brand's main colour, or null before there is a brand. */
export function brandColor(card: Json | null | undefined): string | null {
  const raw = card && typeof card === "object" && !Array.isArray(card) ? card.colors : null;
  const colors = Colors.safeParse(raw);
  if (!colors.success) return null;
  return (colors.data.find((c) => c.role === "primary") ?? colors.data.find((c) => c.role === "accent") ?? colors.data[0])?.hex ?? null;
}
