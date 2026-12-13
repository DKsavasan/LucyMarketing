import "server-only";
import type { z } from "zod";
import {
  BrandCardDraft, BuyerVoice, CompetitorCardDraft, CompetitorChange, CompetitorFind, DesignProfileDraft, FactsExtract, MarketMap, OfferExtract, PageSort, PersonaSet, PositioningDraft, ProductPhotoCheck, type ModelTask,
} from "@marketone/core";
import type { ImageInput } from "@marketone/integrations";
import { integrationsFor } from "@/server/integrations.ts";

type Who = { workspaceId: string };
/** A step that is retried after its model call went through reuses the answer instead of paying again. */
const REUSE_SECONDS = 3600;

async function object<S extends z.ZodType>(who: Who, task: ModelTask, schemaName: string, schema: S, vars: Record<string, string>, o: { promptKey?: string; brandContext?: string; images?: ImageInput[] } = {}): Promise<z.infer<S>> {
  const { llm } = await integrationsFor(who.workspaceId);
  const r = await llm.object({
    task, promptKey: o.promptKey ?? task, schema, schemaName, ctx: { workspaceId: who.workspaceId }, cacheSeconds: REUSE_SECONDS,
    vars: o.brandContext === undefined ? vars : { ...vars, brandContext: o.brandContext }, ...(o.images?.length ? { images: o.images } : {}),
  });
  return r.object;
}

const lines = (items: string[]) => items.join("\n");
const orNone = (s: string) => s.trim() || "None.";

/** Every question the brand jobs put to a model, with the material each one needs. */
export const ask = {
  sortPages: (w: Who, i: { siteUrl: string; pages: string; max: number }) =>
    object(w, "page_sort", "PageSort", PageSort, { siteUrl: i.siteUrl, maxPages: String(i.max), pages: i.pages }),
  brandCard: (w: Who, i: { siteUrl: string; siteData: string; industries: string; pages: string; images: ImageInput[] }) =>
    object(w, "brand_card", "BrandCardDraft", BrandCardDraft, { siteUrl: i.siteUrl, siteData: orNone(i.siteData), industries: i.industries, pages: i.pages }, { images: i.images }),
  offers: (w: Who, i: { siteUrl: string; productData: string; pages: string }) =>
    object(w, "offer_extract", "OfferExtract", OfferExtract, { siteUrl: i.siteUrl, productData: orNone(i.productData), pages: i.pages }),
  productPhotos: (w: Who, i: { product: string; images: ImageInput[] }) =>
    object(w, "critic_fast", "ProductPhotoCheck", ProductPhotoCheck, { product: i.product, count: String(i.images.length) }, { promptKey: "product_photos", images: i.images }),
  facts: (w: Who, i: { brandName: string; products: string[]; pages: string }) =>
    object(w, "facts_extract", "FactsExtract", FactsExtract, { brandName: i.brandName, products: orNone(lines(i.products)), pages: i.pages }),
  positioning: (w: Who, i: { brandContext: string; answers: string; pages: string }) =>
    object(w, "positioning", "PositioningDraft", PositioningDraft, { answers: orNone(i.answers), pages: i.pages }, { brandContext: i.brandContext }),
  design: (w: Who, i: { facets: { styles: string[]; colors: string[]; typography: string[]; moods: string[]; industries: string[] }; siteData: string; images: ImageInput[] }) =>
    object(w, "design_profile", "DesignProfileDraft", DesignProfileDraft, {
      styleList: lines(i.facets.styles), colorList: lines(i.facets.colors), typographyList: lines(i.facets.typography), moodList: lines(i.facets.moods), industryList: lines(i.facets.industries), siteData: orNone(i.siteData),
    }, { images: i.images }),
  competitors: (w: Who, i: { brandContext: string; places: string; alreadyKnown: string; searchResults: string }) =>
    object(w, "competitor_find", "CompetitorFind", CompetitorFind, { places: i.places, alreadyKnown: orNone(i.alreadyKnown), searchResults: i.searchResults }, { brandContext: i.brandContext }),
  competitorCard: (w: Who, i: { name: string; url: string; siteData: string; pages: string; images: ImageInput[] }) =>
    object(w, "competitor_card", "CompetitorCardDraft", CompetitorCardDraft, { competitorName: i.name, competitorUrl: i.url, siteData: orNone(i.siteData), pages: i.pages }, { images: i.images }),
  competitorChange: (w: Who, i: { brandContext: string; name: string; beforeDate: string; before: string; afterDate: string; after: string }) =>
    object(w, "competitor_card", "CompetitorChange", CompetitorChange, { competitorName: i.name, beforeDate: i.beforeDate, before: i.before, afterDate: i.afterDate, after: i.after }, { promptKey: "competitor_change", brandContext: i.brandContext }),
  buyerVoice: (w: Who, i: { brandContext: string; sources: string }) =>
    object(w, "buyer_voice", "BuyerVoice", BuyerVoice, { sources: i.sources }, { brandContext: i.brandContext }),
  marketMap: (w: Who, i: { brandContext: string; competitorCards: string }) =>
    object(w, "market_map", "MarketMap", MarketMap, { competitorCards: i.competitorCards }, { brandContext: i.brandContext }),
  personas: (w: Who, i: { brandContext: string; answers: string; marketMap: string; buyerPhrases: string }) =>
    object(w, "personas", "PersonaSet", PersonaSet, { answers: orNone(i.answers), marketMap: orNone(i.marketMap), buyerPhrases: orNone(i.buyerPhrases) }, { brandContext: i.brandContext }),
};
