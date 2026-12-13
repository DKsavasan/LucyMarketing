"use server";
import { after } from "next/server";
import { z } from "zod";
import { action } from "@/server/action.ts";
import { genDeps } from "@/server/generation/context.ts";
import { refreshFilm } from "@/server/generation/review.ts";
import { reportError } from "@/server/report.ts";
import { takeBack } from "./undo.ts";

/** Takes back what the last "ask for a change" did to an ad. */
export const undoChange = action({ name: "ad.undo_change", input: z.object({ adId: z.uuid() }), limit: { max: 40, seconds: 300 } }, async ({ adId }, ctx) => {
  const deps = await genDeps(ctx.workspace.id), { film, campaignId } = await takeBack(deps, ctx, adId, crypto.randomUUID());
  if (film) after(() => refreshFilm(deps, { campaignId, adId }).catch((e) => reportError(e, "refresh film after an undo")));
  return { film };
});
