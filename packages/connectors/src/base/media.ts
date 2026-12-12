import type { AspectRatio } from "@marketone/core";
import type { LaunchAd, LaunchSpec, MediaFile, PlannedRequest } from "../types.ts";

/** The first file of a kind in the shape a placement wants most. */
export function pickMedia(media: MediaFile[], kind: MediaFile["kind"], preferred: readonly AspectRatio[]): MediaFile | null {
  const files = media.filter((m) => m.kind === kind);
  for (const aspect of preferred) { const hit = files.find((m) => m.aspect === aspect); if (hit) return hit; }
  return files[0] ?? null;
}

/** Carousel frames in order. Frames exist in several shapes; only one shape goes into a carousel. */
export function framesOf(media: MediaFile[], preferred: readonly AspectRatio[]): MediaFile[] {
  const first = pickMedia(media, "image", preferred);
  return first ? media.filter((m) => m.kind === "image" && m.aspect === first.aspect) : [];
}

export const allAds = (spec: LaunchSpec): { ad: LaunchAd; groupId: string }[] => spec.groups.flatMap((g) => g.ads.map((ad) => ({ ad, groupId: g.groupId })));

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov" };
/** Unique per ad account, which TikTok insists on, because asset IDs are. */
export const fileName = (m: MediaFile): string => `${m.kind}-${m.aspect.replace(":", "x")}-${m.assetId}.${EXTENSIONS[m.mime] ?? "bin"}`;

/** A file part of a multipart body. The transport streams the bytes from `from`. */
export interface FilePart { file: string; from: string; contentType: string }
export const filePart = (m: MediaFile): FilePart => ({ file: fileName(m), from: m.url, contentType: m.mime });

/** Adds a step once, so an asset used by several ads is uploaded once. */
export class StepList {
  readonly steps: PlannedRequest[] = [];
  add(step: Omit<PlannedRequest, "level" | "groupId" | "adId" | "dependsOn"> & Partial<Pick<PlannedRequest, "level" | "groupId" | "adId" | "dependsOn">>): string {
    if (!this.steps.some((s) => s.key === step.key)) this.steps.push({ level: null, groupId: null, adId: null, dependsOn: [], ...step });
    return step.key;
  }
}
