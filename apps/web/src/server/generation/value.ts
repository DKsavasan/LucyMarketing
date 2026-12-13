/** The text at one place in an ad's copy, such as "platforms.meta.headline" or "frames.0.sub". */
export function valueAt(copy: unknown, path: string): string | null {
  const v = path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), copy);
  return typeof v === "string" ? v : null;
}
