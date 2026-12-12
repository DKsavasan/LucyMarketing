import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { pictureSheet } from "../src/ask.ts";
import { createImageLoader } from "../src/images.ts";
import { items } from "./helpers.ts";

const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#884422" } }).png().toBuffer();
const withImages = (...lists: string[][]) => items(lists.length).map((i, at) => ({ ...i, imageUrls: lists[at]! }));
const STORAGE = "http://127.0.0.1:54321";

describe("pictures", () => {
  it("makes data URLs and storage files small enough for the model", async () => {
    const big = await png(2000, 1000);
    const fetched = vi.fn(async () => new Response(new Uint8Array(big)));
    const load = createImageLoader({ storageUrl: STORAGE, fetch: fetched as unknown as typeof fetch });
    const { byItem, failed } = await load(withImages([`data:image/png;base64,${big.toString("base64")}`], [`${STORAGE}/storage/v1/object/sign/media/a.png?token=x`]));
    expect(failed).toEqual([]);
    expect(fetched).toHaveBeenCalledTimes(1);
    for (const id of ["ad_1", "ad_2"]) {
      const meta = await sharp(byItem.get(id)![0]!.data as Uint8Array).metadata();
      expect([meta.width, meta.height, meta.format]).toEqual([768, 384, "jpeg"]);
    }
  });
  it("never fetches any other address", async () => {
    const fetched = vi.fn();
    const load = createImageLoader({ storageUrl: STORAGE, fetch: fetched as unknown as typeof fetch });
    const { byItem, failed } = await load(withImages(["https://example.com/a.png"], ["http://169.254.169.254/latest"], [`${STORAGE}/rest/v1/workspaces`], ["data:image/svg+xml;base64,PHN2Zy8+"], ["file:///etc/passwd"], ["http://127.0.0.1:54321.evil.test/storage/v1/a.png"]));
    expect(fetched).not.toHaveBeenCalled();
    expect([byItem.size, failed.length]).toEqual([0, 6]);
  });
  it("does not accept a drawing that only claims to be a photo", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>').toString("base64");
    expect((await createImageLoader({ storageUrl: STORAGE })(withImages([`data:image/png;base64,${svg}`]))).failed).toEqual(["ad_1"]);
  });
  it("tells the person which picture belongs to which ad", async () => {
    const ads = items(3).map((i) => (i.itemId === "ad_2" ? { ...i, script: "Someone opens a door" } : i));
    const image = { data: new Uint8Array([1]), mediaType: "image/jpeg" };
    const refs = new Map([["ad_1", "A"], ["ad_2", "B"], ["ad_3", "C"]]);
    const { images, note } = pictureSheet(ads, (id) => refs.get(id) ?? null, { byItem: new Map([["ad_1", [image]], ["ad_2", [image, image, image]]]), failed: ["ad_3"] });
    expect(images.length).toBe(4);
    expect(note).toBe("The pictures above show the ads.\nPicture 1 is ad A.\nPictures 2 to 4 are moments from the video in ad B, in order.\nAd C has no picture here. Go by its description.");
    expect(pictureSheet(ads, () => "A", { byItem: new Map(), failed: [] }).note).toBe("");
  });
});
