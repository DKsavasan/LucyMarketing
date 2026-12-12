import { ads, brand, change, products } from "./data/show.ts";

// Kept for the whole visit: while these exist the browser shows the same file again at once, without asking for it
const held: (HTMLImageElement | HTMLVideoElement)[] = [];
const rest = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function picture(src: string, tries = 3): Promise<void> {
  const img = new Image(); img.src = src;
  try { await img.decode(); held.push(img); } catch { if (tries > 1) { await rest(300); await picture(src, tries - 1); } }
}
function film(src: string): Promise<void> {
  return new Promise((done) => { const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.oncanplaythrough = v.onerror = () => done(); v.src = src; v.load(); held.push(v); });
}

/** Every picture and film, loaded and ready before the first scene, so nothing appears empty during the demo. Waits 10 seconds at most. */
export async function preload(): Promise<void> {
  const stills = new Set<string>([brand.logo, "media/brand/logo-light.png", "media/brand/avatar.png", change.src, ...products.map((p) => p.photo), ...["kallax-desk", "kallax-unit", "alex", "billy", "micke"].map((n) => `media/products/${n}-room.webp`)]);
  const films = new Set<string>();
  for (const ad of ads) { if (ad.kind === "video") films.add(ad.src); else stills.add(ad.src); if (ad.poster) stills.add(ad.poster); }
  await Promise.race([Promise.all([...[...stills].map((s) => picture(s)), ...[...films].map(film)]), rest(10_000)]);
}
