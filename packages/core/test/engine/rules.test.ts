import { describe, expect, it } from "vitest";
import type { EngineRule, RuleSubject } from "../../src/index.ts";
import { RULE_FIELDS, RuleParams, applyFixes, dailyMinimum, graphemeLength, nearestBracket, preflight, validateAgainstRules } from "../../src/index.ts";

const rule = (r: Partial<EngineRule> & Pick<EngineRule, "kind" | "field">): EngineRule => ({ ruleKey: `${r.field}.${r.kind}`, level: "ad", goal: null, params: {}, fix: "ask", severity: "block", message: "Not allowed", question: null, effectiveFrom: null, ...r });
const media = (aspect: string, extra = {}) => ({ assetId: `m-${aspect}`, kind: "image" as const, aspect, width: 1080, height: 1350, mime: "image/png", bytes: 1_000_000, ...extra });
const subject = (change: (s: RuleSubject) => void = () => {}): RuleSubject => {
  const s: RuleSubject = {
    platform: "tiktok", goal: "sales", currency: "USD", asOf: "2026-12-12",
    connection: { pixelId: "px1", profileId: "pr1", fundingSourceId: null, status: "connected", scopes: ["ads.read", "ads.write"] },
    campaign: { name: "Winter", specialCategories: [], endsAt: "2026-12-30T00:00:00Z", formats: ["image"] },
    groups: [{
      groupId: "g1", name: "Students", dailyBudget: 12, targeting: { countries: ["US"], ageMin: 18, ageMax: 34, genders: ["all"], interests: ["hiking", "camping"], communities: [] },
      ads: [{ adId: "a1", name: "Ad one", format: "image", copy: { headline: "Warm boots", body: "Boots for 49 dollars 🥾", button: "Shop now", brandName: "Acme" }, link: "https://acme.test", media: [media("9:16"), media("1:1")] }],
    }],
  };
  change(s);
  return s;
};
const ad = (s: RuleSubject) => s.groups[0]!.ads[0]!;
const keys = (s: RuleSubject, rules: EngineRule[], o = {}) => validateAgainstRules(s, rules, o).map((i) => i.ruleKey);

describe("validateAgainstRules", () => {
  it("finds nothing wrong without rules, or when every rule is met", () => {
    expect(validateAgainstRules(subject(), [])).toEqual([]);
    expect(keys(subject(), [rule({ kind: "required", field: "connection.pixelId" }), rule({ kind: "max_length", field: "copy.headline", params: { max: 10 } })])).toEqual([]);
  });
  it("accepts every field in the contract for every kind without throwing", () => {
    const params: Record<string, Record<string, unknown>> = { required: {}, max_length: { max: 1 }, min_length: { min: 500 }, forbid_pattern: { pattern: "o", what: "o" }, one_of: { values: ["zzz"] }, min_value: { min: 1 }, max_value: { max: 1 }, max_count: { max: 0 }, min_count: { min: 9 }, aspect: { allowed: ["4:5"], preferred: "4:5" }, duration: { min: 1, max: 2 }, media_size: { minWidth: 9999, minHeight: 1 }, age_bracket: { brackets: [[13, 17]] }, not_supported: { what: "x" } };
    for (const field of RULE_FIELDS) for (const [kind, p] of Object.entries(params)) if (kind !== "age_bracket" || field === "targeting.age") expect(() => validateAgainstRules(subject(), [rule({ kind, field, params: p })])).not.toThrow();
  });
  it("points each issue at its group and ad", () => {
    const [issue] = validateAgainstRules(subject(), [rule({ kind: "max_length", field: "copy.headline", params: { max: 5 }, fix: "shorten", message: "Headline has {actual} characters, the limit is {limit}" })]);
    expect(issue).toMatchObject({ platform: "tiktok", groupId: "g1", adId: "a1", actual: 10, limit: 5, message: "Headline has 10 characters, the limit is 5" });
  });
  it("counts an emoji as one character", () => {
    const s = subject((x) => { ad(x).copy!.headline = "👨‍👩‍👧‍👦🇹🇷é"; });
    expect(graphemeLength(ad(s).copy!.headline!)).toBe(3);
    expect(keys(s, [rule({ kind: "max_length", field: "copy.headline", params: { max: 3 } })])).toEqual([]);
    expect(keys(s, [rule({ kind: "max_length", field: "copy.headline", params: { max: 2 } })])).toHaveLength(1);
  });
  it("applies a rule only for its goal and from its date", () => {
    const later = rule({ kind: "required", field: "connection.fundingSourceId", effectiveFrom: "2027-01-01" });
    expect(keys(subject(), [later])).toEqual([]);
    expect(keys(subject((s) => { s.asOf = "2027-01-01T08:00:00Z"; }), [later])).toHaveLength(1);
    expect(keys(subject(), [rule({ kind: "required", field: "connection.fundingSourceId", goal: "leads" })])).toEqual([]);
    expect(keys(subject(), [rule({ kind: "required", field: "connection.fundingSourceId", goal: "sales" })])).toHaveLength(1);
  });
  it("converts money limits and says so when it cannot", () => {
    const min = rule({ kind: "min_value", field: "group.dailyBudget", level: "group", params: { min: 20, currency: "USD" }, fix: "raise_budget", message: "At least {limit} a day" });
    const lira = subject((s) => { s.currency = "TRY"; s.groups[0]!.dailyBudget = 700; });
    const [issue] = validateAgainstRules(lira, [min], { rate: (a, b) => (a === "USD" && b === "TRY" ? 40 : null) });
    expect(issue).toMatchObject({ limit: 800, actual: 700, severity: "block" });
    expect(issue!.message).toContain("800");
    const [unknown] = validateAgainstRules(lira, [min]);
    expect(unknown).toMatchObject({ severity: "warn", params: { unconverted: true } });
  });
  it("tells unanswered special categories from none", () => {
    const r = [rule({ kind: "required", field: "campaign.specialCategories" })];
    expect(keys(subject(), r)).toEqual([]);
    expect(keys(subject((s) => { s.campaign.specialCategories = null; }), r)).toHaveLength(1);
  });
  it("needs only one of the listed permissions, whatever else was granted", () => {
    expect(keys(subject(), [rule({ kind: "one_of", field: "connection.scopes", params: { values: ["ads.write"] } })])).toEqual([]);
    expect(keys(subject(), [rule({ kind: "one_of", field: "connection.scopes", params: { values: ["ads.manage"] } })])).toHaveLength(1);
  });
  it("checks media by shape, and only the files that will be sent", () => {
    const aspect = rule({ kind: "aspect", field: "media.aspect", params: { allowed: ["9:16"], preferred: "9:16" }, fix: "crop" });
    const size = rule({ kind: "media_size", field: "media.image", params: { minWidth: 540, minHeight: 960, maxMb: 5, types: ["jpg", "png"] } });
    expect(keys(subject((s) => { ad(s).media[1] = media("1:1", { width: 100, height: 100 }); }), [aspect, size])).toEqual([]);
    expect(validateAgainstRules(subject((s) => { ad(s).media = [media("1:1")]; }), [aspect])[0]).toMatchObject({ actual: "1:1", limit: "9:16", assetIds: ["m-1:1"] });
    expect(validateAgainstRules(subject((s) => { ad(s).media[0] = media("9:16", { bytes: 9_000_000 }); }), [aspect, size])[0]).toMatchObject({ limit: "5 MB" });
    expect(validateAgainstRules(subject((s) => { ad(s).media[0] = media("9:16", { mime: "image/webp" }); }), [aspect, size])[0]).toMatchObject({ actual: "image/webp" });
  });
  it("does not ask a picture ad for a video, or a three-shape picture for carousel cards", () => {
    expect(keys(subject(), [rule({ kind: "required", field: "media.video" }), rule({ kind: "duration", field: "media.duration", params: { min: 5, max: 60 } }), rule({ kind: "min_count", field: "media.count", params: { min: 2 } }), rule({ ruleKey: "one", kind: "max_count", field: "media.count", params: { max: 1 } })])).toEqual([]);
    const carousel = subject((s) => { ad(s).format = "carousel"; ad(s).media = [media("1:1")]; });
    expect(keys(carousel, [rule({ kind: "min_count", field: "media.count", params: { min: 2 } })])).toHaveLength(1);
  });
  it("checks video length, skipping videos whose length is unknown", () => {
    const video = (durationSeconds: number | null) => subject((s) => { ad(s).format = "video"; ad(s).media = [media("9:16", { kind: "video", durationSeconds })]; });
    const r = [rule({ kind: "duration", field: "media.duration", params: { min: 5, max: 60 }, fix: "trim_video" })];
    expect(validateAgainstRules(video(75), r)[0]).toMatchObject({ actual: 75, limit: 60 });
    expect(validateAgainstRules(video(3), r)[0]).toMatchObject({ actual: 3, limit: 5 });
    expect(keys(video(30), r)).toEqual([]);
    expect(keys(video(null), r)).toEqual([]);
  });
  it("only objects to targeting a platform cannot do when the user narrowed it", () => {
    const r = [rule({ kind: "not_supported", field: "targeting.age", params: { what: "age" } }), rule({ kind: "not_supported", field: "targeting.genders", params: { what: "gender" } })];
    expect(keys(subject(), r)).toEqual(["targeting.age.not_supported"]);
    expect(keys(subject((s) => { s.groups[0]!.targeting = {}; }), r)).toEqual([]);
  });
  it("treats an open audience as under age when there is a minimum", () => {
    expect(keys(subject((s) => { s.groups[0]!.targeting = {}; }), [rule({ kind: "min_value", field: "targeting.ageMin", params: { min: 18 } })])).toHaveLength(1);
  });
  it("reads the extra limits rows can carry", () => {
    const min = rule({ kind: "min_value", field: "group.dailyBudget", params: { min: 20, currency: "USD", by_currency: { JPY: 2000 } } });
    expect(validateAgainstRules(subject((s) => { s.currency = "JPY"; s.groups[0]!.dailyBudget = 1500; }), [min])[0]).toMatchObject({ limit: 2000, severity: "block" });
    const body = (text: string) => subject((s) => { ad(s).copy!.body = text; }), length = rule({ kind: "max_length", field: "copy.body", params: { max: 6, cjk_counts_double: true } });
    expect(keys(body("あったか"), [length])).toHaveLength(1);
    expect(keys(body("あった"), [length])).toEqual([]);
    const payer = rule({ kind: "required", field: "campaign.advertiserLegalName", params: { countries: ["DE", "FR"] } });
    expect(keys(subject(), [payer])).toEqual([]);
    expect(keys(subject((s) => { s.groups[0]!.targeting.countries = ["US", "FR"]; }), [payer])).toHaveLength(1);
    const cards = rule({ kind: "max_count", field: "media.count", params: { max: 6, min: 2, formats: ["carousel"] } });
    expect(keys(subject(), [cards])).toEqual([]);
    expect(keys(subject((s) => { ad(s).format = "carousel"; ad(s).media = [media("1:1")]; }), [cards])).toHaveLength(1);
  });
  it("keeps the extra limits when a row is read", () => {
    const kept = (params: object) => expect(RuleParams.parse(params)).toEqual(params);
    kept({ kind: "required", countries: ["DE"], formats: ["video"] });
    kept({ kind: "min_value", min: 20, currency: "USD", by_currency: { EUR: 20 } });
    kept({ kind: "max_length", max: 100, cjk_counts_double: true });
    kept({ kind: "one_of", values: ["A"], default: "A" });
    kept({ kind: "max_count", max: 10, min: 2, formats: ["carousel"] });
    expect(RuleParams.safeParse({ kind: "min_value", min: 20, by_currency: { EUR: "20" } }).success).toBe(false);
    expect(RuleParams.safeParse({ kind: "required", formats: ["hologram"] }).success).toBe(false);
  });
  it("uses the platform's own figure first, then the rate, for a limit in another currency", () => {
    const min = rule({ kind: "min_value", field: "group.dailyBudget", params: { min: 20, currency: "USD", by_currency: { EUR: 20, TRY: 200 } } });
    const least = (currency: string, rate?: number) => validateAgainstRules(subject((s) => { s.currency = currency; s.groups[0]!.dailyBudget = 1; }), [min], rate === undefined ? {} : { rate: () => rate })[0];
    expect(least("EUR", 0.9)).toMatchObject({ limit: 20, severity: "block" });
    expect(least("TRY", 40)).toMatchObject({ limit: 200 });
    expect(least("GBP", 0.8)).toMatchObject({ limit: 16, severity: "block" });
    expect(least("GBP")).toMatchObject({ severity: "warn", params: { unconverted: true } });
  });
  it("counts a three-card carousel in three shapes as three cards", () => {
    const carousel = (cards: number) => subject((s) => { ad(s).format = "carousel"; ad(s).media = Array.from({ length: cards }, (_, i) => ["1:1", "4:5", "9:16"].map((a) => media(a, { assetId: `${i}-${a}` }))).flat(); });
    const cards = rule({ kind: "max_count", field: "media.count", params: { max: 6, min: 2, formats: ["carousel"] } });
    expect(keys(carousel(3), [cards])).toEqual([]);
    expect(validateAgainstRules(carousel(7), [cards])[0]).toMatchObject({ actual: 7, limit: 6 });
    expect(validateAgainstRules(carousel(1), [cards])[0]).toMatchObject({ actual: 1, limit: 2 });
  });
  it("applies a rule that names formats to a whole audience only when one of its ads has one", () => {
    const few = rule({ kind: "max_count", field: "group.adCount", level: "group", params: { max: 0, formats: ["video"] } });
    expect(keys(subject(), [few])).toEqual([]);
    expect(keys(subject((s) => { ad(s).format = "video"; }), [few])).toHaveLength(1);
  });
  it("checks a video against the shapes for video where pictures have their own", () => {
    const shapes = [rule({ ruleKey: "shape", kind: "aspect", field: "media.aspect", params: { allowed: ["1:1", "1.91:1"], preferred: "1:1", formats: ["image", "carousel"] } }), rule({ ruleKey: "video_shape", kind: "aspect", field: "media.aspect", params: { allowed: ["1:1", "16:9"], preferred: "1:1", formats: ["video"] } })];
    const length = rule({ ruleKey: "length", kind: "duration", field: "media.duration", params: { min: 1, max: 60 } });
    const video = subject((s) => { ad(s).format = "video"; ad(s).media = [media("16:9", { kind: "video", durationSeconds: 90 }), media("1:1", { kind: "video", durationSeconds: 30 })]; });
    expect(validateAgainstRules(video, [...shapes, length])).toMatchObject([{ ruleKey: "length", assetIds: ["m-16:9"] }]);
  });
  it("leaves too few to the user instead of taking more away", () => {
    const r = [rule({ kind: "max_count", field: "targeting.interests", level: "group", params: { max: 9, min: 3 }, fix: "drop_field" })];
    expect(preflight(subject(), r)).toMatchObject({ applied: [], needsUser: [{ actual: 2, limit: 3 }], ready: false });
  });
  it("reads the daily minimum for the budget split", () => {
    const min = rule({ kind: "min_value", field: "group.dailyBudget", params: { min: 20, currency: "USD", by_currency: { JPY: 2000 } } }), o = { goal: "sales" as const, asOf: "2026-12-12" };
    expect(dailyMinimum([min], { ...o, currency: "USD" })).toBe(20);
    expect(dailyMinimum([min], { ...o, currency: "JPY" })).toBe(2000);
    expect(dailyMinimum([min], { ...o, currency: "EUR", rate: () => 0.9 })).toBe(18);
    expect(dailyMinimum([min], { ...o, currency: "EUR" })).toBeNull();
    expect(dailyMinimum([{ ...min, severity: "warn" }], { ...o, currency: "USD" })).toBeNull();
    expect(dailyMinimum([], { ...o, currency: "USD" })).toBeNull();
  });
  it("raises the youngest age without turning the range inside out", () => {
    const p = preflight(subject((s) => { s.groups[0]!.targeting = { countries: ["US"], ageMin: 13, ageMax: 17 }; }), [rule({ kind: "min_value", field: "targeting.ageMin", params: { min: 18 }, fix: "use_default", severity: "warn" })]);
    expect(p.subject.groups[0]!.targeting).toMatchObject({ ageMin: 18, ageMax: 65 });
  });
  it("turns unreadable rows into a warning instead of passing or crashing", () => {
    const bad = [rule({ kind: "max_length", field: "copy.headline", params: {} }), rule({ kind: "forbid_pattern", field: "copy.body", params: { pattern: "(", what: "x" } }), rule({ kind: "required", field: "nope.nope" }), rule({ kind: "made_up", field: "copy.body" })];
    const issues = validateAgainstRules(subject(), bad);
    expect(issues).toHaveLength(4);
    expect(issues.every((i) => i.severity === "warn" && i.params.unreadable === true)).toBe(true);
  });
});

describe("applyFixes", () => {
  const emoji = rule({ kind: "forbid_pattern", field: "copy.body", params: { pattern: "\\p{Extended_Pictographic}\\uFE0F?", flags: "u", what: "emoji" }, fix: "strip" });
  it("strips without touching the original", () => {
    const before = subject((s) => { ad(s).copy!.body = "Warm 🥾 boots 🎉, now 49 🥾"; });
    const r = applyFixes(before, validateAgainstRules(before, [emoji]));
    expect(ad(r.subject).copy!.body).toBe("Warm boots, now 49");
    expect(ad(before).copy!.body).toContain("🥾");
    expect(r.applied[0]).toMatchObject({ fix: "strip", note: "Took emoji out of the text." });
  });
  it("asks the user when stripping would leave nothing", () => {
    const s = subject((x) => { ad(x).copy!.body = "🥾🥾"; });
    const r = applyFixes(s, validateAgainstRules(s, [emoji]));
    expect(r.applied).toEqual([]);
    expect(r.needsUser).toHaveLength(1);
    expect(ad(r.subject).copy!.body).toBe("🥾🥾");
  });
  it("picks the age range that keeps most of the audience", () => {
    const brackets: [number, number][] = [[13, 24], [18, 34], [25, 49], [35, 120]];
    expect(nearestBracket([20, 36], brackets)).toEqual([18, 34]);
    expect(nearestBracket([40, 65], brackets)).toEqual([35, 65]);
    expect(nearestBracket([60, 65], [[13, 24], [25, 34]])).toEqual([25, 34]);
    const s = subject((x) => { x.groups[0]!.targeting.ageMax = 36; });
    const p = preflight(s, [rule({ kind: "age_bracket", field: "targeting.age", params: { brackets }, fix: "nearest_bracket" })]);
    expect(p.ready).toBe(true);
    expect(p.subject.groups[0]!.targeting).toMatchObject({ ageMin: 18, ageMax: 34 });
  });
  it("raises a budget to the minimum, to the cent, and reports the extra", () => {
    const p = preflight(subject(), [rule({ kind: "min_value", field: "group.dailyBudget", params: { min: 18.505, currency: "EUR" }, fix: "raise_budget" })], { rate: () => 1.0811 });
    expect(p.ready).toBe(true);
    expect(p.subject.groups[0]!.dailyBudget).toBe(20.01);
    expect(p.applied[0]!.extraPerDay).toBeCloseTo(8.01, 5);
  });
  it("never raises a budget for a mere warning", () => {
    const p = preflight(subject(), [rule({ kind: "min_value", field: "group.dailyBudget", params: { min: 50 }, fix: "raise_budget", severity: "warn" })]);
    expect(p.subject.groups[0]!.dailyBudget).toBe(12);
    expect(p.warnings).toHaveLength(1);
    expect(p.ready).toBe(true);
  });
  it("drops only what the platform does not offer", () => {
    const s = subject();
    const p = preflight(s, [rule({ kind: "one_of", field: "targeting.interests", params: { values: ["hiking"] }, fix: "drop_field" }), rule({ kind: "not_supported", field: "targeting.age", params: { what: "age" }, fix: "drop_field" }), rule({ kind: "not_supported", field: "copy.button", params: { what: "buttons" }, fix: "drop_field" })]);
    expect(p.subject.groups[0]!.targeting).toMatchObject({ interests: ["hiking"], ageMin: 13, ageMax: 65 });
    expect(ad(p.subject).copy!.button).toBe("");
    expect(p.ready).toBe(true);
  });
  it("fills in defaults, and maps a button to the closest one allowed", () => {
    const s = subject((x) => { ad(x).copy!.brandName = null; });
    const p = preflight(s, [rule({ kind: "required", field: "copy.brandName", fix: "use_default" }), rule({ kind: "one_of", field: "copy.button", params: { values: ["LEARN_MORE", "SHOP_NOW"], default: "LEARN_MORE" }, fix: "use_default" })], { defaults: { "copy.brandName": "Acme" } });
    expect(ad(p.subject).copy).toMatchObject({ brandName: "Acme", button: "SHOP_NOW" });
    const odd = preflight(subject((x) => { ad(x).copy!.button = "Yippee"; }), [rule({ kind: "one_of", field: "copy.button", params: { values: ["SHOP_NOW", "LEARN_MORE"], default: "LEARN_MORE" }, fix: "use_default" })]);
    expect(ad(odd.subject).copy!.button).toBe("LEARN_MORE");
    expect(applyFixes(s, validateAgainstRules(s, [rule({ kind: "required", field: "copy.brandName", fix: "use_default" })])).needsUser).toHaveLength(1);
  });
  it("hands writing and cutting to the model and renderer, and everything else to the user", () => {
    const p = preflight(subject(), [rule({ kind: "max_length", field: "copy.headline", params: { max: 4 }, fix: "shorten" }), rule({ kind: "aspect", field: "media.aspect", params: { allowed: ["4:5"], preferred: "4:5" }, fix: "crop" }), rule({ kind: "required", field: "connection.fundingSourceId", fix: "reconnect", question: "Which card?" })]);
    expect(p.needsMaking.map((m) => [m.fix, m.limit, m.adId])).toEqual([["shorten", 4, "a1"], ["crop", "4:5", "a1"]]);
    expect(p.needsUser).toHaveLength(1);
    expect(p.ready).toBe(false);
  });
});
