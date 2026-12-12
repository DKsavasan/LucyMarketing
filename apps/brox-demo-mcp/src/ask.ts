import { itemSheet, TwinAnswerLlm, twinAnswersFromLlm, type BroxItem, type BroxStudyInput } from "@marketone/core";
import type { CallContext, ImageInput, LlmClient } from "@marketone/integrations";
import type { StudyImages } from "./images.ts";
import { sleep } from "./limit.ts";
import { seededShuffle, twinSheet } from "./plan.ts";
import type { ReadyTwin, TwinReply } from "./types.ts";

const TRIES = 3;

/** Each person sees the ads in their own order, and the same order every time the same test is asked again. */
export const orderFor = (items: readonly BroxItem[], studyId: string, twinRef: string): BroxItem[] => seededShuffle(items, `${studyId}:${twinRef}`);

const places = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "social media"));

/** The pictures in the order this person sees the ads, and a note that says which belongs to which. */
export function pictureSheet(items: BroxItem[], refFor: (id: string) => string | null, loaded: StudyImages): { images: ImageInput[]; note: string } {
  const images: ImageInput[] = [];
  const lines = items.map((item) => {
    const mine = loaded.byItem.get(item.itemId) ?? [];
    const from = images.length + 1;
    images.push(...mine);
    const ref = refFor(item.itemId);
    if (!mine.length) return `Ad ${ref} has no picture here. Go by its description.`;
    return mine.length === 1 ? `Picture ${from} is ad ${ref}.` : `Pictures ${from} to ${images.length} ${item.script ? "are moments from the video in" : "belong to"} ad ${ref}, in order.`;
  });
  return images.length ? { images, note: `The pictures above show the ads.\n${lines.join("\n")}` } : { images, note: "" };
}

/** One person, one call, all the ads. An answer that skips ads is asked for again before it is accepted or given up on. */
export async function askTwin(o: { llm: LlmClient; twin: ReadyTwin; studyId: string; input: BroxStudyInput; images: StudyImages; platformNames: Record<string, string>; retryMs: number; ctx: CallContext }): Promise<TwinReply> {
  const { input, twin } = o;
  const shown = orderFor(input.items, o.studyId, twin.ref);
  const sheet = itemSheet(shown);
  const pictures = pictureSheet(shown, sheet.refFor, o.images);
  const vars = {
    twin: twinSheet(twin), brand: input.campaign.brand, product: input.campaign.product, goalAction: input.campaign.goalAction,
    platform: places([...new Set(input.items.map((i) => o.platformNames[i.platform] ?? i.platform))]),
    context: input.context?.trim() ? `What today is like for you: ${input.context.trim()}` : "", items: sheet.text, itemCount: String(shown.length), images: pictures.note,
  };
  let best: TwinReply | null = null;
  for (let attempt = 1; ; attempt++) {
    try {
      const { object } = await o.llm.object({ task: "twin_answer", promptKey: "twin_answer", vars, schema: TwinAnswerLlm, schemaName: "TwinAnswerLlm", ctx: o.ctx, ...(pictures.images.length ? { images: pictures.images } : {}) });
      const answers = twinAnswersFromLlm(object, { twinRef: twin.ref, items: sheet });
      const covered = coverage(answers);
      if (!best || covered > coverage(best.answers)) best = { twinRef: twin.ref, itemOrder: shown.map((i) => i.itemId), gutReaction: object.gutReaction.trim() || null, answers };
      if (covered === shown.length) return best;
      if (attempt >= TRIES) { if (coverage(best.answers) * 2 >= shown.length) return best; throw new Error(`Answered only ${coverage(best.answers)} of ${shown.length} ads`); }
    } catch (e) {
      if (attempt >= TRIES || !(e as { retryable?: boolean }).retryable) { if (best && coverage(best.answers) * 2 >= shown.length) return best; throw e; }
    }
    await sleep(o.retryMs * 2 ** (attempt - 1));
  }
}

const coverage = (answers: TwinReply["answers"]) => new Set(answers.filter((a) => a.question !== "head_to_head").map((a) => a.itemId)).size;
