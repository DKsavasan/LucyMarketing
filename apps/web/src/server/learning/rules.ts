import "server-only";
import { must, serviceDb } from "@/server/db.ts";
import { cached } from "@/server/reference.ts";
import { reportError } from "@/server/report.ts";
import { LEARNING_PARAMS, type LearningRules } from "./params.ts";
import { learningDb } from "./tables.ts";

export type { LearningRules } from "./params.ts";

export const learningRules = () => cached("learning:rules", async (): Promise<LearningRules> => {
  const rows = must(await learningDb(serviceDb()).from("learning_rules").select("key, params"));
  return Object.fromEntries(Object.entries(LEARNING_PARAMS).map(([key, schema]) => {
    const parsed = schema.safeParse(rows.find((r) => r.key === key)?.params ?? {});
    if (!parsed.success) reportError(new Error(`learning_rules ${key}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`), "learning rules");
    return [key, parsed.success ? parsed.data : schema.parse({})];
  })) as LearningRules;
});
