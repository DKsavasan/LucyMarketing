import type { Json, Row } from "@marketone/core/db";

/** Our own notes on a file, kept in assets.params.meta: which stage it belongs to, which try it was, whether a check turned it down. */
export interface AssetMeta { stage?: "draft" | "final" | "own_photo" | "frame" | "shot"; attempt?: number; rejected?: boolean; note?: string; why?: string; [k: string]: Json | undefined }
export const metaOf = (asset: Pick<Row<"assets">, "params">): AssetMeta => (asset.params as { meta?: AssetMeta } | null)?.meta ?? {};
