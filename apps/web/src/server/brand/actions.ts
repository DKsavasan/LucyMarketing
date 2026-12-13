"use server";
import { after } from "next/server";
import { z } from "zod";
import { AudienceTargeting, BrandColor, BuyerBrief, CreativeSettings, FactKind, hasPersonalData, OnboardingAnswers } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { serverEnv } from "@/env.ts";
import { send } from "@/inngest/client.ts";
import { action, UserError } from "@/server/action.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { notTwice } from "@/server/limits.ts";
import { getMedia } from "@/server/media.ts";
import { fillPlans } from "@/server/plan/places.ts";
import { reportError } from "@/server/report.ts";
import { mustBeOpenToday } from "@/server/spending.ts";
import { saveLogo, type BrandRef } from "./assets.ts";
import { categoryRows } from "./budgets.ts";
import { answersOf, settingsOf } from "./context.ts";
import { EditableField, withCorrection, withoutCorrection, wholeCard } from "./corrections.ts";
import { describedOf, isOwnPage } from "./described.ts";
import { embedMissing } from "./embeddings.ts";
import { nameFromHost } from "./first-look.ts";
import { cleanLogo } from "./images.ts";
import { marketOf } from "./market.ts";
import { productMeta, type ProductMeta } from "./offers.ts";
import { onboardingOf, saveOnboarding } from "./onboarding.ts";
import { countriesOf, moveBuyers, withCountries } from "./places.ts";
import { forgetTold } from "./read-described.ts";
import { asJson, patchBrand } from "./store.ts";
import { hostOf, publicSiteUrl } from "./urls.ts";
import { isWorking, MOST_COMPETITORS, progressOf } from "./view.ts";

const MOST_PHOTOS = 5;
const id = z.uuid("That item is no longer there. Refresh the page.");
const words = (max: number, empty = "This cannot be empty.") => z.string().trim().min(1, empty).max(max, `Keep this under ${max} characters.`);
const maybe = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).nullish().transform((v) => v || null);
const list = (max: number, each = 200) => z.array(words(each)).max(max, `Keep this to ${max} at most.`);
const link = z.url({ protocol: /^https?$/, error: "Use a full web address that starts with https." }).max(2000).nullish();

const needBrand = (brand: Row<"brands"> | null): Row<"brands"> => { if (!brand) throw new UserError("Set up your brand first."); return brand; };
const ref = (brand: Row<"brands">): BrandRef => ({ workspaceId: brand.workspace_id, brandId: brand.id });
const gone = (what: string) => new UserError(`That ${what} is no longer there. Refresh the page.`);
const withoutUndefined = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
/** Finishes after the answer has been sent, so nobody waits for it. */
const later = (what: string, run: () => Promise<unknown>) => after(() => run().catch((e) => reportError(e, what)));
const doubled = (vendor: "firecrawl") => { const { INTEGRATION_DOUBLES: d } = serverEnv(); return d === true || (Array.isArray(d) && d.includes(vendor)); };

/* ---------- Reading the website ---------- */

/** Starts reading a website. The same address again refreshes the brand there is; another one starts a new brand. */
export const startScan = action({ name: "brand.scan", input: z.object({ url: words(500, "Paste your website address.") }), limit: { max: 10, seconds: 3600 } }, async ({ url: typed }, { db, workspace, brand }) => {
  const url = await publicSiteUrl(typed, { lookUp: !doubled("firecrawl") });
  const same = brand?.url && hostOf(brand.url) === hostOf(url) ? brand : null;
  if (same?.status === "scanning" && isWorking(await progressOf(same.id, "scan"), "scan")) return { brandId: same.id };
  await mustBeOpenToday();
  await notTwice(`scan:${workspace.id}`, [url]);
  const row = same
    ? await patchBrand(workspace.id, same.id, (now) => ({ url, status: "scanning", scan_error: null, ...(now.described !== null && { described: null }) }))
    : must(await db.from("brands").insert({ workspace_id: workspace.id, url, name: nameFromHost(url), status: "scanning" }).select("*").single());
  await begin(ref(row), url, false);
  return { brandId: row.id };
});

/**
 * For someone without a website: their name, what they offer in their own words, and the link people should go to. With photos on
 * the way the brand is only made here, so there is something to add them to, and `readDescription` starts the reading after that.
 */
export const describeBrand = action({
  name: "brand.describe", limit: { max: 10, seconds: 3600 },
  input: z.object({ name: words(80, "What should we call you or your business?"), offer: words(600, "Say what you offer in a sentence or two.").refine((v) => v.split(/\s+/).length >= 4, "Say a little more, such as what it is and who it is for."), link: words(500, "Add the link people should go to."), photos: z.number().int().min(0).max(MOST_PHOTOS).default(0) }),
}, async (i, { db, workspace, brand }) => {
  const url = await publicSiteUrl(i.link, { lookUp: !doubled("firecrawl"), as: "link" });
  const before = brand && describedOf(brand);
  const same = before && before.name === i.name && before.offer === i.offer && brand.url === url;
  if (before && brand.status === "scanning" && isWorking(await progressOf(brand.id, "scan"), "scan")) {
    if (same && !i.photos) return { brandId: brand.id, started: true };
    throw new UserError("We are still writing your brand card. Give it a minute, then change this.");
  }
  await mustBeOpenToday();
  // Until the photos are in, nothing is being read yet. Someone who leaves halfway then finds a card they can finish
  const state = i.photos ? { status: "failed", scan_error: "Your photos were still on their way when this stopped. Try again to write your brand card." } : { status: "scanning", scan_error: null };
  const away = before ? [...new Set([...before.away, ...(same ? [] : await forgetTold(ref(brand), i))])] : [];
  const described = asJson({ name: i.name, offer: i.offer, at: new Date().toISOString(), away });
  const row = before
    ? await patchBrand(workspace.id, brand.id, () => ({ url, described, name: i.name, ...state }))
    : must(await db.from("brands").insert({ workspace_id: workspace.id, url, described, name: i.name, ...state }).select("*").single());
  if (!i.photos) await begin(ref(row), url, false);
  return { brandId: row.id, started: !i.photos };
});

/** Starts writing the brand card once the photos have been added. Photos that did not arrive never hold it up. */
export const readDescription = action({ name: "brand.read_description", input: z.object({}), limit: { max: 20, seconds: 3600 } }, async (_i, { brand: current }) => {
  const brand = needBrand(current);
  if (!brand.url || !describedOf(brand)) throw new UserError("Tell us what you offer first.");
  if (isWorking(await progressOf(brand.id, "scan"), "scan")) return { brandId: brand.id };
  await patchBrand(brand.workspace_id, brand.id, () => ({ status: "scanning", scan_error: null }));
  await begin(ref(brand), brand.url, false);
  return { brandId: brand.id };
});

/** Reads the website again now, instead of waiting for the weekly refresh. Edits stay. */
export const rescanBrand = action({ name: "brand.rescan", input: z.object({}), limit: { max: 6, seconds: 3600 } }, async (_i, { workspace, brand: current }) => {
  const brand = needBrand(current);
  if (!brand.url) throw new UserError("Add your website or your link first.", "url");
  if (brand.status === "scanning" && isWorking(await progressOf(brand.id, "scan"), "scan")) return { brandId: brand.id };
  await mustBeOpenToday();
  await patchBrand(workspace.id, brand.id, () => ({ status: "scanning", scan_error: null }));
  // What someone told us has not changed by itself, so asking again means writing the card again
  await begin(ref(brand), brand.url, !describedOf(brand));
  return { brandId: brand.id };
});

async function begin(b: BrandRef, url: string, refresh: boolean): Promise<void> {
  try { await send("brand/scan.requested", { ...b, url, refresh }); } catch (e) {
    reportError(e, "start scan");
    await patchBrand(b.workspaceId, b.brandId, (now) => ({ status: now.card ? "partial" : "failed", scan_error: "We could not start writing your brand card. Try again in a moment." }));
    throw new UserError("We could not start writing your brand card. Try again in a moment.");
  }
}

/** Looks for competitors, buyers' words and buyer groups again. */
export const refreshMarket = action({ name: "brand.market", input: z.object({}), limit: { max: 6, seconds: 3600 } }, async (_i, { brand: current }) => {
  const brand = needBrand(current);
  await mustBeOpenToday();
  if (!isWorking(await progressOf(brand.id, "market"), "market")) await send("brand/market.requested", ref(brand));
  return {};
});

/* ---------- The brand card ---------- */

/** One line of the card. It shows straight away and stays through every later reading of the website. */
export const editBrandField = action({ name: "brand.edit", input: z.object({ field: EditableField, value: z.unknown() }) }, async ({ field, value }, { workspace, brand, user }) => {
  if (field === "card.logoAssetId") throw new UserError("Choose a logo from your pictures.");
  const saved = await patchBrand(workspace.id, needBrand(brand).id, (now) => { const patch = withCorrection(now, field, value, user.id); return field === "card.countries" ? { ...patch, ...withCountries(now, value as string[]) } : patch; });
  if (field === "card.countries") await sellingIn(saved);
  return { field };
});

/** Goes back to what the website says. */
export const resetBrandField = action({ name: "brand.reset_field", input: z.object({ field: EditableField }) }, async ({ field }, { workspace, brand }) => {
  const saved = await patchBrand(workspace.id, needBrand(brand).id, (now) => { const patch = withoutCorrection(now, field); return patch && field === "card.countries" ? { ...patch, ...withCountries(now, countriesOf({ answers: {}, card: patch.card })) } : patch; });
  if (field === "card.countries") await sellingIn(saved);
  return { field };
});
/** The groups of buyers follow where the brand sells, and plans that had no country yet get one. */
async function sellingIn(brand: Row<"brands">) {
  const job = { workspaceId: brand.workspace_id, brandId: brand.id, countries: countriesOf(brand) };
  await moveBuyers({ ...job, cities: answersOf(brand).locations?.cities, all: true });
  await fillPlans(job);
}

export const pickColors = action({ name: "brand.colors", input: z.object({ colors: z.array(BrandColor).min(1, "Pick at least one colour.").max(12, "Keep this to 12 at most.") }) }, async ({ colors }, { workspace, brand, user }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => withCorrection(now, "card.colors", colors, user.id));
  return {};
});

/** Uses one of the brand's pictures as its logo. Upload a new one through /api/media with kind "logo", then pass its id here. */
export const chooseLogo = action({ name: "brand.logo", input: z.object({ assetId: id }) }, async ({ assetId }, { db, workspace, brand: current, user }) => {
  const brand = needBrand(current);
  const asset = ok(await db.from("brand_assets").select("*").eq("id", assetId).eq("brand_id", brand.id).eq("workspace_id", workspace.id).maybeSingle());
  if (!asset?.storage_path) throw gone("picture");
  let chosen = asset;
  // An uploaded file gets the same care as one found on the website: cut out, checked for size, with a white version
  if (asset.kind !== "logo_light" && !(asset.meta as { look?: string } | null)?.look) {
    const logo = await cleanLogo((await getMedia(asset.storage_path)).bytes);
    if (!logo) throw new UserError("That picture could not be used as a logo. Try a PNG or SVG file.");
    chosen = await saveLogo(ref(brand), logo, { sourceUrl: null, chosen: true });
    if (chosen.id !== asset.id) ok(await db.from("brand_assets").update({ usable: false }).eq("id", asset.id));
  }
  await patchBrand(workspace.id, brand.id, (now) => withCorrection(now, "card.logoAssetId", chosen.id, user.id));
  return { assetId: chosen.id };
});

export const updatePicture = action({ name: "brand.picture", input: z.object({ assetId: id, description: maybe(300).optional(), productId: id.nullish(), consent: z.boolean().optional(), usable: z.boolean().optional() }) }, async (i, { db, workspace, brand }) => {
  const mine = needBrand(brand);
  if (i.productId && !ok(await db.from("products").select("id").eq("id", i.productId).eq("brand_id", mine.id).maybeSingle())) throw gone("product");
  const change = { ...(i.description === undefined ? {} : { description: i.description }), ...(i.productId === undefined ? {} : { product_id: i.productId }), ...(i.consent === undefined ? {} : { consent: i.consent }), ...(i.usable === undefined ? {} : { usable: i.usable }) };
  if (Object.keys(change).length === 0) return {};
  if (!ok(await db.from("brand_assets").update(change).eq("id", i.assetId).eq("brand_id", mine.id).eq("workspace_id", workspace.id).select("id").maybeSingle())) throw gone("picture");
  return {};
});

/** Someone on the team agreed, or no longer agrees, to appear in ads. */
export const setPersonConsent = action({ name: "brand.person_consent", input: z.object({ name: words(120), consent: z.boolean() }) }, async ({ name, consent }, { workspace, brand, user }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => {
    const { people } = wholeCard(now);
    if (!people.some((p) => p.name === name)) throw gone("person");
    return withCorrection(now, "card.people", people.map((p) => (p.name === name ? { ...p, consent } : p)), user.id);
  });
  return {};
});

/** "Looks right": the card is the one ads are made from. Starts the market search if it has not run yet. */
export const confirmCard = action({ name: "brand.confirm", input: z.object({}) }, async (_i, { db, workspace, brand: current }) => {
  const brand = needBrand(current);
  const card = wholeCard(brand);
  if (!card.name) throw new UserError("Give your business a name first.", "card.name");
  if (!card.oneLiner && !card.whatTheySell) throw new UserError("Say in one sentence what you sell first.", "card.oneLiner");
  await saveOnboarding(workspace.id, { brandId: brand.id, cardConfirmedAt: new Date().toISOString() });
  const known = ok(await db.from("competitors").select("id").eq("brand_id", brand.id).limit(1)) ?? [];
  if (!brand.market_map && known.length === 0 && brand.status !== "scanning" && !isWorking(await progressOf(brand.id, "market"), "market")) await send("brand/market.requested", ref(brand));
  return {};
});

/* ---------- Products, facts, phrases ---------- */

const ProductInput = z.object({
  id: id.optional(), name: words(200, "Give it a name."), kind: z.enum(["product", "service", "plan", "offer", "event", "app"]).default("product"), description: maybe(1200), price: z.number("Use a number for the price.").min(0, "The price cannot be below zero.").max(1e9).nullish().transform((v) => v ?? null),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as USD.").nullish().transform((v) => v ?? null), priceText: maybe(80), url: link, bestSeller: z.boolean().default(false), features: list(12).default([]),
  code: maybe(60), endsOn: z.iso.date("Use a date such as 2027-03-31.").nullish().transform((v) => v ?? null),
});
export const saveProduct = action({ name: "brand.product", input: ProductInput }, async (i, { db, workspace, brand }) => {
  const mine = needBrand(brand);
  const had = i.id ? ok(await db.from("products").select("*").eq("id", i.id).eq("brand_id", mine.id).eq("workspace_id", workspace.id).maybeSingle()) : null;
  if (i.id && !had) throw gone("product");
  const values = { name: i.name, kind: i.kind, description: i.description, price: i.price, currency: i.currency, price_text: i.priceText, url: i.url ?? null, best_seller: i.bestSeller };
  // The price as the website wrote it no longer fits a price the person changed
  if (had && Number(had.price ?? -1) !== (i.price ?? -1) && had.price_text === i.priceText) values.price_text = null;
  const meta = had ? productMeta(had) : {};
  const edited = new Set([...(meta.edited ?? []), ...(had ? (Object.keys(values) as (keyof typeof values)[]).filter((k) => String(had[k] ?? "") !== String(values[k] ?? "")) : Object.keys(values)), ...(JSON.stringify(meta.features ?? []) === JSON.stringify(i.features) ? [] : ["features"])]);
  const next: ProductMeta = { ...meta, edited: [...edited], features: i.features, code: i.code, endsOn: i.endsOn, removed: false };
  const row = { ...values, active: true, meta: asJson(next) };
  const saved = had ? await db.from("products").update(row).eq("id", had.id).select("id").single() : await db.from("products").insert({ ...row, workspace_id: workspace.id, brand_id: mine.id }).select("id").single();
  if (saved.error?.code === "23505") throw new UserError("There is already an item with that name.", "name");
  return { id: must(saved).id };
});
export const removeProduct = action({ name: "brand.product_removed", input: z.object({ id }) }, async (i, { db, workspace, brand }) => {
  const had = ok(await db.from("products").select("*").eq("id", i.id).eq("brand_id", needBrand(brand).id).eq("workspace_id", workspace.id).maybeSingle());
  if (!had) throw gone("product");
  ok(await db.from("products").update({ active: false, meta: asJson({ ...productMeta(had), removed: true }) }).eq("id", had.id));
  return {};
});

/** A fact the owner adds or rewrites counts as their own word. The website's wording is kept on file so it is not added again. */
export const saveFact = action({ name: "brand.fact", input: z.object({ id: id.optional(), kind: FactKind.default("other"), text: words(600, "Write the fact first."), quote: maybe(1200), attribution: maybe(80), sourceUrl: link }) }, async (i, { db, workspace, brand }) => {
  const mine = ref(needBrand(brand));
  if (i.attribution && hasPersonalData(i.attribution)) throw new UserError("Leave out contact details. A first name or a role is enough.", "attribution");
  const had = i.id ? ok(await db.from("facts").select("*").eq("id", i.id).eq("brand_id", mine.brandId).eq("workspace_id", workspace.id).maybeSingle()) : null;
  if (i.id && !had) throw gone("fact");
  const reworded = !had || had.text !== i.text;
  const row = { kind: i.kind, text: i.text, quote: i.quote, attribution: i.attribution, source_url: i.sourceUrl ?? had?.source_url ?? null, source: reworded || had.quote !== i.quote ? "user" : had.source, active: true, ...(reworded ? { embedding: null } : {}) };
  const saved = had ? await db.from("facts").update(row).eq("id", had.id).select("id").single() : await db.from("facts").insert({ ...row, workspace_id: workspace.id, brand_id: mine.brandId }).select("id").single();
  if (saved.error?.code === "23505") throw new UserError("That fact is already in your list.", "text");
  const { id: factId } = must(saved);
  if (had && reworded && had.source === "website") ok(await db.from("facts").upsert({ workspace_id: workspace.id, brand_id: mine.brandId, kind: had.kind, text: had.text, source_url: had.source_url, source: "website", active: false }, { onConflict: "brand_id,text", ignoreDuplicates: true }));
  if (reworded) later("embed fact", () => embedMissing(mine, "facts"));
  return { id: factId };
});
export const removeFact = action({ name: "brand.fact_removed", input: z.object({ id }) }, (i, { workspace, brand }) => putAway("facts", "fact", i.id, workspace.id, needBrand(brand).id));

export const savePhrase = action({ name: "brand.phrase", input: z.object({ id: id.optional(), text: words(300, "Write what they said first."), kind: z.enum(["phrase", "pain", "objection", "desire", "situation"]).default("phrase"), personaId: id.nullish() }) }, async (i, { db, workspace, brand }) => {
  const mine = ref(needBrand(brand));
  if (hasPersonalData(i.text)) throw new UserError("Leave out names, emails and phone numbers.", "text");
  if (i.personaId && !ok(await db.from("personas").select("id").eq("id", i.personaId).eq("brand_id", mine.brandId).maybeSingle())) throw gone("buyer group");
  const had = i.id ? ok(await db.from("phrases").select("id, text").eq("id", i.id).eq("brand_id", mine.brandId).eq("workspace_id", workspace.id).maybeSingle()) : null;
  if (i.id && !had) throw gone("phrase");
  const reworded = had?.text !== i.text;
  const row = { text: i.text, kind: i.kind, active: true, ...(i.personaId === undefined ? {} : { persona_id: i.personaId }), ...(reworded ? { embedding: null, source_type: "user", source_url: null } : {}) };
  const saved = had ? await db.from("phrases").update(row).eq("id", had.id).select("id").single() : await db.from("phrases").insert({ ...row, source_type: "user", workspace_id: workspace.id, brand_id: mine.brandId }).select("id").single();
  if (saved.error?.code === "23505") throw new UserError("That phrase is already in your list.", "text");
  if (reworded) later("embed phrase", () => embedMissing(mine, "phrases"));
  return { id: must(saved).id };
});
export const removePhrase = action({ name: "brand.phrase_removed", input: z.object({ id }) }, (i, { workspace, brand }) => putAway("phrases", "phrase", i.id, workspace.id, needBrand(brand).id));

/** Put away rather than deleted, so a later reading of the website does not bring it back. */
async function putAway(table: "facts" | "phrases" | "personas", what: string, rowId: string, workspaceId: string, brandId: string): Promise<Record<string, never>> {
  if (!ok(await serviceDb().from(table).update({ active: false }).match({ id: rowId, brand_id: brandId, workspace_id: workspaceId }).select("id").maybeSingle())) throw gone(what);
  return {};
}

/* ---------- The market and the buyers ---------- */

export const addCompetitor = action({ name: "brand.competitor", input: z.object({ url: words(500, "Paste their website address."), name: maybe(120) }), limit: { max: 20, seconds: 3600 } }, async (i, { db, workspace, brand: current }) => {
  const brand = needBrand(current);
  const url = new URL(await publicSiteUrl(i.url, { lookUp: !doubled("firecrawl") })).origin;
  if (isOwnPage(url, brand)) throw new UserError("That is your own page. Add someone buyers compare you with.", "url");
  const rows = must(await db.from("competitors").select("id, url, status").eq("brand_id", brand.id));
  const had = rows.find((r) => hostOf(r.url) === hostOf(url));
  if (had && had.status !== "removed") throw new UserError("That competitor is already in your list.", "url");
  if (rows.filter((r) => r.status !== "removed").length >= MOST_COMPETITORS) throw new UserError(`You can follow up to ${MOST_COMPETITORS} competitors. Remove one first.`);
  const values = { name: i.name ?? nameFromHost(url), source: "user", status: "queued" };
  const row = had
    ? must(await db.from("competitors").update(values).eq("id", had.id).select("id").single())
    : must(await db.from("competitors").insert({ ...values, url, workspace_id: workspace.id, brand_id: brand.id }).select("id").single());
  await send("competitor/added", { ...ref(brand), competitorId: row.id });
  return { competitorId: row.id };
});
export const removeCompetitor = action({ name: "brand.competitor_removed", input: z.object({ competitorId: id }) }, async ({ competitorId }, { db, workspace, brand }) => {
  const row = ok(await db.from("competitors").update({ status: "removed" }).eq("id", competitorId).eq("brand_id", needBrand(brand).id).eq("workspace_id", workspace.id).select("name").maybeSingle());
  if (!row) throw gone("competitor");
  // The comparison should not keep talking about a company that is no longer in it
  await patchBrand(workspace.id, brand!.id, (now) => { const m = marketOf(now); return m ? { market_map: asJson({ ...m, grid: m.grid.filter((g) => g.isBrand || g.company.toLowerCase() !== row.name.toLowerCase()) }) } : null; });
  return {};
});

const Gap = z.object({ title: words(120, "Name the opening first."), evidence: words(600), angle: words(600) });
/** `was` is the title of the opening being changed. Without it, a new one is added at the top. */
export const saveGap = action({ name: "brand.gap", input: Gap.extend({ was: z.string().max(200).nullish() }) }, async ({ was, ...gap }, { workspace, brand }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => {
    const m = marketOf(now) ?? { grid: [], sameness: [], gaps: [], summary: "", removedGaps: [], madeAt: new Date().toISOString() };
    const mine = { ...gap, edited: true };
    const at = was ? m.gaps.findIndex((g) => g.title === was) : -1;
    if (was && at < 0) throw gone("opening");
    if (m.gaps.some((g, n) => n !== at && g.title.trim().toLowerCase() === gap.title.trim().toLowerCase())) throw new UserError("You already have an opening with that name.", "title");
    const gaps = at < 0 ? [mine, ...m.gaps] : m.gaps.map((g, n) => (n === at ? mine : g));
    return { market_map: asJson({ ...m, gaps: gaps.slice(0, 10), removedGaps: was && was !== gap.title ? [...m.removedGaps, was].slice(-50) : m.removedGaps }) };
  });
  return {};
});
export const removeGap = action({ name: "brand.gap_removed", input: z.object({ title: words(200) }) }, async ({ title }, { workspace, brand }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => { const m = marketOf(now); return m ? { market_map: asJson({ ...m, gaps: m.gaps.filter((g) => g.title !== title), removedGaps: [...m.removedGaps, title].slice(-50) }) } : null; });
  return {};
});

const PersonaInput = z.object({
  id: id.optional(), name: words(160, "Give this group a name."), description: words(400, "Say in one line who they are."), why: maybe(600),
  brief: BuyerBrief.extend({ situation: words(600), jobToBeDone: words(400), desiredResult: words(400), pains: list(8, 300), objections: list(8, 300), phrases: list(12, 300) }),
  targeting: AudienceTargeting.extend({ countries: z.array(z.string().regex(/^[A-Z]{2}$/, "Use two-letter country codes.")).max(60), cities: list(40, 80), interests: list(30, 80), keywords: list(40, 80), communities: z.array(z.string().regex(/^\w{2,21}$/, "Write the community name without r/.")).max(30) }),
}).refine((p) => p.targeting.ageMin <= p.targeting.ageMax, { error: "The youngest age has to be below the oldest.", path: ["targeting", "ageMin"] });
export const savePersona = action({ name: "brand.persona", input: PersonaInput }, async (i, { db, workspace, brand }) => {
  const mine = needBrand(brand);
  // Saving makes the group the person's own, so later answers and refreshes leave it alone
  const row = { name: i.name, description: i.description, why: i.why, brief: asJson(i.brief), targeting: asJson(i.targeting), source: "user", active: true };
  if (!i.id) return { id: must(await db.from("personas").insert({ ...row, workspace_id: workspace.id, brand_id: mine.id }).select("id").single()).id };
  const saved = ok(await db.from("personas").update(row).eq("id", i.id).eq("brand_id", mine.id).eq("workspace_id", workspace.id).select("id").maybeSingle());
  if (!saved) throw gone("buyer group");
  return { id: saved.id };
});
export const removePersona = action({ name: "brand.persona_removed", input: z.object({ personaId: id }) }, (i, { workspace, brand }) => putAway("personas", "buyer group", i.personaId, workspace.id, needBrand(brand).id));

/* ---------- The five questions ---------- */

const Answers = OnboardingAnswers.extend({
  locations: z.object({ countries: z.array(z.string().regex(/^[A-Z]{2}$/, "Use two-letter country codes.")).min(1, "Pick at least one country.").max(60), cities: list(40, 80) }).nullish(),
  monthlyBudget: z.object({ min: z.number().min(0).max(1e8), max: z.number().max(1e8).nullish() }).refine((b) => b.max == null || b.max >= b.min, "The highest amount has to be above the lowest.").nullish(),
  specialCategories: z.array(z.string().max(60)).max(10).nullish(),
});
/** Saves the answers given so far; one at a time is fine. What the owner says wins over what the website suggests. */
export const saveAnswers = action({ name: "brand.answers", input: Answers }, async (i, { workspace, brand: current, user }) => {
  const brand = needBrand(current);
  if (i.specialCategories?.length) { const known = new Set((await categoryRows()).map((c) => c.key)); if (!i.specialCategories.every((c) => known.has(c))) throw new UserError("Pick from the list.", "specialCategories"); }
  const given = withoutUndefined(i);
  // A website that names no country leaves the line "Where you sell" empty, so the answer is written there too
  const saved = await patchBrand(workspace.id, brand.id, (now) => ({ ...(i.locations && !wholeCard(now).countries.length ? withCorrection(now, "card.countries", i.locations.countries, user.id) : {}), answers: asJson({ ...answersOf(now), ...given }) }));
  if (i.locations) await sellingIn(saved);
  return { answers: answersOf(saved) };
});

/** Leaves a step of onboarding for later, or closes onboarding. It can be opened again from settings. */
export const passOnboardingStep = action({ name: "onboarding.step", input: z.object({ step: z.enum(["setup", "finish"]) }) }, async ({ step }, { workspace }) => {
  const now = new Date().toISOString();
  await saveOnboarding(workspace.id, step === "setup" ? { setupDoneAt: now } : { finishedAt: onboardingOf(workspace).finishedAt ?? now });
  return {};
});

/* ---------- Creative settings ---------- */

/** Written out without the defaults of CreativeSettings, which would put back every setting that is not in the request. */
const Settings = z.object({
  wordsToUse: list(60, 80), wordsToAvoid: list(120, 80), mustMention: list(10, 300), tonePlayful: z.number().min(0).max(100), toneBold: z.number().min(0).max(100),
  realPeople: z.boolean(), ownPhotosOnly: z.boolean(), claimStrictness: CreativeSettings.shape.claimStrictness.unwrap(),
}).partial();
export const saveCreativeSettings = action({ name: "brand.creative_settings", input: Settings }, async (i, { workspace, brand }) => {
  const given = withoutUndefined(i);
  const saved = await patchBrand(workspace.id, needBrand(brand).id, (now) => ({ creative_settings: asJson({ ...settingsOf(now), ...given }) }));
  return { settings: settingsOf(saved) };
});
/** Drops a habit the app learned from the person's edits. */
export const removeVoicePreference = action({ name: "brand.voice_preference_removed", input: z.object({ rule: words(600) }) }, async ({ rule }, { workspace, brand }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => { const s = settingsOf(now); return { creative_settings: asJson({ ...s, voicePreferences: s.voicePreferences.filter((v) => v.rule !== rule) }) }; });
  return {};
});

export interface MoodboardPick { id: string; title: string; summary: string; imageUrl: string | null; styles: string[]; moods: string[] }
/** Searches the design library. Pictures are for looking at only: they are shown from the library and never stored or used in an ad. */
export const searchMoodboard = action({ name: "brand.moodboard_search", input: z.object({ query: maybe(200), likeId: z.string().max(200).nullish() }), limit: { max: 60, seconds: 600 } }, async (i, { workspace, brand }) => {
  const { pano } = await integrationsFor(workspace.id);
  const ctx = { workspaceId: workspace.id };
  const look = (needBrand(brand).design_profile ?? {}) as { styles?: string[]; moods?: string[] };
  const found = i.likeId ? await pano.similar(i.likeId, ctx)
    : await pano.search({ query: i.query || [...(look.styles ?? []).slice(0, 2), ...(look.moods ?? []).slice(0, 2)].join(" ") || "product ad", category: "Ad Creatives", limit: 18, ctx });
  return { picks: found.map((r): MoodboardPick => ({ id: r.id, title: r.title, summary: r.summary, imageUrl: r.url, styles: r.styles, moods: r.moods })) };
});
export const saveMoodboard = action({ name: "brand.moodboard", input: z.object({ picks: z.array(z.object({ referenceId: words(200), title: z.string().trim().max(200), summary: z.string().trim().max(1200) })).max(12, "Keep up to 12 references.") }) }, async ({ picks }, { workspace, brand }) => {
  await patchBrand(workspace.id, needBrand(brand).id, (now) => ({ creative_settings: asJson({ ...settingsOf(now), moodboard: [...new Map(picks.map((p) => [p.referenceId, p])).values()] }) }));
  return {};
});
