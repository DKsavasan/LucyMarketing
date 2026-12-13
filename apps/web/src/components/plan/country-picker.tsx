"use client";
import { useMemo, useState } from "react";
import countryToCurrency from "country-to-currency";
import { Button, Combobox, Field } from "@marketone/ui";
import { countryName } from "./words.ts";

/** Every country by its name. Made from the codes themselves, so nothing here needs keeping up to date. */
export const useCountries = () => useMemo(() => Object.keys(countryToCurrency).map((value) => ({ value, label: countryName(value) })).filter((o) => o.label !== o.value).sort((a, b) => a.label.localeCompare(b.label)), []);

/** Asks where ads run. Starts with where the person is, when that is known, and saves nothing until they press the button. */
export function CountryPicker({ label = "Countries", suggested, disabled, onSave }: { label?: string; suggested: string[]; disabled?: boolean; /** Gives back what went wrong, or null. */ onSave: (countries: string[]) => Promise<string | null> }) {
  const options = useCountries(), [picked, setPicked] = useState(suggested), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!picked.length) return setError("Pick at least one country.");
    setBusy(true);
    setError(await onSave(picked));
    setBusy(false);
  };
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="min-w-0 max-w-md flex-1 basis-64"><Field label={label} error={error ?? undefined}><Combobox multiple options={options} value={picked} onChange={(v) => { setPicked(v); setError(null); }} disabled={disabled || busy} placeholder="Search for a country" searchPlaceholder="Search countries" /></Field></div>
      <Button type="submit" variant="primary" loading={busy} disabled={disabled}>Save</Button>
    </form>
  );
}
