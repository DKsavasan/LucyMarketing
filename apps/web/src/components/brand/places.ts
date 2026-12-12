import countryToCurrency from "country-to-currency";
import { countryName, languageName } from "./words.ts";

const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
/** Made from the codes themselves, so nothing here needs keeping up to date. */
export const COUNTRIES = Object.keys(countryToCurrency).map((value) => ({ value, label: countryName(value) })).filter((o) => o.label !== o.value).sort(byName);
const letters = [..."abcdefghijklmnopqrstuvwxyz"];
export const LANGUAGES = letters.flatMap((a) => letters.map((b) => a + b)).map((value) => ({ value, label: languageName(value) })).filter((o) => o.label !== o.value && o.label.length > 2).sort(byName);
