import "server-only";
import { z } from "zod";
import type { Row } from "@marketone/core/db";
import { hostOf, sameSite } from "./urls.ts";

/** What someone without a website wrote about their work. brands.url is then the link people should go to, and it is never read. */
export const Described = z.object({ name: z.string().min(1), offer: z.string().min(1), at: z.string(), /** Facts put away when the words changed. They come back when the new words say the same. */ away: z.array(z.string()).default([]) });
export type Described = z.infer<typeof Described>;
export const describedOf = (brand: Pick<Row<"brands">, "described">): Described | null => Described.safeParse(brand.described).data ?? null;

/** Whether a page belongs to this brand. A profile on a shared site only owns its own address, not everything else there. */
export function isOwnPage(url: string, brand: Pick<Row<"brands">, "url" | "described">): boolean {
  if (!brand.url) return false;
  if (!describedOf(brand)) return sameSite(url, brand.url);
  try {
    const own = new URL(brand.url).pathname.replace(/\/+$/, "").toLowerCase(), path = new URL(url).pathname.toLowerCase();
    return hostOf(url) === hostOf(brand.url) && (own === "" || path === own || path.startsWith(`${own}/`));
  } catch { return false; }
}
