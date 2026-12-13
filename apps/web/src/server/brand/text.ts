import { isVerbatim, unknownNumbers } from "@marketone/core";

/** Reading helpers for scraped text. Pure functions, so the evidence checks are easy to test. */
const MAX_PAGE = 60_000;

/** Web pages repeat menus, banners and tracking links. Dropping them leaves more room for what the page says. */
export function tidyMarkdown(markdown: string): string {
  const seen = new Set<string>();
  const text = markdown
    .replace(/[​-‏﻿­]/g, "")
    .replace(/&amp;/g, "&").replace(/&nbsp;| /g, " ").replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/!\[[^\]]*\]\(data:[^)]*\)/gi, "")
    .replace(/\]\((?:javascript|data):[^)]*\)/gi, "]")
    .replace(/\\\\\n/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => {
      const key = l.trim();
      if (key.length < 25) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return clip(text, MAX_PAGE);
}

/** The words a visitor sees, without addresses, so a quote that runs across a link still matches. */
export function readable(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim().split(/\s+/).length > 2 ? alt.trim() : ""))
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/<[^>\n]{1,200}>/g, " ")
    .replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+\n/g, "\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf("\n");
  return at > max * 0.7 ? cut.slice(0, at) : cut;
}

const words = (s: string) => new Set((s.normalize("NFKC").toLocaleLowerCase("en").match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => w.slice(0, 6)));

/**
 * Can this statement be traced to the page? A quote has to be there word for word. A statement in our own words needs
 * its numbers on the page and most of its longer words too, so a model cannot fill gaps from memory.
 */
export function isSupported(claim: { text: string; quote: string | null; value?: string | null }, page: string): boolean {
  if (unknownNumbers(page, `${claim.text} ${claim.value ?? ""}`).length > 0) return false;
  if (claim.quote) return isVerbatim(claim.quote, page);
  const said = words(claim.text);
  if (said.size === 0) return false;
  const there = words(page);
  // A matching number is strong evidence on its own, so the wording around it may differ more
  return [...said].filter((w) => there.has(w)).length / said.size >= (/\d/.test(claim.text) ? 0.4 : 0.6);
}

const size = (p: { text: string }) => p.text.length;
/** Groups pages so each model call reads a sensible amount, and all calls can run side by side. */
export function inChunks<T extends { text: string }>(pages: T[], maxChars: number): T[][] {
  const out: T[][] = [];
  let used = 0;
  for (const p of pages) {
    const last = out.at(-1);
    if (!last || used + size(p) > maxChars) { out.push([p]); used = size(p); } else { last.push(p); used += size(p); }
  }
  return out;
}

export const asPages = (pages: { url: string; title?: string | null; kind?: string; text: string }[]): string =>
  pages.map((p) => `<page url="${p.url}"${p.kind ? ` kind="${p.kind}"` : ""}${p.title ? ` title="${p.title.replace(/["<>\n]/g, " ").trim()}"` : ""}>\n${p.text}\n</page>`).join("\n\n");

/** "1 fact", "2 facts". */
export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
