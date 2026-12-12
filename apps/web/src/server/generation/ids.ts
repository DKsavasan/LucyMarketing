import { createHash } from "node:crypto";

/** The same parts always give the same uuid, so a replayed step finds the row it already wrote. */
export function stableId(...parts: (string | number | null | undefined)[]): string {
  const hex = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  const variant = ((parseInt(hex.slice(16, 17), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
export const shortHash = (value: unknown): string => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex").slice(0, 16);
/** A positive 31-bit seed, the range every image model accepts. */
export const seedFrom = (...parts: (string | number)[]): number => parseInt(shortHash(parts).slice(0, 8), 16) % 2_147_483_647;
