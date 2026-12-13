import "server-only";
import { unsupportedNumbers } from "@marketone/core";
import { sourcesOf, wordCheck } from "./critic.ts";
import type { GenContext, GenDeps } from "./context.ts";

/** Whether the rule is about what a business says of itself. The others are about tone, where a fact changes nothing. */
const needsProof = (reason: string | null): boolean => /\bclaims?\b|\bpromises\b|\bfacts\b/i.test(reason ?? "");
const says = (source: string, words: string): boolean => source.toLowerCase().includes(words.toLowerCase());

/**
 * A short note for words the owner typed, when platforms often turn them down or a price is in none of the facts. It only looks things up, so it is free,
 * and it never stops anyone: what the owner types is theirs.
 */
export async function claimNotes(deps: Pick<GenDeps, "db">, ctx: GenContext, typed: { path: string; text: string }[]): Promise<Record<string, string>> {
  if (!typed.length) return {};
  const sources = await sourcesOf(deps, ctx), out: Record<string, string> = {};
  for (const { path, text } of typed) {
    const { hits, inventedAmounts } = wordCheck(ctx, [text], sources);
    const risky = hits.filter((h) => h.scope === "policy"), claim = risky.find((h) => needsProof(h.reason) && !sources.some((s) => says(s, h.match) && unsupportedNumbers(h.match, [s]).length === 0)), tone = risky.find((h) => !needsProof(h.reason));
    if (claim) out[path] = `None of your facts backs up “${claim.match.trim()}”, and platforms often turn that down. Keep it only if you can prove it.`;
    else if (tone) out[path] = `Platforms often turn down ads with “${tone.match.trim()}” in them. Other words are safer.`;
    else if (inventedAmounts[0]) out[path] = `“${inventedAmounts[0].trim()}” is in none of your facts. Check that it is right before this ad runs.`;
  }
  return out;
}
