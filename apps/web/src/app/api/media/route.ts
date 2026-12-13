import { z } from "zod";
import { must, ok, serviceDb } from "@/server/db.ts";
import { requireWorkspace } from "@/server/access.ts";
import { plainError } from "@/server/action.ts";
import { audit } from "@/server/audit.ts";
import { readBody } from "@/server/body.ts";
import { UserError } from "@/server/errors.ts";
import { rateLimit } from "@/server/limits.ts";
import { putMedia, signedUrl } from "@/server/media.ts";
import { cleanImage, MAX_UPLOAD_BYTES } from "@/server/uploads.ts";

export const maxDuration = 60;
const Fields = z.object({
  kind: z.enum(["logo", "logo_light", "product_photo", "photo", "person", "upload"]).default("upload"),
  description: z.string().trim().max(300).optional(), productId: z.uuid().optional(),
});

/**
 * Stores one picture for the current brand: multipart form with `file`, and optionally `kind`, `description` and `productId`.
 * Answers { id, path, url, mime, width, height, kind }, where id is the new brand_assets row.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const { user, workspace, brand } = await requireWorkspace("editor");
    if (!brand) throw new UserError("Set up your brand first, then add pictures to it.");
    const limit = await rateLimit(`upload:${user.id}`, 60, 600);
    if (!limit.allowed) return Response.json({ error: { message: "Too many uploads in a short time. Try again in a few minutes." } }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
    // The whole form may be a little larger than the picture in it
    const sent = await readBody(request, MAX_UPLOAD_BYTES + 100_000);
    if (!sent) throw new UserError(`That picture is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Choose a smaller one.`, "file");

    const form = await new Response(sent, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData().catch(() => { throw new UserError("The upload did not arrive in one piece. Try again."); });
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("Choose a picture to upload.", "file");
    const fields = Fields.safeParse(Object.fromEntries(["kind", "description", "productId"].flatMap((k) => (typeof form.get(k) === "string" && form.get(k) !== "" ? [[k, form.get(k)]] : []))));
    if (!fields.success) throw new UserError("Check what you entered about this picture.");

    const { kind, description, productId } = fields.data;
    if (productId && !ok(await serviceDb().from("products").select("id").eq("id", productId).eq("brand_id", brand.id).eq("workspace_id", workspace.id).maybeSingle())) {
      throw new UserError("That product is no longer in your list. Choose another one.", "productId");
    }

    const image = await cleanImage(new Uint8Array(await file.arrayBuffer()));
    const { path } = await putMedia({ workspaceId: workspace.id, brandId: brand.id, folder: "uploads", bytes: image.bytes, mime: image.mime });
    const row = must(await serviceDb().from("brand_assets").insert({
      workspace_id: workspace.id, brand_id: brand.id, product_id: productId ?? null, kind, storage_path: path, mime: image.mime, width: image.width, height: image.height,
      // A picture of a person is only used in ads once someone confirms they agreed to it
      description: description ?? null, consent: kind !== "person", meta: { uploadedBy: user.id, fileName: file.name.slice(0, 200) },
    }).select("id").single());
    await audit({ workspaceId: workspace.id, actorId: user.id, action: "media.uploaded", targetType: "brand_asset", targetId: row.id, detail: { kind, path } });
    return Response.json({ id: row.id, path, url: await signedUrl(path), mime: image.mime, width: image.width, height: image.height, kind });
  } catch (e) {
    const digest = e && typeof e === "object" && "digest" in e ? String(e.digest) : "";
    if (digest.startsWith("NEXT_REDIRECT")) return Response.json({ error: { message: "Sign in to upload files." } }, { status: 401 });
    const error = plainError(e, "media upload");
    return Response.json({ error }, { status: e instanceof UserError ? 400 : 500 });
  }
}
