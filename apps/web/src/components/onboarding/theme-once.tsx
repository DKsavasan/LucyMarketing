"use client";
import { useState } from "react";
import { brandThemeVars } from "@marketone/ui/theme";

/** The colour the page opened with. It stays as it was when the page reads new data, so the change to the brand's colour can be one slow cross-fade. */
export function ThemeOnce({ color }: { color: string | null }) {
  const [css] = useState(() => `:root{${Object.entries(brandThemeVars(color)).map(([k, v]) => `${k}:${v}`).join(";")}}`);
  return <style>{css}</style>;
}
