/** What the last request changed and is still in the ad, so it can be shown and taken back. */
export interface Change { instruction: string; words: { path: string; before: string | null; after: string | null }[]; visual: boolean; at: string }
export interface Edit { field: string; instruction: string | null; before: unknown; after: unknown; at: string }

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** Edits come newest first. One request writes all its edits at the same moment; anything typed or undone later wins over it. */
export function lastChange(edits: Edit[]): Change | null {
  const newest = edits.find((e) => e.instruction !== null);
  if (!newest) return null;
  const live = edits.filter((e) => e.at === newest.at && e.instruction === newest.instruction && edits.find((x) => x.field === e.field) === e);
  const words = live.filter((e) => e.field !== "visual" && e.field !== "script").map((e) => ({ path: e.field, before: str(e.before), after: str(e.after) }));
  const visual = live.some((e) => e.field === "visual");
  return words.length || visual ? { instruction: newest.instruction as string, words, visual, at: newest.at } : null;
}
/** Filmed scenes cannot be taken back one by one, so a video only gets its words back. */
export const canUndo = (change: Change | null, format: string): boolean => !!change && (change.words.length > 0 || (change.visual && format !== "video"));

const PLACES: Record<string, string> = { meta: "Meta", tiktok: "TikTok", snapchat: "Snapchat", reddit: "Reddit", x: "X" };
const PARTS: Record<string, string> = { headline: "Headline", body: "Text", button: "Button", sub: "Second line", price: "Price", brandName: "Name", displayUrl: "Link" };
/** "platforms.meta.headline" as people would say it: Headline on Meta. `cards` is how many cards of its own a carousel has; the overlay is the one after them. */
export function partName(path: string, cards = 0): string {
  const [root, place = "", name = ""] = path.split(".");
  if (root === "platforms") return `${PARTS[name] ?? "Text"} on ${PLACES[place] ?? place}`;
  return root === "frames" ? `${PARTS[name] ?? "Text"} on card ${Number(place) + 1}` : `${PARTS[place] ?? "Text"} on the ${cards ? "last card" : "picture"}`;
}
/** Which of a carousel's cards look different after a change, counted from 0. `of` is every card, the closing one included. */
export function changedCards(change: Change, of: number): number[] {
  return Array.from({ length: of }, (_, i) => i).filter((i) => change.visual || change.words.some((w) => w.path.startsWith(`frames.${i}.`) || (i === of - 1 && w.path.startsWith("overlay."))));
}
