/** The type classes for a page's one large sentence, by its length, so a sentence keeps its size from screen to screen. */
export function sentenceType(text: string | null | undefined): string {
  const length = [...(text ?? "").trim()].length;
  if (length <= 40) return "type-display";
  if (length <= 80) return "type-verdict";
  return "type-verdict text-[clamp(22px,2.5vw,34px)] leading-[1.16]";
}
