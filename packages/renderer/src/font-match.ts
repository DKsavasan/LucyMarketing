export type FontClass = "serif" | "grotesk" | "geometric" | "rounded" | "slab" | "mono" | "display";

/** Closest free family on Google Fonts for each class of typeface. */
const CLASS_FAMILY: Record<FontClass, string> = {
  serif: "Source Serif 4",
  grotesk: "Archivo",
  geometric: "Outfit",
  rounded: "Nunito",
  slab: "Roboto Slab",
  mono: "JetBrains Mono",
  display: "Anton",
};

/** Relatives that also carry Cyrillic, Greek or Vietnamese letters, for brands whose own font stops at Latin. */
const WIDE_FAMILY: Record<FontClass, string> = {
  serif: "Source Serif 4",
  grotesk: "Inter",
  geometric: "Montserrat",
  rounded: "Nunito",
  slab: "Roboto Slab",
  mono: "JetBrains Mono",
  display: "Oswald",
};

/** Commercial and system families that have a well-known free relative. Keys are normalised with `key()`. */
const KNOWN: Record<string, { family: string; fontClass: FontClass }> = Object.fromEntries(
  (
    [
      ["grotesk", "Inter", ["SF Pro", "SF Pro Display", "SF Pro Text", "San Francisco", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Söhne", "Suisse Int'l", "Suisse Intl", "Untitled Sans", "Neue Montreal", "Basier Square", "Aeonik", "Satoshi", "General Sans", "Switzer"]],
      ["grotesk", "Archivo", ["Helvetica", "Helvetica Neue", "Helvetica Now", "Neue Haas Grotesk", "Arial", "Univers", "Akkurat", "Akzidenz Grotesk", "Aktiv Grotesk", "Nimbus Sans", "sans-serif", "Founders Grotesk", "Druk Text", "Monument Grotesk"]],
      ["grotesk", "Work Sans", ["Graphik", "Maison Neue", "Calibre", "National", "National 2", "Theinhardt", "Scto Grotesk"]],
      ["grotesk", "Source Sans 3", ["Frutiger", "Myriad", "Myriad Pro", "Verdana", "Tahoma", "Lucida Grande", "Trebuchet MS", "Calibri", "FF Meta", "FF Dax"]],
      ["geometric", "Montserrat", ["Gotham", "Proxima Nova", "Proxima Soft", "Metropolis", "Cera Pro", "Cera"]],
      ["geometric", "Jost", ["Futura", "Futura PT", "Avant Garde", "ITC Avant Garde Gothic", "Century Gothic", "Twentieth Century"]],
      ["geometric", "Nunito Sans", ["Avenir", "Avenir Next", "Brandon Grotesque", "Sofia Pro"]],
      ["geometric", "Plus Jakarta Sans", ["Gilroy", "Euclid Circular", "Euclid Circular A", "Euclid Circular B", "GT Walsheim", "GT Walsheim Pro", "TT Norms", "Product Sans", "Google Sans", "Cabinet Grotesk", "Clash Grotesk"]],
      ["geometric", "Outfit", ["Circular", "Circular Std", "LL Circular", "Lineto Circular", "Airbnb Cereal", "Cereal"]],
      ["rounded", "Nunito", ["SF Pro Rounded", "Gotham Rounded", "Proxima Nova Soft", "VAG Rounded", "Arial Rounded", "Arial Rounded MT Bold", "Brandon Text Rounded", "Din Rounded"]],
      ["serif", "Source Serif 4", ["Tiempos", "Tiempos Text", "Tiempos Headline", "Georgia", "Times", "Times New Roman", "Lyon", "Lyon Text", "Publico", "Mercury", "Chronicle", "Charter", "Cambria", "serif"]],
      ["serif", "EB Garamond", ["Garamond", "Adobe Garamond", "Adobe Garamond Pro", "Garamond Premier Pro", "Sabon", "Palatino", "Palatino Linotype", "Baskerville", "Caslon", "Adobe Caslon Pro", "Minion", "Minion Pro"]],
      ["serif", "Playfair Display", ["Didot", "Bodoni", "Bauer Bodoni", "Chronicle Display", "Freight Display", "Noe Display", "Domaine Display"]],
      ["serif", "Cormorant", ["Canela", "Canela Deck", "Canela Text", "Ogg", "Saol Display", "Romie"]],
      ["serif", "Fraunces", ["Recoleta", "Cooper", "Cooper Black", "Windsor", "Souvenir", "Reckless", "Reckless Neue", "GT Super", "GT Alpina", "Larken"]],
      ["slab", "Roboto Slab", ["Rockwell", "Clarendon", "Archer", "Sentinel", "Museo Slab", "Adelle", "Courier Prime Slab"]],
      ["mono", "JetBrains Mono", ["SF Mono", "Menlo", "Monaco", "Consolas", "GT America Mono", "Söhne Mono", "Operator Mono", "Berkeley Mono", "monospace"]],
      ["mono", "Courier Prime", ["Courier", "Courier New", "American Typewriter"]],
      ["display", "Anton", ["Druk", "Druk Wide", "Druk Condensed", "Impact", "Compacta", "Haettenschweiler", "Tusker Grotesk", "Champion Gothic"]],
      ["display", "Barlow Condensed", ["DIN Condensed", "Trade Gothic Condensed", "Knockout", "Alternate Gothic", "Franklin Gothic Condensed", "Helvetica Neue Condensed", "Tungsten", "Refrigerator Deluxe"]],
      ["grotesk", "Barlow", ["DIN", "DIN Next", "FF DIN", "DIN Pro", "DIN 2014", "Interstate"]],
      ["grotesk", "Libre Franklin", ["Franklin Gothic", "ITC Franklin Gothic", "Trade Gothic", "News Gothic", "Benton Sans"]],
      ["geometric", "Space Grotesk", ["Aeonik Pro", "Roobert", "Neue Machina", "Eurostile", "Microgramma"]],
    ] as [FontClass, string, string[]][]
  ).flatMap(([fontClass, family, names]) => names.map((n) => [key(n), { family, fontClass }])),
);

/** Checked in order: a "Slab Serif Rounded" is a slab before it is a serif. */
const NAME_HINTS: [RegExp, FontClass][] = [
  [/mono|code|typewriter|courier|console/, "mono"],
  [/slab|egyptian|clarendon|rockwell/, "slab"],
  [/round|soft|bubble|nunito|quicksand|fredoka|varela|comfortaa|baloo/, "rounded"],
  [/condensed|compressed|narrow|poster|impact|stencil|black(letter)?$|display sans|bebas|anton|oswald|league gothic|headline gothic/, "display"],
  [/sans|grotes[kq]|gothic|neue|helvet|univers|inter$|roboto|arial/, "grotesk"],
  [/geometric|circular|circle|futur|avant|gotham|poppins|montserrat|outfit|jost|lexend|urbanist|sora|walsheim|euclid/, "geometric"],
  [/serif|roman|garamond|caslon|bodoni|didot|baskerville|times|georgia|antiqua|playfair|lora|merriweather|bembo|text$|book$|display$|editorial|cormorant|fraunces|spectral/, "serif"],
];

function key(family: string): string {
  return family
    .normalize("NFKD")
    .replace(/[̀-ͯ"'’]/g, "")
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\b(variable|var|vf|web|webfont|std|regular|medium|bold|semibold|light|trial)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyFamily(family: string): FontClass {
  const k = key(family);
  const known = KNOWN[k];
  if (known) return known.fontClass;
  return NAME_HINTS.find(([pattern]) => pattern.test(k))?.[1] ?? "grotesk";
}

/** A relative with the widest set of letters, for text the closest match cannot set. */
export const pickWideFamily = (family: string): string => WIDE_FAMILY[classifyFamily(family)];

/** The free Google family that looks closest to one that cannot be fetched. */
export function pickFallbackFamily(family: string): string {
  return KNOWN[key(family)]?.family ?? CLASS_FAMILY[classifyFamily(family)];
}
