import "server-only";
import { createHash } from "node:crypto";
import { serviceDb } from "./db.ts";

const BUCKET = "media";
const EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "image/gif": "gif", "image/avif": "avif", "video/mp4": "mp4", "video/webm": "webm",
  "audio/mpeg": "mp3", "audio/wav": "wav", "audio/mp4": "m4a", "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf", "text/csv": "csv",
};
const safe = (part: string) => part.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 120) || "file";

/** Same folder and name replaces the file; without a name the file is named by its content, so storing it twice is harmless. */
export async function putMedia(i: { workspaceId: string; brandId: string; folder: string; bytes: Uint8Array; mime: string; name?: string }): Promise<{ path: string }> {
  const mime = i.mime.split(";")[0]!.trim().toLowerCase();
  const ext = EXTENSIONS[mime];
  if (!ext) throw new Error(`Media: ${mime} files are not stored`);
  const base = i.name ? safe(i.name).replace(new RegExp(`\\.${ext}$`, "i"), "") : createHash("sha256").update(i.bytes).digest("hex").slice(0, 32);
  const folder = i.folder.split("/").filter(Boolean).map(safe).join("/");
  const path = [i.workspaceId, i.brandId, folder, `${base}.${ext}`].filter(Boolean).join("/");
  const { error } = await serviceDb().storage.from(BUCKET).upload(path, i.bytes, { contentType: mime, upsert: true, cacheControl: "31536000" });
  if (error) throw new Error(`Media: could not store ${path}: ${error.message}`);
  forget(path);
  return { path };
}

export async function getMedia(path: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const { data, error } = await serviceDb().storage.from(BUCKET).download(path);
  if (error) throw new Error(`Media: could not read ${path}: ${error.message}`);
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime: data.type.split(";")[0] || "application/octet-stream" };
}

const DEFAULT_SECONDS = 3600;
const MAX_LINKS = 5000;
/** A link is reused for the first half of its life, so one screen shows the same address on every refresh and the browser cache works. */
const links = new Map<string, { url: string; reuseUntil: number }>();
const keyOf = (path: string, seconds: number) => `${seconds}|${path}`;
const forget = (path: string) => { for (const k of links.keys()) if (k.endsWith(`|${path}`)) links.delete(k); };

export async function signedUrl(path: string | null, seconds = DEFAULT_SECONDS): Promise<string | null> {
  return path ? ((await signedUrls([path], seconds))[path] ?? null) : null;
}

/** Links for many files in one request, keyed by path. A missing file is left out. */
export async function signedUrls(paths: (string | null)[], seconds = DEFAULT_SECONDS): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const needed: string[] = [];
  const now = Date.now();
  for (const path of new Set(paths)) {
    if (!path) continue;
    const hit = links.get(keyOf(path, seconds));
    if (hit && hit.reuseUntil > now) out[path] = hit.url;
    else needed.push(path);
  }
  for (let i = 0; i < needed.length; i += 500) {
    const { data, error } = await serviceDb().storage.from(BUCKET).createSignedUrls(needed.slice(i, i + 500), seconds);
    if (error) throw new Error(`Media: could not sign links: ${error.message}`);
    for (const item of data) {
      if (item.error || !item.path || !item.signedUrl) continue;
      out[item.path] = item.signedUrl;
      links.set(keyOf(item.path, seconds), { url: item.signedUrl, reuseUntil: now + (seconds * 1000) / 2 });
    }
  }
  while (links.size > MAX_LINKS) links.delete(links.keys().next().value!);
  return out;
}
