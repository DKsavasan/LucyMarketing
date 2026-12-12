import { z } from "zod";

/** Every model call goes through a task in the model_registry table. No model ID appears in code. */
export const ModelTask = z.enum([
  "page_sort", "brand_card", "offer_extract", "facts_extract", "positioning", "design_profile", "competitor_find", "competitor_card", "buyer_voice", "market_map", "personas",
  "campaign_plan", "concepts", "visual_spec", "copy", "video_script", "critic_fast", "critic", "trait_tag", "ad_edit", "generic_baseline",
  "twin_profile", "twin_answer", "study_summary", "insight_text", "lessons", "digest", "chat", "embedding",
  "image_draft", "image_final", "image_scene", "video_standard", "video_premium", "voiceover", "music", "background_remove", "upscale",
]);
export type ModelTask = z.infer<typeof ModelTask>;

export const ModelRegistryRow = z.object({
  task: ModelTask, provider: z.string(), modelId: z.string(), params: z.record(z.string(), z.unknown()),
  price: z.object({ unit: z.enum(["tokens", "image", "second", "thousand_chars", "minute", "call"]), input: z.number().default(0), output: z.number().default(0), cachedInput: z.number().nullish(), note: z.string().nullish() }),
  fallbackProvider: z.string().nullish(), fallbackModelId: z.string().nullish(), fallbackParams: z.record(z.string(), z.unknown()).nullish(), enabled: z.boolean(),
});
export type ModelRegistryRow = z.infer<typeof ModelRegistryRow>;
