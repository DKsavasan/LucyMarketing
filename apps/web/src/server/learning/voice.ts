import "server-only";
import { trigramSimilarity, type CreativeSettings } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { asJson, asObject } from "@/server/results/util.ts";
import { learningRules } from "./rules.ts";

export interface TextEdit { adId: string; before: string; after: string }
type Preference = CreativeSettings["voicePreferences"][number];
const MAX_PREFERENCES = 20;

const EMOJI = /\p{Extended_Pictographic}/u;
/** Whole words of four letters or more: shorter ones come and go with any rewrite. */
const wordsOf = (s: string) => new Set((s.toLowerCase().match(/[\p{L}][\p{L}'’-]{3,}/gu) ?? []).map((w) => w.replace(/['’-]+$/, "")));

/**
 * What the owner keeps doing to ads by hand. The same change on several ads, and never the opposite, becomes a rule.
 * Requests typed as a sentence are learned from separately, when they are made.
 */
export function habitsIn(edits: readonly TextEdit[], minAds: number): { rule: string; ads: number }[] {
  const removed = new Map<string, Set<string>>(), kept = new Map<string, number>(), added = new Set<string>();
  const note = (key: string, adId: string) => { const ads = removed.get(key) ?? new Set<string>(); ads.add(adId); removed.set(key, ads); };
  for (const e of edits) {
    const before = wordsOf(e.before), after = wordsOf(e.after);
    for (const w of before) { if (after.has(w)) kept.set(w, (kept.get(w) ?? 0) + 1); else note(`word:${w}`, e.adId); }
    for (const w of after) if (!before.has(w)) added.add(`word:${w}`);
    const mark = (key: string, test: (s: string) => boolean) => { if (test(e.before) && !test(e.after)) note(key, e.adId); else if (!test(e.before) && test(e.after)) added.add(key); };
    mark("!", (s) => s.includes("!")); mark("emoji", (s) => EMOJI.test(s));
    if (e.before.length > 40 && e.after.length < e.before.length * 0.7) note("shorter", e.adId); else if (e.after.length > e.before.length * 1.2) added.add("shorter");
  }
  const text = (key: string) => (key === "!" ? "Do not use exclamation marks." : key === "emoji" ? "Do not use emoji." : key === "shorter" ? "Keep the text short. The owner cuts long versions down." : `Avoid the word "${key.slice(5)}". The owner keeps taking it out.`);
  // A word the owner leaves in as often as it goes out was not the reason for the edit
  return [...removed].filter(([key, ads]) => ads.size >= minAds && !added.has(key) && (kept.get(key.slice(5)) ?? 0) < ads.size)
    .map(([key, ads]) => ({ rule: text(key), ads: ads.size })).sort((a, b) => b.ads - a.ads).slice(0, 5);
}

/** Adds new habits to the brand's voice preferences, where every prompt reads them and the owner can remove them. */
export async function learnVoice(i: { workspaceId: string; brandId: string }): Promise<string[]> {
  const db = serviceDb(), { voice } = await learningRules();
  const rows = must(await db.from("ad_edits").select("ad_id, before, after, ads!inner (brand_id)").eq("workspace_id", i.workspaceId).eq("ads.brand_id", i.brandId).is("instruction", null).not("edited_by", "is", null).order("created_at", { ascending: false }).limit(300));
  const edits = rows.flatMap((r) => (typeof r.before === "string" && typeof r.after === "string" && r.before !== r.after ? [{ adId: r.ad_id, before: r.before, after: r.after }] : []));
  const habits = habitsIn(edits, voice.minAds);
  if (habits.length === 0) return [];
  const [brand, dropped] = await Promise.all([
    db.from("brands").select("creative_settings").eq("id", i.brandId).eq("workspace_id", i.workspaceId).maybeSingle().then(ok),
    // A rule the owner removed is not learned again from the same old edits
    db.from("audit_log").select("detail").eq("workspace_id", i.workspaceId).eq("action", "brand.voice_preference_removed").order("created_at", { ascending: false }).limit(200).then(must),
  ]);
  if (!brand) return [];
  const settings = asObject(brand.creative_settings), had = (Array.isArray(settings.voicePreferences) ? settings.voicePreferences : []) as Preference[];
  const dismissed = new Set(dropped.map((d) => String(asObject(d.detail).rule)));
  const fresh = habits.filter((h) => !dismissed.has(h.rule) && !had.some((p) => p.rule === h.rule || trigramSimilarity(p.rule, h.rule) >= 0.8));
  if (fresh.length === 0) return [];
  const added = fresh.map((h): Preference => ({ rule: h.rule, learnedFrom: `Edits to ${h.ads} ads`, at: new Date().toISOString() }));
  ok(await db.from("brands").update({ creative_settings: asJson({ ...settings, voicePreferences: [...had, ...added].slice(-MAX_PREFERENCES) }) }).eq("id", i.brandId).eq("workspace_id", i.workspaceId));
  return added.map((a) => a.rule);
}
