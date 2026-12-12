import { createHash } from "node:crypto";

const bytes = (seed: string): Uint8Array => createHash("sha256").update(seed).digest();

function pick(seed: string, length: number, alphabet: string): string {
  let out = "";
  for (let block = 0; out.length < length; block++) for (const b of bytes(`${seed}#${block}`)) { if (out.length === length) break; out += alphabet[b % alphabet.length]; }
  return out;
}

/** `total` digits in all, starting with `prefix`. */
export const digits = (seed: string, total: number, prefix = ""): string => prefix + pick(seed, total - prefix.length, "0123456789");
export const hex = (seed: string, length: number): string => pick(seed, length, "0123456789abcdef");
export const base36 = (seed: string, length: number): string => pick(seed, length, "0123456789abcdefghijklmnopqrstuvwxyz");
export const upperAlnum = (seed: string, length: number): string => pick(seed, length, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ");

/** A version 4 shaped UUID. */
export function uuid(seed: string): string {
  const h = hex(seed, 32);
  const variant = "89ab"[parseInt(h[16] ?? "0", 16) % 4];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A steady number from 0 up to 1 for a seed. */
export function fraction(seed: string): number {
  const b = bytes(seed);
  return (((b[0] ?? 0) << 16) | ((b[1] ?? 0) << 8) | (b[2] ?? 0)) / 0x1000000;
}
