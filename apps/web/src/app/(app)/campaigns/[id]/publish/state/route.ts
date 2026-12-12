import { loadPublish } from "@/server/publish/load.ts";

/** The publish screen reads itself again from here while a launch is moving. Access is checked by the loader. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return Response.json(await loadPublish((await params).id), { headers: { "cache-control": "no-store" } });
}
