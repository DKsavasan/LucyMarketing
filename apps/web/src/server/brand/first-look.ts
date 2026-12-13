import type { BrandColor, BrandFont } from "@marketone/core";
import type { ScrapedPage } from "@marketone/integrations";

/** What the page's own code says about the brand, ready before any model has read a word. */
export interface FirstLook { name: string | null; colors: BrandColor[]; fonts: BrandFont[]; logoUrls: string[]; tone: string | null; /** Anything the model should know about where this came from. */ note?: string }

type Loose = { [k: string]: unknown };
const obj = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Hex or rgb() in, six-digit hex out. See-through colours are not brand colours. */
export function toHex(value: unknown): string | null {
  const s = str(value)?.toLowerCase();
  if (!s) return null;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (long) return long[2] && parseInt(long[2], 16) < 128 ? null : `#${long[1]}`;
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (!rgb || (rgb[4] && parseFloat(rgb[4]) < (rgb[4].endsWith("%") ? 50 : 0.5))) return null;
  return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
}

const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset|-apple-system|blinkmacsystemfont|segoe ui|arial|helvetica|helvetica neue|roboto|apple color emoji|segoe ui emoji|var\(.*)$/i;
/** Build tools rename fonts, for example __Inter_a1b2c3. The real name is in the middle. */
export function fontName(value: unknown): string | null {
  const first = str(value)?.split(",")[0]?.replace(/["']/g, "").trim();
  if (!first) return null;
  const name = first.replace(/^__(.+?)_(?:Fallback_)?[0-9a-f]{5,8}$/i, "$1").replace(/_/g, " ").replace(/\s*fallback$/i, "").trim();
  return name && name.length < 60 ? name : null;
}

export function firstLook(page: Pick<ScrapedPage, "branding" | "title" | "images">, siteUrl: string): FirstLook {
  const b = obj(page.branding);
  const c = obj(b.colors), images = obj(b.images), type = obj(b.typography), families = obj(type.fontFamilies);

  const colors: BrandColor[] = [];
  const add = (value: unknown, role: BrandColor["role"]) => { const hex = toHex(value); if (hex && !colors.some((x) => x.hex === hex)) colors.push({ hex, role, name: null }); };
  add(c.primary, "primary"); add(c.secondary, "secondary"); add(c.accent, "accent"); add(c.background, "background"); add(c.textPrimary ?? c.text, "text");
  add(obj(obj(b.components).buttonPrimary).background, colors.length ? "other" : "primary");

  const fonts: BrandFont[] = [];
  const addFont = (value: unknown, role: BrandFont["role"]) => {
    const family = fontName(value);
    if (family && !fonts.some((f) => f.family.toLowerCase() === family.toLowerCase())) fonts.push({ family, role, source: GENERIC.test(family) ? "system" : "unknown", fallback: null });
  };
  addFont(families.heading, "display"); addFont(families.primary ?? families.body, fonts.length ? "body" : "display");
  for (const f of Array.isArray(b.fonts) ? b.fonts.slice(0, 4) : []) addFont(obj(f).family, fonts.length === 0 ? "display" : fonts.length === 1 ? "body" : "other");

  const host = new URL(siteUrl).origin;
  const logoUrls = [images.logo, b.logo, obj(images).favicon, `${host}/apple-touch-icon.png`]
    .map(str).filter((u): u is string => !!u).map((u) => { if (u.startsWith("data:")) return u; try { return new URL(u, siteUrl).href; } catch { return ""; } }).filter(Boolean);
  const voice = obj(b.tone).voice ?? obj(b.personality).tone;
  return { name: nameFrom(str(b.brandName), page.title, siteUrl), colors: colors.slice(0, 8), fonts: fonts.slice(0, 4), logoUrls: [...new Set(logoUrls)], tone: str(voice) };
}

/** The piece of the page title that matches the web address is usually the brand's own spelling of its name. */
export function nameFrom(brandName: string | null, title: string | null, siteUrl: string): string | null {
  if (brandName && brandName.length <= 60) return brandName;
  const bare = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");
  const host = bare(new URL(siteUrl).hostname.replace(/^www\./, "").split(".")[0] ?? "");
  const parts = (title ?? "").split(/\s[|\-–—·:]\s|\s?[|–—]\s?|:\s/).map((p) => p.trim()).filter(Boolean);
  return parts.find((p) => host && (bare(p) === host || (bare(p).length > 2 && host.includes(bare(p))))) ?? (parts.length === 1 && parts[0]!.length <= 40 ? parts[0]! : null);
}

/** Last resort for the card's title, from the address alone. */
export function nameFromHost(siteUrl: string): string {
  const label = new URL(siteUrl).hostname.replace(/^www\./, "").split(".")[0] ?? "";
  return label.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
