"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { Badge, Button, cn, EmptyState, Input, PageHeader, PLATFORM_NAMES, PlatformMarks, Select } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { LibraryView } from "@/server/generation/loaders.ts";
import { FORMAT_SHAPE, FORMAT_WORDS, plural, stillOf } from "./words.ts";

const RATIO = { "9:16": "9 / 16", "4:5": "4 / 5", "1:1": "1 / 1", "1.91:1": "1.91 / 1", "16:9": "16 / 9" } as const;
const STATUS_OPTIONS = [{ value: "all", label: "Any status" }, { value: "ready", label: "Ready to approve" }, { value: "approved", label: "Approved" }, { value: "runner_up", label: "Runners-up" }, { value: "declined", label: "Declined" }];
const PLATFORM_OPTIONS = [{ value: "all", label: "Every platform" }, ...Object.entries(PLATFORM_NAMES).map(([value, label]) => ({ value, label }))];
const FORMAT_OPTIONS = [{ value: "all", label: "Every format" }, ...Object.entries(FORMAT_WORDS).map(([value, label]) => ({ value, label }))];

/** Every ad this brand has made, with a few filters that live in the address. */
export function Library({ view }: { view: LibraryView }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [busy, start] = useTransition();
  const get = (key: string) => params.get(key) ?? "all", filtered = ["status", "platform", "format", "campaign", "search"].some((k) => params.has(k));
  const go = (change: Record<string, string | null>) => start(() => {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [k, v] of Object.entries(change)) if (!v || v === "all") next.delete(k); else next.set(k, v);
    router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
  });

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader title="Ads" description={view.total ? `${plural(view.total, "ad")} ${filtered ? "match" : "made so far"}${filtered && view.total === 1 ? "es" : ""}` : "Every ad you make is kept here."} />
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <form className="w-full sm:w-60" onSubmit={(e) => { e.preventDefault(); go({ search: search.trim() || null }); }}>
          <Input aria-label="Search ads" placeholder="Search ads" value={search} before={<MagnifyingGlassIcon className="size-4" />} onChange={(e) => { setSearch(e.target.value); if (!e.target.value && params.has("search")) go({ search: null }); }} />
        </form>
        <Select className="w-auto min-w-[150px] max-sm:flex-1" aria-label="Status" value={get("status")} options={STATUS_OPTIONS} onChange={(v) => go({ status: v })} />
        <Select className="w-auto min-w-[150px] max-sm:flex-1" aria-label="Platform" value={get("platform")} options={PLATFORM_OPTIONS} onChange={(v) => go({ platform: v })} />
        <Select className="w-auto min-w-[150px] max-sm:flex-1" aria-label="Format" value={get("format")} options={FORMAT_OPTIONS} onChange={(v) => go({ format: v })} />
        {view.campaigns.length > 1 && <Select className="w-auto min-w-[150px] max-w-[260px] max-sm:flex-1" aria-label="Campaign" value={get("campaign")} options={[{ value: "all", label: "Every campaign" }, ...view.campaigns.map((c) => ({ value: c.id, label: c.name }))]} onChange={(v) => go({ campaign: v })} />}
      </div>

      {view.ads.length === 0 ? (
        filtered
          ? <EmptyState size="section" className="mt-10" title="No ads match" action={<Button onClick={() => { setSearch(""); start(() => router.replace(path)); }}>Clear the filters</Button>}>Try another word or fewer filters.</EmptyState>
          : <EmptyState className="mt-6" title="No ads yet" action={<Button asChild variant="primary"><Link href={routes.newCampaign}>Start a campaign</Link></Button>}>Describe a campaign in a sentence and the first ads show up here.</EmptyState>
      ) : (
        <ul aria-busy={busy} className={cn("mt-8 grid grid-cols-2 items-end gap-x-6 gap-y-10 transition-opacity duration-140 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-x-9", busy && "opacity-50")}>
          {view.ads.map((ad) => {
            const still = stillOf(ad);
            return (
              <li key={ad.id} className="min-w-0">
                <Link href={routes.ad(ad.campaignId, ad.id)} className="group block">
                  <span className="relative block overflow-hidden rounded-media rounded-b-[3px] bg-accent-soft" style={{ aspectRatio: RATIO[still?.aspect ?? FORMAT_SHAPE[ad.format]] }}>
                    {still ? <img src={still.src} alt="" loading="lazy" className="size-full object-cover" /> : <span className="absolute inset-0 overflow-hidden p-3 text-sm leading-snug text-accent-ink">{ad.headline}</span>}
                  </span>
                  <span className="mt-2.5 line-clamp-2 block h-[2.9em] font-[580] leading-snug group-hover:underline">{ad.headline}</span>
                </Link>
                <p className="type-note truncate text-ink-2">{ad.campaignName}, {ad.groupName}</p>
                <div className="mt-2 flex h-6 items-center justify-between gap-2">
                  <PlatformMarks platforms={ad.platforms} size={17} />
                  {ad.status === "approved" ? <Badge tone="good" shape>Approved</Badge> : ad.judge && <span className="text-sm tabular text-ink-2"><b className="font-[660] text-ink">{ad.judge.score.toFixed(1)}</b> of 5</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {view.pages > 1 && (
        <nav aria-label="Pages" className="mt-10 flex items-center justify-between gap-4">
          <span className="type-note tabular text-ink-2">Page {view.page} of {view.pages}</span>
          <span className="flex gap-2">
            <Button size="sm" disabled={view.page <= 1 || busy} onClick={() => go({ page: String(view.page - 1) })}>Newer</Button>
            <Button size="sm" disabled={view.page >= view.pages || busy} onClick={() => go({ page: String(view.page + 1) })}>Older</Button>
          </span>
        </nav>
      )}
    </div>
  );
}
