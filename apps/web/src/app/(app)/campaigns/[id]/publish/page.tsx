import type { Metadata } from "next";
import type { LineupFrame } from "@marketone/ui";
import { PublishScreen } from "@/components/publish/publish-screen.tsx";
import { loadGallery } from "@/server/generation/loaders.ts";
import { loadPublish } from "@/server/publish/load.ts";

export const metadata: Metadata = { title: "Publish" };
const SHOWN = 6;

/** The ads that will run, each in one of its own shapes. The check works without them, so a picture that cannot be read never stops it. */
async function adFrames(campaignId: string): Promise<LineupFrame[]> {
  const { groups } = await loadGallery(campaignId);
  const ads = groups.flatMap((g) => g.picked).filter((a) => a.media.length);
  return ads.slice(0, SHOWN).map((a, i) => {
    const m = a.media[i % a.media.length]!;
    return { id: a.id, aspect: m.aspect, src: m.kind === "video" && m.posterUrl ? m.posterUrl : m.url, kind: m.kind === "video" && !m.posterUrl ? "video" : "image", alt: a.headline || a.name };
  });
}

export default async function PublishPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadPublish(id);
  const before = view.campaign.status === "review" || view.campaign.status === "failed";
  return <PublishScreen key={id} initial={view} frames={before ? await adFrames(id).catch(() => []) : []} />;
}
