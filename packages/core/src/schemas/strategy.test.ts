import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkPrompts, loadSchemaNames, parsePrompt, quote, readPrompts, toSql } from "../../../../scripts/build-prompts.ts";
import * as strategy from "./strategy.ts";
import {
  hasPersonalData, isVerbatim, toBrandCard, toBuyerPhrases, toCompetitorCard, toDesignProfile, toFactDrafts, toPages, toPersonaDrafts, toPlanGroups, toPositioning, toTargeting, unknownNumbers,
  type BrandCardDraft, type CampaignPlanDraft, type FactsExtract,
} from "./strategy.ts";

const isSchema = (v: unknown): v is z.ZodType => typeof v === "object" && v !== null && "_zod" in v;
const prompts = readPrompts(fileURLToPath(new URL("../../../../supabase/prompts/strategy", import.meta.url)));
const promptSchemas = [...new Set(prompts.map((p) => p.schema))].filter((s) => s !== "text");

interface Node { [key: string]: unknown }
/** Walks a JSON schema and lists what structured outputs would reject or ignore. */
function inspect(root: Node) {
  const problems: string[] = [];
  let nullable = 0;
  const visit = (node: Node, path: string) => {
    for (const bad of ["oneOf", "$ref", "not", "minimum", "maximum", "minLength", "maxLength", "pattern", "format", "minItems", "maxItems", "default", "propertyNames", "patternProperties"]) if (bad in node) problems.push(`${path}: ${bad}`);
    const types = [node.type].flat();
    if (node.anyOf || types.length > 1) nullable++;
    ((node.anyOf ?? []) as Node[]).forEach((n, i) => visit(n, `${path}|${i}`));
    if (types.includes("object")) {
      const properties = (node.properties ?? {}) as Record<string, Node>;
      const missing = Object.keys(properties).filter((k) => !((node.required ?? []) as string[]).includes(k));
      if (missing.length) problems.push(`${path}: optional ${missing.join(", ")}`);
      if (typeof node.additionalProperties === "object" || !Object.keys(properties).length) problems.push(`${path}: dynamic keys`);
      for (const [k, v] of Object.entries(properties)) visit(v, `${path}.${k}`);
    }
    if (types.includes("array")) visit(node.items as Node, `${path}[]`);
  };
  visit(root, "$");
  return { problems, nullable };
}

describe("schemas sent to the model", () => {
  it("cover every structured prompt", () => {
    expect(promptSchemas.length).toBe(16);
    for (const name of promptSchemas) expect(isSchema((strategy as Record<string, unknown>)[name]), name).toBe(true);
  });
  it.each(promptSchemas)("%s is accepted by structured outputs", (name) => {
    const json = z.toJSONSchema((strategy as unknown as Record<string, z.ZodType>)[name]!, { target: "draft-7", io: "input" }) as Node;
    const { problems, nullable } = inspect(json);
    expect(json.type).toBe("object");
    expect(problems).toEqual([]);
    expect(nullable, "fields that can be null").toBeLessThanOrEqual(16);
  });
});

const file = (over: { front?: string; system?: string; template?: string } = {}) =>
  `---\n${over.front ?? "key: sample\ntask: personas\nversion: 1\nschema: PersonaSet\nvars: brandContext, answers\nnotes: A note: with a colon."}\n---\n# System\n${over.system ?? "Do the job."}\n# Template\n${over.template ?? "{{brandContext}}\n\n{{answers}}"}\n`;
const names = new Set(["PersonaSet"]);

describe("build-prompts", () => {
  it("reads a prompt file", () => {
    expect(parsePrompt(file(), "a.md")).toEqual({ file: "a.md", key: "sample", task: "personas", version: 1, schema: "PersonaSet", vars: ["brandContext", "answers"], notes: "A note: with a colon.", system: "Do the job.", template: "{{brandContext}}\n\n{{answers}}" });
    expect(checkPrompts([parsePrompt(file(), "a.md")], names)).toEqual([]);
  });
  it("refuses files it cannot read", () => {
    expect(() => parsePrompt("# System\nx\n# Template\ny", "a.md")).toThrow(/front matter/);
    expect(() => parsePrompt(file({ front: "key: a\ntask: personas\nversion: 1" }), "a.md")).toThrow(/needs "schema"/);
    expect(() => parsePrompt(file({ front: "key: a\ntask: personas\nversion: x\nschema: text" }), "a.md")).toThrow(/whole number/);
    expect(() => parsePrompt(file().replace("# Template\n", ""), "a.md")).toThrow(/# Template/);
  });
  it("finds placeholders that do not match vars, unknown schemas and tasks, and duplicates", () => {
    const check = (source: string) => checkPrompts([parsePrompt(source, "a.md")], names).join("\n");
    expect(check(file({ template: "{{brandContext}} {{answers}} {{extra}}" }))).toContain("{{extra}} is not listed in vars");
    expect(check(file({ template: "{{brandContext}}" }))).toContain('"answers" is listed in vars but never used');
    expect(check(file({ template: "{{brandContext}} {{answers}} {{ spaced }}" }))).toContain("malformed");
    expect(check(file().replace("schema: PersonaSet", "schema: Missing"))).toContain('schema "Missing" is not exported');
    expect(check(file().replace("task: personas", "task: nothing"))).toContain("not in ModelTask");
    expect(checkPrompts([parsePrompt(file(), "a.md"), parsePrompt(file(), "b.md")], names)).toEqual(["b.md: sample version 1 is also in a.md"]);
  });
  it("writes SQL that is safe to quote and activates only the latest version", () => {
    expect(quote("it's $md$ tricky")).toBe("$mdx$it's $md$ tricky$mdx$");
    const sql = toSql([parsePrompt(file().replace("version: 1", "version: 2"), "b.md"), parsePrompt(file(), "a.md")]);
    expect(sql.indexOf("-- a.md")).toBeLessThan(sql.indexOf("-- b.md"));
    expect(sql).toContain("on conflict (key, version) do update");
    expect(sql).toContain("array[$md$sample$md$]");
    expect(sql).toContain("select max(v.version)");
  });
  it("passes every strategy prompt", async () => {
    expect(checkPrompts(prompts, await loadSchemaNames())).toEqual([]);
    for (const p of prompts) expect(/[–—]/.test(p.system + p.template), `${p.file} has a long dash`).toBe(false);
    for (const p of prompts.filter((x) => x.vars.includes("brandContext"))) expect(p.template.startsWith("{{brandContext}}"), p.file).toBe(true);
  });
});

const page = { url: "https://example.com/shop/", text: "Our **oak** stool costs £1,200.50 and ships in 3 days.\n> “It’s the only chair my back\nforgives” - Maya, rated 4.5" };

describe("checks after the model has answered", () => {
  it("compares numbers whatever their separators", () => {
    expect(unknownNumbers("1,200.50 and 6.10", "1.200,50 then 6.1")).toEqual([]);
    expect(unknownNumbers("42 sign-ups at $6.10", "43 sign-ups at $6.10")).toEqual(["43"]);
    expect(unknownNumbers("1200", "1,200 or 1\u202f200")).toEqual([]);
  });
  it("accepts a quote only when it is word for word", () => {
    expect(isVerbatim("It's the only chair my back forgives", page.text)).toBe(true);
    expect(isVerbatim("It's the only chair ... forgives", page.text)).toBe(true);
    expect(isVerbatim("It is the only chair my back forgives", page.text)).toBe(false);
    expect(isVerbatim("...", page.text)).toBe(false);
    expect(isVerbatim("fits under my desk", "It [fits under](https://a.com/x) my ![desk](https://a.com/d.png) desk")).toBe(true);
  });
  it("spots personal details", () => {
    for (const s of ["write to jo@shop.com", "thanks @joan88", "as u/stoolfan said", "call +44 7700 900123"]) expect(hasPersonalData(s), s).toBe(true);
    expect(hasPersonalData("I paid 120 for 2 in 2024")).toBe(false);
  });
  it("drops facts the page does not support", () => {
    const fact = (over: Partial<FactsExtract["facts"][number]>): FactsExtract["facts"][number] => ({ sourceUrl: "https://example.com/shop", quote: null, kind: "price", text: "The oak stool costs £1,200.50", value: "£1,200.50", rating: null, attribution: null, productName: "Oak stool", ...over });
    const kept = toFactDrafts({ facts: [
      fact({}), fact({ kind: "rating", text: "Rated 4.5 out of 5" }), fact({ text: "The oak stool costs £1,250" }), fact({ sourceUrl: "https://example.com/other" }),
      fact({ kind: "review", text: "A buyer says it suits a bad back", quote: "It's the only chair my back forgives", rating: 4.5, attribution: "Maya" }),
      fact({ kind: "review", text: "A buyer loved it", quote: "Best stool ever" }),
    ] }, [page]);
    expect(kept.map((f) => f.text)).toEqual(["The oak stool costs £1,200.50", "Rated 4.5 out of 5", "A buyer says it suits a bad back"]);
    expect(kept[0]!.sourceUrl).toBe(page.url);
  });
  it("keeps only exact buyer phrases without personal details", () => {
    const p = { sourceUrl: page.url, kind: "phrase" as const, sourceType: "review_site" as const, aboutCategory: true };
    expect(toBuyerPhrases({ phrases: [{ ...p, text: "the only chair my back forgives" }, { ...p, text: "The only chair my back forgives" }, { ...p, text: "my back loves it" }] }, [page])).toHaveLength(1);
  });
  it("keeps real pages once", () => {
    expect(toPages({ pages: [{ url: "https://a.com/x/", kind: "about" }, { url: "https://a.com/x", kind: "about" }, { url: "https://a.com/made-up", kind: "pricing" }] }, ["https://a.com/x"])).toEqual([{ url: "https://a.com/x", kind: "about" }]);
  });
  it("turns drafts into the app's own types", () => {
    const draft: BrandCardDraft = {
      name: "Sample", whatTheySell: "Stools", whoItsFor: ["People with bad backs"], oneLiner: "Oak stools for people with bad backs",
      voice: { examples: [], adjectives: ["dry", "exact", "short", "warm", "odd", "extra"], summary: "Dry", do: [], dont: [] },
      colors: [{ hex: "#FFAA00", role: "primary", name: null }, { hex: "orange", role: "accent", name: null }], fonts: [{ family: "Inter", role: "body", source: "google", fallback: null }],
      languages: ["en"], countries: ["gb", "United States"], industry: "home", people: [], toCheck: [{ line: "countries", reason: "Not shown" }],
    };
    const card = toBrandCard(draft, { sector: "retail", keyPages: [] });
    expect(card).toMatchObject({ countries: ["GB"], sector: "retail", colors: [{ hex: "#ffaa00" }] });
    expect(card.voice.adjectives).toHaveLength(5);
    expect(card).not.toHaveProperty("toCheck");
    expect(toPositioning({ promise: "p", differentiators: [], priceTier: "mid", businessModel: "online_shop", likelyGoals: ["sales"], seasonality: [], searchCategory: "oak stools", problemSearches: [] })).not.toHaveProperty("searchCategory");
    expect(toDesignProfile({ styles: ["minimal", "Nope"], colors: [], typography: [], moods: [], industries: [], summary: "s", photography: "p" }, { styles: ["Minimal"], colors: [], typography: [], moods: [], industries: [] }).styles).toEqual(["Minimal"]);
    expect(toCompetitorCard({ name: "Rival", offer: "o", pricePoints: [], promise: null, differentiators: [], proof: [], visualStyle: null, tone: null }, { url: "https://rival.example" }).promise).toBe("Not stated on their site");
  });

  const targeting = { countries: ["GB"], cities: ["London"], ageMin: 70, ageMax: 9, genders: ["female" as const, "male" as const], languages: ["en"], interests: ["cooking"], keywords: [], communities: ["r/AskCulinary", "not a sub"], broad: true };
  const brief = { situation: "s", jobToBeDone: "j", pains: [], desiredResult: "d", objections: [], phrases: [] };
  it("tidies targeting", () => {
    expect(toTargeting(targeting)).toMatchObject({ ageMin: 13, ageMax: 65, genders: ["all"], communities: ["AskCulinary"] });
    expect(toPersonaDrafts({ personas: [{ name: "n", description: "d", why: "w", brief, targeting }] })).toHaveLength(1);
  });
  it("joins plan groups to saved personas and the places the user named", () => {
    const group = { personaId: "p1", name: "Cooks", description: "d", reason: "r", isTest: true, newAudience: null };
    const plan = { fromTheSentence: { startsOn: null, endsOn: null, budgetAmount: null, budgetPeriod: null, targetCost: null, countries: [], cities: ["Brighton"] }, groups: [group, group, { ...group, personaId: "made-up" }, { ...group, personaId: null, name: "New", newAudience: { brief, targeting } }] } as unknown as CampaignPlanDraft;
    const groups = toPlanGroups(plan, [{ id: "p1", name: "Cooks", description: "d", brief, targeting: toTargeting(targeting) }]);
    expect(groups.map((g) => [g.personaId, g.targeting.cities, g.isTest])).toEqual([["p1", ["Brighton"], false], [null, ["Brighton"], true]]);
    expect(toPlanGroups(plan, [], 0)).toHaveLength(1);
  });
});
