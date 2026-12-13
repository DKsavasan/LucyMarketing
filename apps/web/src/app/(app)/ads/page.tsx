import type { Metadata } from "next";
import { AdFormat, Platform } from "@marketone/core";
import { Library } from "@/components/ads/library.tsx";
import { requireWorkspace } from "@/server/access.ts";
import { loadLibrary, type LibraryFilter } from "@/server/generation/loaders.ts";

export const metadata: Metadata = { title: "Ads" };

const STATUSES = ["ready", "approved", "runner_up", "declined"] as const;

export default async function AdsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireWorkspace();
  const query = await searchParams, one = (key: string) => { const v = query[key]; return typeof v === "string" ? v : undefined; };
  const show = one("show"), status = STATUSES.find((s) => s === show);
  const filter: LibraryFilter = { status: status ?? (show ? "all" : undefined), label: status ? undefined : show, audience: one("audience"), sort: one("sort") === "best" ? "best" : "newest", platform: Platform.safeParse(one("platform")).data, format: AdFormat.safeParse(one("format")).data, campaignId: one("campaign"), search: one("search"), page: Number(one("page")) || 1 };
  return <Library view={await loadLibrary(filter)} />;
}
