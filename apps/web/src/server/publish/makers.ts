import "server-only";
import { AdCopy, ASPECT_PIXELS, AspectRatio, graphemeLength, pickShortened, ShortenLlm, truncate } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { composeImages } from "@/server/generation/render.ts";
import { genDeps, loadContext } from "@/server/generation/context.ts";
import { stableId } from "@/server/generation/ids.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { getMedia, putMedia } from "@/server/media.ts";
import { reportError } from "@/server/report.ts";
import type { Makers } from "./decide.ts";
import type { LaunchData } from "./launch.ts";

/** A person is waiting on this, so a slow model gives way to a clean cut at a word. */
const PATIENCE_MS = 12_000;

const within = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("Took too long")), ms); })]).finally(() => clearTimeout(timer));
};

/** What must survive: the price, the brand's name and every number in the text. */
function mustKeep(text: string, ad: Row<"ads"> | undefined, brandName: string): string {
  const price = AdCopy.safeParse(ad?.copy).data?.overlay.price;
  const numbers = text.match(/[\p{Sc}]?\d[\d.,]*\s?(?:%|[\p{Sc}])?/gu) ?? [];
  const keep = [...new Set([price && text.includes(price) ? price : null, text.includes(brandName) ? brandName : null, ...numbers.map((n) => n.trim())].filter((v): v is string => !!v))];
  return keep.length ? keep.join(", ") : "None.";
}

/** Writes and draws what a fix needs: the writing model for long text, the renderer for a missing shape. */
export async function makersFor(workspaceId: string, data: LaunchData): Promise<Makers> {
  return {
    async shorten({ text, field, limit, platform, adId }) {
      const { llm } = await integrationsFor(workspaceId);
      const ad = data.ads.find((a) => a.id === adId);
      const call = (room: number) => llm.object({
        task: "critic_fast", promptKey: "shorten", schema: ShortenLlm, schemaName: "ShortenLlm", vars: { text, field, platform, limit: String(room), mustKeep: mustKeep(text, ad, data.brand.name) },
        ctx: { workspaceId, campaignId: data.campaign.id, adId },
      });
      try {
        const work = (async () => pickShortened((await call(limit)).object, limit) ?? pickShortened((await call(Math.floor(limit * 0.85))).object, limit))();
        return await within(work, PATIENCE_MS);
      } catch (e) {
        reportError(e, "publish shorten");
        const cut = truncate(text, limit, "");
        return graphemeLength(cut) ? cut : null;
      }
    },
    async crop({ data: launch, adId, aspect }) {
      const shape = AspectRatio.parse(aspect), ad = launch.ads.find((a) => a.id === adId);
      if (!ad) return null;
      const deps = await genDeps(workspaceId);
      let ids: string[];
      try {
        // From the clean photo, so the words are drawn again and nothing is cut off
        ids = await composeImages(deps, await loadContext(deps, launch.campaign.id), adId, { images: [{ aspect: shape, platforms: [] }], videos: [], masters: [] });
      } catch {
        ids = await cropFinished(launch, ad, shape, deps.image);
      }
      if (!ids.length) return null;
      const made = must(await serviceDb().from("assets").select("*").in("id", ids));
      launch.assets.set(adId, [...(launch.assets.get(adId) ?? []).filter((a) => !ids.includes(a.id)), ...made.sort((a, b) => a.position - b.position)]);
      return ids[0]!;
    },
  };
}

/** Without a clean photo the finished picture itself is cut, frame by frame. */
async function cropFinished(data: LaunchData, ad: Row<"ads">, shape: AspectRatio, image: { crop(i: { image: Uint8Array; aspect: AspectRatio }): Promise<{ bytes: Uint8Array; mime: string; width: number; height: number }> }): Promise<string[]> {
  const kind = ad.format === "carousel" ? "carousel_frame" : "image", files = (data.assets.get(ad.id) ?? []).filter((a) => a.kind === kind);
  const ratio = (a: string | null) => { const p = ASPECT_PIXELS[AspectRatio.catch("1:1").parse(a)]; return p.width / p.height; };
  const closest = files.map((a) => a.aspect).sort((a, b) => Math.abs(ratio(a) - ratio(shape)) - Math.abs(ratio(b) - ratio(shape)))[0];
  return Promise.all(files.filter((a) => a.aspect === closest).map(async (source) => {
    const cut = await image.crop({ image: (await getMedia(source.storage_path!)).bytes, aspect: shape });
    const { path } = await putMedia({ workspaceId: ad.workspace_id, brandId: ad.brand_id, folder: `ads/${ad.id}`, bytes: cut.bytes, mime: cut.mime });
    const id = stableId(ad.id, kind, shape, source.position);
    ok(await serviceDb().from("assets").upsert({
      id, workspace_id: ad.workspace_id, brand_id: ad.brand_id, campaign_id: ad.campaign_id, ad_id: ad.id, kind, aspect: shape, position: source.position, status: "ready", storage_path: path, mime: cut.mime, width: cut.width, height: cut.height,
      source_asset_ids: [source.id], params: { bytes: cut.bytes.byteLength, meta: { stage: "final", note: "cropped" } },
    }, { onConflict: "id" }));
    return id;
  }));
}
