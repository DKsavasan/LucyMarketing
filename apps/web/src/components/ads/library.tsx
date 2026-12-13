"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { CardsThreeIcon } from "@phosphor-icons/react/dist/ssr/CardsThree";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import type { AspectRatio } from "@marketone/core";
import { Badge, Button, cn, DemoBadge, EmptyState, FrameWords, Input, PLATFORM_NAMES, PlatformMarks, Segmented, Select, type Tone } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { LibraryView } from "@/server/generation/loaders.ts";
import { SimulatedBadge } from "./crowd.tsx";
import { FORMAT_SHAPE, FORMAT_WORDS, plural, stillOf } from "./words.ts";

/** Widths that give every shape about the same area, so no format shouts over another. */
const WIDTH: Record<AspectRatio, string> = { "9:16": "sm:w-[164px]", "4:5": "sm:w-[200px]", "1:1": "sm:w-[216px]", "1.91:1": "sm:w-[288px]", "16:9": "sm:w-[280px]" };
const LABEL_TONE: Record<string, Tone> = { Winner: "good", Best: "good", Learning: "learning", Tiring: "warn", Weak: "bad", Rejected: "bad" };
const LABEL_WORDS: Record<string, string> = { Winner: "Winners", Best: "Best in their group", Fine: "Doing fine", Learning: "Still learning", Tiring: "Getting tired", Weak: "Weak", Rejected: "Rejected by a platform" };
const STATUS_OPTIONS = [{ value: "ready", label: "Ready to approve" }, { value: "approved", label: "Approved" }, { value: "runner_up", label: "Runners-up" }, { value: "declined", label: "Declined" }];
const PLATFORM_OPTIONS = [{ value: "all", label: "Every platform" }, ...Object.entries(PLATFORM_NAMES).map(([value, label]) => ({ value, label }))];
const FORMAT_OPTIONS = [{ value: "all", label: "Every format" }, ...Object.entries(FORMAT_WORDS).map(([value, label]) => ({ value, label }))];
const FILTERS = ["show", "platform", "format", "campaign", "audience", "search"];

/** Every ad this brand has made, standing in rows, with a few filters that live in the address. */
export function Library({ view }: { view: LibraryView }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [busy, start] = useTransition();
  const get = (key: string) => params.get(key) ?? "all", filtered = FILTERS.some((k) => params.has(k)), empty = view.ads.length === 0;
  const go = (change: Record<string, string | null>) => start(() => {
    const next = new URLSearchParams(params);
    if (!("page" in change)) next.delete("page");
    for (const [k, v] of Object.entries(change)) if (!v || v === "all") next.delete(k); else next.set(k, v);
    router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
  });
  const clear = () => { setSearch(""); start(() => router.replace(path)); };
  if (empty && !filtered) return <EmptyState title="No ads yet" action={<Button asChild variant="primary"><Link href={routes.newCampaign}>Start a campaign</Link></Button>}>Say what you want to sell in one sentence. Every ad Lucy makes for you is kept here.</EmptyState>;
  const filter = (key: string, label: string, options: { value: string; label: string }[]) => <Select className={cn("w-auto min-w-[132px] max-w-[240px] max-sm:shrink-0", params.has(key) && "font-[620]")} aria-label={label} value={get(key)} options={options} onChange={(v) => go({ [key]: v })} />;

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h1 className="type-title tabular">{filtered ? `${plural(view.total, "ad")} found` : plural(view.total, "ad")}</h1>
        <Segmented aria-label="Order" value={get("sort") === "best" ? "best" : "newest"} onChange={(v) => go({ sort: v === "best" ? "best" : null })} options={[{ value: "newest", label: "Newest" }, { value: "best", label: "Highest score" }]} />
      </div>
      <div className="scrollbar-none -mx-4 mt-5 flex items-center gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <form className="w-52 shrink-0" onSubmit={(e) => { e.preventDefault(); go({ search: search.trim() || null }); }}>
          <Input aria-label="Search ads" placeholder="Search ads" value={search} before={<MagnifyingGlassIcon className="size-4" />} onChange={(e) => { setSearch(e.target.value); if (!e.target.value && params.has("search")) go({ search: null }); }} />
        </form>
        {filter("show", "Result or status", [{ value: "all", label: "Any result" }, ...view.labels.map((l) => ({ value: l, label: LABEL_WORDS[l] ?? l })), ...STATUS_OPTIONS])}
        {filter("platform", "Platform", PLATFORM_OPTIONS)}
        {filter("format", "Format", FORMAT_OPTIONS)}
        {view.audiences.length > 1 && filter("audience", "Audience", [{ value: "all", label: "Every audience" }, ...view.audiences.map((a) => ({ value: a, label: a }))])}
        {view.campaigns.length > 1 && filter("campaign", "Campaign", [{ value: "all", label: "Every campaign" }, ...[...view.campaigns].sort((a, b) => Number(a.isExample) - Number(b.isExample)).map((c) => ({ value: c.id, label: c.isExample ? `${c.name} (example)` : c.name }))])}
        {filtered && <Button variant="ghost" size="sm" className="shrink-0" onClick={clear}>Clear</Button>}
      </div>

      {empty ? <EmptyState size="section" className="mt-10" title="No ads match" action={<Button onClick={clear}>Show all ads</Button>}>Try another word, or fewer filters.</EmptyState> : (
        <ul aria-busy={busy} className={cn("mt-9 grid grid-cols-2 items-end gap-y-11 transition-opacity duration-140 sm:flex sm:flex-wrap", busy && "opacity-50")}>
          {view.ads.map((ad) => <Item key={ad.id} ad={ad} />)}
        </ul>
      )}

      {view.pages > 1 && (
        <nav aria-label="Pages" className="mt-10 flex items-center justify-between gap-4">
          <span className="type-note tabular text-ink-2">Page {view.page} of {view.pages}</span>
          <span className="flex gap-2">
            <Button size="sm" disabled={view.page <= 1 || busy} onClick={() => go({ page: String(view.page - 1) })}>Previous</Button>
            <Button size="sm" disabled={view.page >= view.pages || busy} onClick={() => go({ page: String(view.page + 1) })}>Next</Button>
          </span>
        </nav>
      )}
    </div>
  );
}

const CHIP = "absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-[600] tabular text-white";
function Item({ ad }: { ad: LibraryView["ads"][number] }) {
  const still = stillOf(ad), aspect = still?.aspect ?? FORMAT_SHAPE[ad.format], film = ad.media.find((m) => m.kind === "video"), cards = ad.media.find((m) => m.kind === "carousel")?.frames.length ?? 0;
  return (
    <li className="group relative">
      <div className="pr-5 sm:pr-7">
        <div className={cn("relative w-full overflow-hidden rounded-media rounded-b-[3px] bg-accent-soft", WIDTH[aspect])} style={{ aspectRatio: aspect.replace(":", " / ") }}>
          {still ? <img src={still.src} alt="" loading="lazy" className="size-full object-cover" /> : <FrameWords aspect={aspect}>{ad.headline}</FrameWords>}
          {film ? <span className={CHIP}><PlayIcon aria-hidden weight="fill" className="size-2.5" />{film.durationSeconds ? `${Math.round(film.durationSeconds)} s` : "Video"}</span> : cards > 1 ? <span className={CHIP}><CardsThreeIcon aria-hidden className="size-3" />{cards}</span> : null}
        </div>
      </div>
      <div className="border-t-2 border-ink pr-5 pt-2.5 sm:pr-7">
        <div className={cn("w-full", WIDTH[aspect])}>
          <Link href={routes.ad(ad.campaignId, ad.id)} className="line-clamp-2 h-[2.8em] font-[600] leading-[1.4] after:absolute after:inset-0 group-hover:underline">{ad.headline}</Link>
          {/* Next to the audience, so a label or a row of platforms can never push it out of sight */}
          <p className="type-note mt-0.5 flex h-5 items-center gap-2 text-ink-2" title={`${ad.groupName}, ${ad.campaignName}`}><span className="min-w-0 truncate">{ad.groupName}</span>{ad.isExample && <DemoBadge className="ml-auto" title="Made up, so you have something to look at. It never ran">Example</DemoBadge>}</p>
          <div className="mt-2 flex h-6 items-center gap-2 overflow-hidden">
            {ad.label ? <span title={ad.label.why} className="relative"><Badge tone={LABEL_TONE[ad.label.name] ?? "neutral"} shape>{ad.label.name}</Badge></span>
              : ad.judge ? <span className="text-sm tabular text-ink-2"><b className="font-[660] text-ink">{ad.judge.score.toFixed(1)}</b> of 5</span> : null}
            {ad.isExample ? null : ad.label ? ad.results?.source === "demo" && <DemoBadge /> : ad.isSimulated && <SimulatedBadge />}
            <span className="ml-auto"><PlatformMarks platforms={ad.platforms} size={16} /></span>
          </div>
        </div>
      </div>
    </li>
  );
}
