import "server-only";
import type { Row, Update } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { answersOf } from "./context.ts";
import { withCorrection } from "./corrections.ts";
import { asJson } from "./store.ts";

const codes = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Where the brand sells: what the person answered, or else what the website says. Empty when neither names a country. */
export function countriesOf(brand: Pick<Row<"brands">, "answers"> & { card: unknown }): string[] {
  const answered = answersOf(brand).locations?.countries ?? [];
  return answered.length ? answered : codes((brand.card as { countries?: unknown } | null)?.countries);
}

/** The answer from the first questions wins over the card, so when one of them changes the other has to follow. Cities stay while their countries do. */
export function withCountries(brand: Row<"brands">, countries: string[]): Update<"brands"> {
  const answers = answersOf(brand), had = answers.locations;
  if (!had || !countries.length) return {};
  return { answers: asJson({ ...answers, locations: { countries, cities: had.countries.every((c) => countries.includes(c)) ? had.cities : [] } }) };
}

/** A person says where they sell. It is kept through every later read of the website, like any other line they changed. */
export const sellsIn = (brand: Row<"brands">, countries: string[], by: string | null): Update<"brands"> => ({ ...withCorrection(brand, "card.countries", countries, by), ...withCountries(brand, countries) });

/**
 * Saved groups of buyers follow the brand. The ones Lucy wrote move along with `all`. One that a person wrote keeps the countries they picked,
 * and only gets these when it has none, because a group without a country reaches nobody.
 */
export async function moveBuyers(i: { workspaceId: string; brandId: string; countries: string[]; cities?: string[]; all: boolean }): Promise<void> {
  if (!i.countries.length) return;
  const db = serviceDb();
  const rows = must(await db.from("personas").select("id, source, targeting").eq("workspace_id", i.workspaceId).eq("brand_id", i.brandId).eq("active", true));
  for (const p of rows) {
    const targeting = (p.targeting ?? {}) as { countries?: unknown }, own = i.all && p.source === "ai";
    if (!own && codes(targeting.countries).length) continue;
    ok(await db.from("personas").update({ targeting: asJson({ ...targeting, countries: i.countries, ...(own && i.cities ? { cities: i.cities } : {}) }) }).eq("id", p.id));
  }
}
