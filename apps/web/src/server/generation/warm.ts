import { createHash } from "node:crypto";
import type { LlmClient } from "@marketone/integrations";

/** A little under the five minutes the model keeps what it has read. */
const WARM_MS = 270_000;
/** Long enough for the first answer to begin, which is when its context can be reused. */
const LEAD_MS = 6_000;

/**
 * Every writer reads the same long brand context. Sent side by side, each call pays to store it again, at 25 times the price of reading it back.
 * So the first call of a kind goes ahead, and those that arrive with it wait a moment and then read what it stored.
 */
export function warmFirst(llm: LlmClient, o: { leadMs?: number; now?: () => number } = {}): LlmClient {
  const now = o.now ?? Date.now, leadMs = o.leadMs ?? LEAD_MS;
  return {
    ...llm,
    object: (async (i: Parameters<LlmClient["object"]>[0]) => {
      if (!i.cacheable) return llm.object(i);
      const key = createHash("sha256").update(`${i.task}|${i.promptKey}|${i.cacheable}`).digest("hex");
      const lead = leads.get(key);
      if (lead && now() - lead.at < WARM_MS) {
        await lead.ready;
        lead.at = now();
        return llm.object(i);
      }
      if (leads.size > 500) for (const [k, v] of leads) if (now() - v.at > WARM_MS) leads.delete(k);
      const answer = llm.object(i);
      let timer: NodeJS.Timeout | undefined;
      const ready = Promise.race([answer.then(() => undefined, () => void leads.delete(key)), new Promise<void>((r) => { timer = setTimeout(r, leadMs); timer.unref?.(); })]).finally(() => clearTimeout(timer));
      leads.set(key, { at: now(), ready });
      return answer;
    }) as LlmClient["object"],
  };
}
/** One for the whole process: the steps of a campaign run in separate requests. */
const leads = new Map<string, { at: number; ready: Promise<void> }>();
