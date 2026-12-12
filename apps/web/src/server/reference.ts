import "server-only";
import { memo } from "./memo.ts";

/** Seeded rows (models, prompts, rules, goals) change rarely. An edit from the admin screen shows up within a minute. */
export const reference = memo<unknown>(60_000);
export const cached = <T>(key: string, load: () => Promise<T>): Promise<T> => reference.get(key, load) as Promise<T>;
