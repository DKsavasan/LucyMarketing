"use client";
import type { PlainStatus, Platform } from "@marketone/core";
import { useState, type ReactNode } from "react";
import { AdArt, SAMPLE, type SampleAd } from "./gallery-ads.tsx";
import * as I from "./lib/icons.ts";
import * as U from "./index.ts";

const PLATFORMS: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];
const TODAY = "2026-06-18";
const usd = (v: number) => U.money(v, "USD");

function Block({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className="border-t border-line py-9 first:border-t-0 first:pt-0">
      <h2 className="type-heading mb-5">{title}</h2>
      <div className={wide ? "" : "max-w-[920px]"}>{children}</div>
    </section>
  );
}
const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={U.cn("flex flex-wrap items-center gap-3", className)}>{children}</div>;

/* ---------- Whole screens ---------- */

const series: U.TrendSeries[] = [
  { key: "tiktok", label: "TikTok", platform: "tiktok" }, { key: "meta", label: "Meta", platform: "meta" },
  { key: "reddit", label: "Reddit", platform: "reddit" }, { key: "snapchat", label: "Snapchat", platform: "snapchat" }, { key: "x", label: "X", platform: "x" },
];
const wave = (i: number, base: number, swing: number, seed: number, slope = 0) => Math.max(0, Math.round((base + slope * i + swing * Math.sin(i * 0.9 + seed) + swing * 0.5 * Math.sin(i * 2.1 + seed * 2)) * 10) / 10);
const days = Array.from({ length: 21 }, (_, i) => U.addDays(TODAY, i - 20));
const trend: U.TrendPoint[] = days.map((x, i) => ({
  x, canChange: i > 17,
  values: { tiktok: wave(i, 7, 2.2, 1, 0.55), meta: wave(i, 9, 1.8, 2, 0.16), reddit: i < 4 ? null : wave(i, 4, 1.2, 3, 0.1), snapchat: wave(i, 3.4, 1, 4, 0.02), x: wave(i, 1.6, 0.7, 5) },
}));
const one: U.TrendPoint[] = days.map((x, i) => ({ x, canChange: i > 17, values: { cost: 11.4 - i * 0.26 + Math.sin(i * 1.1) * 0.9 }, previous: { cost: 12.6 - i * 0.08 + Math.cos(i * 0.8) * 0.8 } }));
const hours: U.TrendPoint[] = Array.from({ length: 16 }, (_, i) => ({ x: `${String(i).padStart(2, "0")}:00`, canChange: i > 12, values: { clicks: Math.max(2, Math.round(60 + 55 * Math.sin((i - 5) / 3) + (i % 3) * 8)) } }));

interface PlatformRow { platform: Platform; status: "Best" | "Fine" | "Weak" | "Learning"; spend: number; results: number; ctr: number; cpm: number; trend: (number | null)[]; open?: boolean }
const platformRows: PlatformRow[] = [
  { platform: "tiktok", status: "Best", spend: 412.5, results: 96, ctr: 0.0241, cpm: 5.2, trend: [6.1, 5.8, 5.2, 4.9, 4.4, 4.5, 4.2], open: true },
  { platform: "meta", status: "Fine", spend: 388, results: 61, ctr: 0.0132, cpm: 9.8, trend: [6.8, 6.6, 6.9, 6.4, 6.3, 6.5, 6.4] },
  { platform: "reddit", status: "Fine", spend: 164.2, results: 22, ctr: 0.0078, cpm: 4.1, trend: [8.4, 8.1, 8.2, 7.6, 7.4, 7.7, 7.5] },
  { platform: "snapchat", status: "Learning", spend: 58, results: 5, ctr: 0.0102, cpm: 3.6, trend: [null, null, null, null, 13, 12.1, 11.6], open: true },
  { platform: "x", status: "Weak", spend: 141.75, results: 9, ctr: 0.0049, cpm: 6.7, trend: [11.2, 12.4, 13.1, 14, 14.8, 15.2, 15.7] },
];
const statusTone = { Best: "good", Fine: "neutral", Weak: "warn", Learning: "learning" } as const;

const platformColumns: U.Column<PlatformRow>[] = [
  { key: "platform", header: "Platform", value: (r) => U.PLATFORM_NAMES[r.platform], render: (r) => <U.PlatformMark platform={r.platform} size={22} withName /> },
  { key: "status", header: "How it's doing", align: "left", value: (r) => r.status, render: (r) => <U.Badge tone={statusTone[r.status]} shape={r.status !== "Fine"}>{r.status}</U.Badge> },
  { key: "cost", header: "Cost per sign-up", value: (r) => r.spend / r.results, render: (r) => <b className="font-[640]">{usd(r.spend / r.results)}{r.open && <U.Unsettled />}</b>, firstSort: "asc", help: "Spend divided by sign-ups" },
  { key: "trend", header: "Last 7 days", sortable: false, render: (r) => <U.Sparkline values={r.trend} unsettled={2} /> },
  { key: "results", header: "Sign-ups", value: (r) => r.results },
  { key: "spend", header: "Spend", value: (r) => r.spend, render: (r) => usd(r.spend) },
  { key: "ctr", header: "Clicks per 100 views", value: (r) => r.ctr * 100, render: (r) => (r.ctr * 100).toFixed(1) },
  { key: "cpm", header: "Cost per 1,000 views", value: (r) => r.cpm, render: (r) => usd(r.cpm) },
];

const nav: U.NavSection[] = [
  { items: [
    { href: "/campaigns", label: "Campaigns", icon: <I.MegaphoneIcon />, activeIcon: <I.MegaphoneIcon weight="fill" /> },
    { href: "/results", label: "Results", icon: <I.ChartLineUpIcon />, activeIcon: <I.ChartLineUpIcon weight="fill" />, count: 3 },
    { href: "/brand", label: "Brand", icon: <I.StorefrontIcon />, activeIcon: <I.StorefrontIcon weight="fill" /> },
    { href: "/connections", label: "Ad accounts", icon: <I.PlugsIcon />, activeIcon: <I.PlugsIcon weight="fill" /> },
  ] },
  { label: "Learning", items: [
    { href: "/lessons", label: "What works", icon: <I.BookOpenTextIcon />, activeIcon: <I.BookOpenTextIcon weight="fill" /> },
    { href: "/settings", label: "Settings", icon: <I.SlidersIcon />, activeIcon: <I.SlidersIcon weight="fill" /> },
  ] },
];

function Shell({ path, children }: { path: string; children: ReactNode }) {
  return (
    <U.SidebarShell
      sections={nav}
      currentPath={path}
      brand={(rail) => (rail ? <U.Logo variant="tile" size={34} /> : <span className="flex px-2"><U.Wordmark size={19} /></span>)}
      action={(rail) => (rail ? <U.IconButton label="New campaign" variant="primary" className="w-full"><I.PlusIcon weight="bold" /></U.IconButton> : <U.Button variant="primary" block icon={<I.PlusIcon weight="bold" />}>New campaign</U.Button>)}
      footer={(rail) => (
        <button type="button" className="flex items-center gap-2.5 rounded-control p-1.5 text-left hover:bg-[color-mix(in_oklab,var(--ink)_6%,transparent)]">
          <U.Avatar name="Little Otters" shape="brand" size={32} />
          {!rail && <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-[600]">Little Otters</span><span className="block text-xs text-ink-2">Demo accounts</span></span>}
          {!rail && <I.CaretUpDownIcon className="size-4 text-ink-3" />}
        </button>
      )}
      mobileHeader={<><U.Wordmark size={18} /><span className="ml-auto" /><U.IconButton label="Search"><I.MagnifyingGlassIcon /></U.IconButton><U.Avatar name="Little Otters" shape="brand" size={30} /></>}
      mobileTabs={<U.MobileTabBar currentPath={path} items={[nav[0]!.items[0]!, nav[0]!.items[1]!, nav[0]!.items[2]!, nav[1]!.items[0]!]} action={{ label: "New campaign", icon: <I.PlusIcon weight="bold" />, href: "/new" }} />}
    >
      {children}
    </U.SidebarShell>
  );
}

function ResultsScreen() {
  const [range, setRange] = useState(U.resolvePreset("last_30", TODAY));
  const [compare, setCompare] = useState(false);
  const [scope, setScope] = useState("all");
  const [moved, setMoved] = useState<"open" | "applying" | "applied">("open");
  return (
    <Shell path="/results">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <U.Breadcrumb items={[{ label: "All campaigns", href: "#" }, { label: "Summer swim classes" }]} />
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <U.Segmented aria-label="Platform" value={scope} onChange={setScope} size="sm" options={[{ value: "all", label: "All" }, ...PLATFORMS.map((p) => ({ value: p, label: <U.PlatformMark platform={p} variant="mono" size={15} />, "aria-label": U.PLATFORM_NAMES[p] }))]} />
          <U.DateRangePicker size="sm" align="end" value={range} onChange={setRange} today={TODAY} compare={compare} onCompareChange={setCompare} />
        </div>
      </div>
      <U.Verdict
        tone="good" word="On track" meta={<U.DemoBadge />}
        measures={[
          { label: "Cost per sign-up", value: 6.03, target: 8, format: usd, targetLabel: "Your target" },
          { label: "Spent so far", value: 1164.45, target: 1800, expected: 1210, format: usd, targetLabel: "Expected by today", kind: "toward" },
        ]}
      >
        You got 193 sign-ups at $6.03 each, under your $8 target.
      </U.Verdict>

      <h2 className="type-heading mb-4 mt-12">Do this now</h2>
      <div className="grid gap-3 xl:grid-cols-[1.25fr_1fr]">
        <U.ActionCard
          lead move={{ from: "x", to: "tiktok", amount: "$15 a day" }} title="Move $15 a day from X to TikTok, where sign-ups cost a quarter as much"
          why="X has spent $142 for 9 sign-ups. The same money on TikTok has been bringing in about 33." stake={{ amount: "+24", label: "sign-ups a month" }}
          evidence={[{ label: "TikTok, per sign-up", value: "$4.30" }, { label: "X, per sign-up", value: "$15.75" }, { label: "X minimum", value: "$1 a day" }]}
          actionLabel="Move $15 a day" onApply={() => setMoved("applied")} onDismiss={() => {}} state={moved} appliedText="Moved $15 a day from X to TikTok" onUndo={() => setMoved("open")}
        />
        <div className="grid gap-3">
          <U.ActionCard platform="meta" title="Pause “Splash zone” on Meta" why="It costs $14.20 per sign-up, twice the rest of its group." actionLabel="Pause this ad" onApply={() => {}} onDismiss={() => {}} />
          <U.ActionCard tone="warn" title="Make 2 fresh versions of “First length”" why="People have seen it 4.1 times and clicks are falling." actionLabel="Make 2 versions" onApply={() => {}} onDismiss={() => {}} />
        </div>
      </div>

      <h2 className="type-heading mb-4 mt-12">Platforms side by side</h2>
      <U.DataTable label="Results by platform" columns={platformColumns} rows={platformRows} rowKey={(r) => r.platform} defaultSort={{ key: "cost", dir: "asc" }} onRowClick={() => {}} defaultHiddenColumns={["cpm"]} totals={{ platform: "All platforms", cost: "$6.03", results: "193", spend: usd(1164.45), ctr: "1.4" }} />
      <p className="type-note mt-3 text-ink-2">Meta updated 12 minutes ago. The last 3 days can still change.</p>

      <h2 className="type-heading mb-4 mt-12">Sign-ups by day</h2>
      <U.TrendChart data={trend} series={series} label="Sign-ups by day and platform" />
    </Shell>
  );
}

const reviewAds: { ad: SampleAd; platform: Platform; placement?: "feed" | "story"; aspect: "9:16" | "4:5" | "1:1" | "1.91:1"; body: string; score: number; state: string }[] = [
  { ad: "swim", platform: "tiktok", aspect: "9:16", body: "She would not put her face in. Six weeks later she swam a length.", score: 84, state: "Top pick" },
  { ad: "swim", platform: "meta", placement: "feed", aspect: "4:5", body: "Four children to a teacher, warm water, and the same teacher every week.", score: 79, state: "Good" },
  { ad: "swim", platform: "snapchat", aspect: "9:16", body: "Small groups, warm pool", score: 71, state: "Good" },
  { ad: "swim", platform: "reddit", aspect: "1.91:1", body: "Our pool is 32 degrees and there are never more than four in a group.", score: 66, state: "Good" },
];

function ReviewScreen() {
  return (
    <Shell path="/campaigns">
      <U.PageHeader
        breadcrumb={<U.Breadcrumb items={[{ label: "Campaigns", href: "#" }, { label: "Summer swim classes", href: "#" }, { label: "Review" }]} />}
        title="Four ads for parents of nervous swimmers" meta={<U.Badge tone="accent">Group 1 of 2</U.Badge>}
        description="Every ad answers the worry that came up most: “he cries when water gets in his eyes.”"
        secondary={<U.Button variant="quiet" icon={<I.ArrowCounterClockwiseIcon />}>Make new ones</U.Button>}
      />
      <div className="mt-8 grid grid-cols-2 items-start gap-x-5 gap-y-9 md:grid-cols-3 xl:grid-cols-4">
        {reviewAds.map((a) => (
          <div key={a.platform} className="min-w-0">
            <U.PlatformFrame platform={a.platform} placement={a.placement} aspect={a.aspect} brandName="Little Otters" brandColor="#0f5f93" headline="Swimming before summer" body={a.body} button="See free times" displayUrl="littleotters.example"><AdArt ad={a.ad} aspect={a.aspect} /></U.PlatformFrame>
            <div className="mt-3.5 flex items-start justify-between gap-2">
              <div className="min-w-0"><p className="font-[600]">{U.PLATFORM_NAMES[a.platform]}</p><p className="type-note text-ink-2">{a.state}</p></div>
              <p className="type-figure text-[22px]">{a.score}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="min-h-8 flex-1" />
      <U.StickyActionBar secondary={<U.Button variant="ghost">Save for later</U.Button>} action={<U.Button variant="primary" size="lg">Publish to 4 platforms</U.Button>}>
          <p className="font-[620]">$60 a day for 14 days</p>
          <p className="type-note text-ink-2">Nothing is charged: these are demo accounts</p>
        </U.StickyActionBar>
    </Shell>
  );
}

function MakingScreen() {
  return (
    <Shell path="/campaigns">
      <div className="max-w-[860px]">
        <U.PageHeader title="Making your ads" description="About two minutes left. You can leave this page; we'll tell you when they're ready." />
        <U.Lineup
          className="mt-12" height={300} label="Ads being made"
          frames={[
            { aspect: "9:16", element: <AdArt ad="swim" aspect="9:16" />, caption: "TikTok, ready" },
            { aspect: "4:5", element: <AdArt ad="swim" aspect="4:5" />, caption: "Instagram, ready" },
            { aspect: "1:1", progress: 0.64, caption: "Facebook, adding words" },
            { aspect: "1.91:1", progress: 0.28, caption: "Reddit, drawing" },
            { aspect: "16:9", caption: "X, next" },
          ]}
        />
        <U.ProgressLine className="mt-12 max-w-md" value={0.48} label="Ads ready" note="2 of 5 ready. Checking every claim against your website." />
      </div>
    </Shell>
  );
}

function SignInScreen() {
  return (
    <div className="grid min-h-dvh bg-ground lg:grid-cols-[1.35fr_1fr]">
      <div className="flex flex-col justify-between gap-12 bg-chrome px-6 py-7 sm:px-12 sm:py-10">
        <U.Wordmark size={24} />
        <div>
          <U.Lineup height={330} minHeight={84} frames={[{ aspect: "9:16", element: <AdArt ad="loaf" aspect="9:16" /> }, { aspect: "4:5", element: <AdArt ad="vet" /> }, { aspect: "1:1", element: <AdArt ad="fern" aspect="1:1" /> }, { aspect: "1.91:1", element: <AdArt ad="payroll" aspect="1.91:1" /> }]} />
          <h1 className="type-display mt-10 max-sm:text-[1.8rem]">One sentence in.<br />Five platforms out.</h1>
          <p className="mt-4 max-w-[46ch] text-lg text-ink-2">Describe what you want to sell. Lucy reads your website, makes the ads and publishes them to Meta, TikTok, Snapchat, Reddit and X.</p>
        </div>
        <U.PlatformMarks platforms={PLATFORMS} size={26} />
      </div>
      <div className="flex items-center px-6 py-12 sm:px-12">
        <form className="flex w-full max-w-[380px] flex-col gap-5">
          <h2 className="type-title">Sign in</h2>
          <U.Field label="Work email" hint="We send a link. There is no password to remember."><U.Input type="email" size="lg" placeholder="you@yourbusiness.com" /></U.Field>
          <U.Button variant="primary" size="lg" block>Email me a link</U.Button>
          <p className="type-note text-ink-2">New here? The same link makes your account.</p>
        </form>
      </div>
    </div>
  );
}

/* ---------- Component sheets ---------- */

function Foundations() {
  const swatches = ["ground", "surface", "sunken", "chrome", "line", "line-strong", "edge", "ink-3", "ink-2", "ink", "accent", "accent-ink", "accent-soft", "accent-line", "good", "warn", "bad", "meta", "tiktok", "snapchat", "reddit", "x"];
  return (
    <>
      <Block title="Name and mark">
        <div className="flex flex-wrap items-end gap-10"><U.Wordmark size={52} /><U.Wordmark size={24} /><U.Logo size={40} /><U.Logo variant="tile" size={56} /><U.Logo variant="tile" size={28} /><U.Logo variant="tile" size={18} /></div>
      </Block>
      <Block title="Type">
        <div className="flex flex-col gap-5">
          <p className="type-display">42 sign-ups at $6.10</p>
          <p className="type-verdict">You got 42 sign-ups at $6.10 each, under your $8 target.</p>
          <p className="type-title">Who should see this?</p>
          <p className="type-heading">Parents of nervous swimmers</p>
          <p className="type-subheading">Four children to a teacher</p>
          <p className="type-body max-w-reading">We read 14 pages of your website and found 23 facts you can use in ads. Two of them look out of date, so check them before you continue.</p>
          <p className="type-label">Daily budget</p>
          <p className="type-note">Saved two minutes ago</p>
          <p className="type-dense">1,284 impressions 2.41% $5.20 0123456789 / 1111111111 tabular</p>
        </div>
      </Block>
      <Block title="Colour">
        <ul className="grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-6 lg:grid-cols-8">
          {swatches.map((s) => <li key={s} className="type-dense text-ink-2"><span className="mb-1.5 block h-14 rounded-media rounded-b-[3px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_12%,transparent)]" style={{ background: `var(--${s})` }} />{s}</li>)}
        </ul>
      </Block>
    </>
  );
}

function Controls() {
  const [busy, setBusy] = useState(true);
  const [money, setMoney] = useState<number | null>(60);
  const [pick, setPick] = useState<string | null>("signups");
  const [many, setMany] = useState<string[]>(["tiktok", "meta"]);
  const [on, setOn] = useState(true);
  const [check, setCheck] = useState(true);
  const [tone, setTone] = useState<string>("warm");
  const [place, setPlace] = useState<string | null>("Leeds");
  const [places, setPlaces] = useState<string[]>(["Leeds", "Bradford"]);
  const [days2, setDays] = useState(14);
  const [ages, setAges] = useState<[number, number]>([28, 44]);
  const [tab, setTab] = useState("ads");
  const [seg, setSeg] = useState("day");
  const [headline, setHeadline] = useState("Swimming before summer");
  const cities = ["Leeds", "Bradford", "York", "Harrogate", "Wakefield", "Huddersfield"].map((v) => ({ value: v, label: v, description: v === "Harrogate" ? "Too small to target on Snapchat" : undefined }));
  return (
    <>
      <Block title="Buttons">
        <div className="flex flex-col gap-4">
          <Row><U.Button variant="primary">Publish to 3 platforms</U.Button><U.Button>Save for later</U.Button><U.Button variant="ghost">Not now</U.Button><U.Button variant="danger">Pause this ad</U.Button></Row>
          <Row><U.Button variant="primary" loading={busy} onClick={() => setBusy(true)}>Publish to 3 platforms</U.Button><U.Button loading>Save for later</U.Button><U.Button variant="primary" disabled>Publish to 3 platforms</U.Button><U.Button disabled>Save for later</U.Button><U.Button variant="ghost" disabled>Not now</U.Button></Row>
          <Row><U.Button size="lg" variant="primary">Make my ads</U.Button><U.Button size="lg" icon={<I.ArrowCounterClockwiseIcon />}>Start again</U.Button><U.Button size="sm" variant="primary">Apply</U.Button><U.Button size="sm" icon={<I.PlusIcon weight="bold" />}>Add a group</U.Button></Row>
          <Row><U.IconButton label="Edit"><I.PencilSimpleIcon /></U.IconButton><U.IconButton label="Copy" variant="quiet"><I.CopyIcon /></U.IconButton><U.IconButton label="Add" variant="primary"><I.PlusIcon weight="bold" /></U.IconButton><U.IconButton label="More" size="sm"><I.DotsThreeIcon weight="bold" /></U.IconButton></Row>
        </div>
      </Block>
      <Block title="Typing">
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          <U.Field label="Your website" hint="We read it once and you can correct anything."><U.Input placeholder="yourbusiness.com" before={<I.MagnifyingGlassIcon />} /></U.Field>
          <U.Field label="Landing page" error="We couldn't open this page. Check the address, or try again in a minute."><U.Input defaultValue="littleotters.example/summr" /></U.Field>
          <U.Field label="Daily budget" aside="Meta needs at least $5"><U.MoneyInput value={money} onChange={setMoney} currency="USD" per="a day" /></U.Field>
          <U.Field label="Offer" optional><U.Input disabled defaultValue="First class free" /></U.Field>
          <U.Field label="What do you want to advertise?" className="sm:col-span-2"><U.Textarea rows={3} placeholder="For example: fill our Saturday swim classes before July" footer={<><U.Button size="sm" variant="ghost" icon={<I.ImageSquareIcon />}>Add photos</U.Button><U.Button size="sm" variant="primary" className="ml-auto">Plan it</U.Button></>} /></U.Field>
          <U.Field label="Voice"><U.Select value={tone} onChange={setTone} options={[{ value: "warm", label: "Warm and plain" }, { value: "dry", label: "Dry and short", description: "Fewer words, no exclamation marks" }, { value: "bold", label: "Loud" }]} /></U.Field>
          <U.Field label="City"><U.Combobox options={cities} value={place} onChange={setPlace} searchPlaceholder="Type a city" /></U.Field>
          <U.Field label="Places to show ads" className="sm:col-span-2"><U.Combobox multiple options={cities} value={places} onChange={setPlaces} onCreate={() => {}} /></U.Field>
        </div>
      </Block>
      <Block title="Choosing">
        <div className="grid items-start gap-8 lg:grid-cols-2">
          <U.ChoiceCards aria-label="Goal" value={pick} onChange={setPick} options={[{ value: "signups", title: "Get sign-ups", reason: "People leave their details and you call them back.", tag: "Suggested" }, { value: "sales", title: "Sell online", reason: "Needs a shop with a checkout on your site." }, { value: "visits", title: "Bring people to the website", reason: "The cheapest clicks, with no promise they buy." }, { value: "app", title: "Get app installs", reason: "Add your app's store link first.", disabled: true }]} />
          <U.ChoiceCards aria-label="Platforms" multiple value={many} onChange={setMany} options={PLATFORMS.map((p) => ({ value: p, title: U.PLATFORM_NAMES[p], icon: <U.PlatformMark platform={p} size={20} decorative />, aside: { meta: "from $5", tiktok: "from $20", snapchat: "from $5", reddit: "from $5", x: "from $1" }[p], disabled: p === "x" }))} />
        </div>
        <div className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
          <div className="flex flex-col gap-3.5">
            <U.Checkbox checked={check} onChange={setCheck} label="Use photos from our website" hint="We found 31 you could use" />
            <U.Checkbox checked={false} onChange={() => {}} label="Include prices in ads" />
            <U.Checkbox checked="indeterminate" onChange={() => {}} label="All placements" />
            <U.Checkbox checked disabled onChange={() => {}} label="Follow each platform's rules" />
          </div>
          <div className="flex flex-col gap-4">
            <U.Switch checked={on} onChange={setOn} label="Let Lucy move money between platforms" hint="Never more than $20 a day, always with an undo" side="end" />
            <U.Switch checked={false} onChange={() => {}} label="Email me a weekly summary" side="end" />
            <U.Switch checked disabled onChange={() => {}} label="Demo accounts" side="end" />
          </div>
          <U.Field label="How long"><U.Slider min={3} max={30} value={days2} onChange={setDays} showValue format={(v) => `${v} days`} marks={[{ value: 3, label: "3" }, { value: 14, label: "14" }, { value: 30, label: "30 days" }]} aria-label="How long" /></U.Field>
          <U.Field label="Ages"><U.RangeSlider min={18} max={65} value={ages} onChange={setAges} showValue marks={[{ value: 18, label: "18" }, { value: 65, label: "65 and over" }]} aria-label="Ages" /></U.Field>
        </div>
      </Block>
      <Block title="Switching views">
        <Row className="mb-6"><U.Segmented aria-label="Step" value={seg} onChange={setSeg} options={[{ value: "hour", label: "By hour" }, { value: "day", label: "By day" }, { value: "week", label: "By week", disabled: true }]} /><U.Segmented aria-label="Step" size="sm" value={seg} onChange={setSeg} options={[{ value: "hour", label: "Hour" }, { value: "day", label: "Day" }]} /></Row>
        <U.Tabs value={tab} onChange={setTab} aria-label="Campaign" items={[{ value: "ads", label: "Ads", count: 12, content: <p className="text-ink-2">Twelve ads in two groups.</p> }, { value: "people", label: "People", count: 2, content: <p>Two groups.</p> }, { value: "money", label: "Money", content: <p>$60 a day.</p> }, { value: "history", label: "History", disabled: true }]} />
      </Block>
      <Block title="Editing in place">
        <div className="flex max-w-lg flex-col gap-4">
          <U.EditableText label="Headline" value={headline} onSave={setHeadline} className="type-title" softLimit={27} required />
          <U.EditableText label="Text" multiline value="Four children to a teacher, warm water, and the same teacher every week." onSave={() => { throw new Error("That was not saved. Your connection dropped."); }} />
          <U.EditableText label="Offer" value="" placeholder="Add an offer" onSave={() => {}} className="text-ink-2" />
        </div>
      </Block>
    </>
  );
}

function Feedback() {
  const statuses: PlainStatus[] = ["created", "submitted", "in_review", "learning", "live", "paused", "rejected", "ended", "error"];
  return (
    <>
      <Block title="Status">
        <Row className="gap-x-7 gap-y-4">{statuses.map((s) => <U.StatusMark key={s} status={s} />)}</Row>
        <Row className="mt-6"><U.StatusMark status="rejected" detail="Text covers too much of the picture" /></Row>
        <Row className="mt-6 gap-2"><U.Badge tone="good" shape>Winner</U.Badge><U.Badge tone="warn" shape>Tiring</U.Badge><U.Badge tone="bad" shape>Rejected</U.Badge><U.Badge tone="learning" shape>Learning</U.Badge><U.Badge>Draft</U.Badge><U.Badge tone="accent">New</U.Badge><U.DemoBadge /></Row>
        <Row className="mt-6 gap-6">{PLATFORMS.map((p) => <U.PlatformMark key={p} platform={p} size={28} withName />)}</Row>
        <Row className="mt-4 gap-6 text-ink-2">{PLATFORMS.map((p) => <U.PlatformMark key={p} platform={p} size={20} variant="mono" />)}</Row>
      </Block>
      <Block title="Waiting">
        <div className="grid gap-10 sm:grid-cols-2">
          <div className="flex flex-col gap-6"><U.ProgressLine value={0.62} label="Reading your website" note="Reading page 9 of 14" /><U.ProgressLine label="Connecting" note="Waiting for TikTok" /></div>
          <div className="flex gap-3"><U.Skeleton className="size-10 rounded-full" /><U.Skeleton lines={3} className="flex-1 pt-1" /></div>
        </div>
      </Block>
      <Block title="People and facts">
        <div className="grid gap-10 sm:grid-cols-2">
          <U.KeyValue items={[{ label: "Goal", value: "Sign-ups" }, { label: "Runs", value: "18 June to 1 July", hint: "14 days" }, { label: "Target", value: "Under $8 each" }]} />
          <div className="flex flex-col gap-6"><U.KeyValue layout="columns" items={[{ label: "Ads", value: 12 }, { label: "Groups", value: 2 }, { label: "A day", value: "$60" }]} /><Row><U.Avatar name="Maya Osei" /><U.Avatar name="Tom Lindqvist" size={40} /><U.Avatar name="Harbour Loaf" shape="brand" size={40} /></Row></div>
        </div>
      </Block>
    </>
  );
}

function Overlays({ force }: { force?: string }) {
  const [open, setOpen] = useState(force ?? "");
  const [range, setRange] = useState<U.DateRangeValue>({ preset: null, from: "2026-06-03", to: "2026-06-12" });
  const [cmp, setCmp] = useState(true);
  const is = (k: string) => ({ open: open === k, onOpenChange: (o: boolean) => setOpen(o ? k : "") });
  return (
    <Block title="Opening things">
      <Row>
        <U.Dialog {...is("dialog")} trigger={<U.Button>Ask first</U.Button>} title="Pause all four ads?" description="They stop within a few minutes. You keep the results, and you can start them again." footer={<><U.Button onClick={() => setOpen("")}>Keep them running</U.Button><U.Button variant="primary" onClick={() => setOpen("")}>Pause 4 ads</U.Button></>} />
        <U.Sheet {...is("sheet")} trigger={<U.Button>How was this made?</U.Button>} title="How was this made?" description="“First length”, TikTok" footer={<U.Button variant="primary">Make 2 more like it</U.Button>}><Recipe /></U.Sheet>
        <U.Popover trigger={<U.Button>Why this platform?</U.Button>}><p>Parents aged 28 to 44 in Leeds cost about half as much to reach on TikTok this month.</p></U.Popover>
        <U.Menu trigger={<U.IconButton label="More" variant="quiet"><I.DotsThreeIcon weight="bold" /></U.IconButton>} items={[{ type: "heading", label: "This ad" }, { label: "Edit the words", icon: <I.PencilSimpleIcon />, shortcut: "E" }, { label: "Make a copy", icon: <I.CopyIcon /> }, { type: "separator" }, { label: "Pause", icon: <I.MinusIcon />, danger: true }]} />
        <U.Tooltip content="Spend divided by sign-ups"><U.Button variant="ghost" icon={<I.InfoIcon />}>Cost per sign-up</U.Button></U.Tooltip>
        <U.DateRangePicker value={range} onChange={setRange} today={TODAY} compare={cmp} onCompareChange={setCmp} />
        <U.Button onClick={() => setOpen("command")}>Search</U.Button>
        <U.Button onClick={() => { U.toast.good("Published to 3 platforms", { description: "Meta usually reviews within a day." }); U.toast.show("Moved $15 a day to TikTok", { action: { label: "Undo", onClick: () => {} } }); U.toast.bad("Reddit didn't answer", { description: "We'll try again in a minute." }); }}>Show notices</U.Button>
      </Row>
      <U.CommandMenu {...is("command")} groups={[{ heading: "Campaigns", items: [{ id: "1", label: "Summer swim classes", hint: "Live", icon: <I.MegaphoneIcon />, onSelect: () => {} }, { id: "2", label: "Baby and parent splash", hint: "Draft", icon: <I.MegaphoneIcon />, onSelect: () => {} }] }, { heading: "Do", items: [{ id: "3", label: "New campaign", shortcut: "N", icon: <I.PlusIcon />, onSelect: () => {} }, { id: "4", label: "Connect an ad account", icon: <I.PlugsIcon />, onSelect: () => {} }] }]} />
      <U.Toaster />
    </Block>
  );
}

const SENTENCES = ["Sell 40 more loaves", "Get 60 parents to book a first swimming lesson in June", "Get 60 parents near Leeds to book a first swimming lesson before the summer holidays, for $40 a day", "WWW. Weatherproof Wellingtons, December: MAMMOTH SAVINGS"];
const WORD_LOOKS = ["bg-accent text-on-accent", "bg-accent-line text-ink", "bg-accent-soft text-accent-ink", "bg-ink text-ground", "bg-accent text-on-accent"];

function Direction() {
  const [live, setLive] = useState(2), [split, setSplit] = useState<U.BudgetSegment[]>([
    { id: "tiktok", label: "TikTok", platform: "tiktok", amount: 450, min: 100 }, { id: "meta", label: "Meta", platform: "meta", amount: 380, min: 50 }, { id: "reddit", label: "Reddit", platform: "reddit", amount: 210, min: 50 }, { id: "snapchat", label: "Snapchat", platform: "snapchat", amount: 120, min: 50 }, { id: "x", label: "X", platform: "x", amount: 60, min: 20 },
  ]);
  const ads: SampleAd[] = ["cycle", "loaf", "vet", "payroll", "fern"];
  return (
    <>
      {SENTENCES.map((text, n) => (
        <Block key={text} wide title={["Frame words: short", "Frame words: normal", "Frame words: long", "Frame words: wide letters"][n]!}>
          <p className={U.cn("mb-8 max-w-[26ch]", U.sentenceType(text))}>{text}</p>
          <U.Lineup height={300} minHeight={170} frames={U.LINEUP_ORDER.map((aspect, i) => ({ id: aspect, aspect, element: <U.FrameWords aspect={aspect} className={WORD_LOOKS[i]}>{text}</U.FrameWords> }))} />
        </Block>
      ))}
      <Block wide title="Lineup: progress on the line, with the idea in the frame">
        <U.Lineup height={300} minHeight={170} label="Making your ads" frames={U.LINEUP_ORDER.map((aspect, i) => ({ id: aspect, aspect, caption: ["Ready", "Painting", "Writing", "Waiting", "Waiting"][i], ...(i === 0 ? { element: <AdArt ad="cycle" aspect="9:16" /> } : i < 3 ? { element: <U.FrameWords aspect={aspect}>{["", "Baked at four. Gone by noon.", "Payday without the panic"][i]!}</U.FrameWords>, line: { share: i === 1 ? 0.7 : 0.25 } } : i === 3 ? { state: "working" as const, line: { share: 0.1 } } : {}) }))} />
      </Block>
      <Block wide title="Lineup: waiting, then live">
        <U.Lineup height={260} minHeight={120} label="Publishing" className="lg:[&_[data-baseline]]:-right-10" frames={PLATFORMS.map((p, i) => ({ id: p, aspect: U.LINEUP_ORDER[i]!, element: <AdArt ad={ads[i]!} aspect={U.LINEUP_ORDER[i]!} />, caption: <U.PlatformMark platform={p} size={16} />, dim: i >= live, line: i < live ? { share: 1, color: U.platformColor(p) } : undefined }))} />
        <Row className="mt-5"><U.Button size="sm" onClick={() => setLive((live + 1) % 6)}>{live === 5 ? "Start again" : "One more live"}</U.Button></Row>
      </Block>
      <Block wide title="Budget bar, large"><U.BudgetBar size="lg" label="Budget by platform" currency="USD" step={10} segments={split} onChange={setSplit} /></Block>
    </>
  );
}

function Lineups() {
  return (
    <>
      <Block title="Lineup: loading"><U.Lineup mode="loading" height={240} label="Getting your ads ready" className="max-w-[860px]" /></Block>
      <Block title="Lineup: real ads, with one still going and one that failed">
        <U.Lineup height={240} frames={[{ aspect: "9:16", element: <AdArt ad="cycle" aspect="9:16" />, caption: "TikTok" }, { aspect: "4:5", element: <AdArt ad="loaf" />, caption: "Instagram" }, { aspect: "1:1", element: <AdArt ad="vet" aspect="1:1" />, caption: "Facebook" }, { aspect: "1.91:1", progress: 0.7, caption: "Reddit, 70%" }, { aspect: "16:9", state: "failed", caption: "X, try again" }]} />
      </Block>
      <Block title="Picking one">
        <U.Lineup height={150} frames={(["swim", "fern", "payroll", "loaf"] as SampleAd[]).map((ad, i) => ({ aspect: (["4:5", "1:1", "1.91:1", "9:16"] as const)[i]!, element: <AdArt ad={ad} aspect={(["4:5", "1:1", "1.91:1", "9:16"] as const)[i]!} />, alt: SAMPLE[ad].headline, onSelect: () => {}, selected: i === 1 }))} />
      </Block>
      <Block title="Nothing here yet"><U.EmptyState title="Your ads will stand here" action={<U.Button variant="primary">Describe a campaign</U.Button>} secondary={<U.Button variant="ghost">See an example</U.Button>}>Say what you want to sell in one sentence. The first ads take about three minutes.</U.EmptyState></Block>
      <Block title="Something went wrong"><U.ErrorState title="One ad didn't come out right" reference="MK-4821" action={<U.Button variant="primary">Make it again</U.Button>}>The square one had garbled letters, so we left it out. The other four are fine and you can publish them now.</U.ErrorState></Block>
      <Block title="Small, inside a section"><U.EmptyState size="section" title="No results yet">Numbers arrive about an hour after the first ad goes live.</U.EmptyState></Block>
    </>
  );
}

function Frames() {
  const list = [
    { platform: "tiktok" as const, aspect: "9:16" as const, ad: "cycle" as const, brand: "Pedal & Pine", body: "We collect your bike from work and bring it back the same week.", button: "Book a service", headline: "Full service, £65" },
    { platform: "meta" as const, aspect: "4:5" as const, ad: "loaf" as const, brand: "Harbour Loaf", body: "Forty loaves a day and not one more. Order by six, collect from seven.", button: "Reserve a loaf", headline: "Sourdough, £4.20" },
    { platform: "meta" as const, placement: "story" as const, aspect: "9:16" as const, ad: "vet" as const, brand: "Elm Street Vets", body: "", button: "Book the quiet hour", headline: "" },
    { platform: "snapchat" as const, aspect: "9:16" as const, ad: "fern" as const, brand: "Second Fern", body: "Delivered potted", button: "Pick a plant", headline: "Plants that forgive you" },
    { platform: "reddit" as const, aspect: "1.91:1" as const, ad: "payroll" as const, brand: "Tallyhand", body: "", button: "Try it free", headline: "We timed 40 small teams running payroll. The middle one took 11 minutes.", url: "tallyhand.example" },
    { platform: "x" as const, aspect: "1.91:1" as const, ad: "payroll" as const, brand: "Tallyhand", body: "Payroll day used to eat our Friday. Now it fits between two coffees.", button: "Try it free", headline: "Free for teams under ten", url: "tallyhand.example" },
  ];
  const draw = (width: number | string, frame?: "phone" | "post") => list.map((a, i) => (
    <U.PlatformFrame key={i} width={width} frame={frame} platform={a.platform} placement={a.placement} aspect={a.aspect} brandName={a.brand} brandColor={SAMPLE[a.ad].color === "#d9e8c8" ? "#2f6b3f" : SAMPLE[a.ad].color === "#f2c14e" ? "#8a4316" : SAMPLE[a.ad].color} body={a.body} headline={a.headline} button={a.button} displayUrl={a.url}><AdArt ad={a.ad} aspect={a.aspect} /></U.PlatformFrame>
  ));
  return (
    <>
      <Block wide title="On a phone, 270 pixels wide"><div className="flex flex-wrap items-start gap-6">{draw(270)}</div></Block>
      <Block wide title="On a phone, 180 pixels wide"><div className="flex flex-wrap items-start gap-5">{draw(180)}</div></Block>
      <Block wide title="Only the ad, 360 pixels wide"><div className="flex flex-wrap items-start gap-6">{draw(340, "post")}</div></Block>
      <Block title="Words only">
        <div className="flex flex-wrap items-start gap-6">
          <U.PlatformFrame frame="post" width={340} platform="reddit" brandName="Tallyhand" brandColor="#5b3df5" headline="What payroll software won't tell you about the 14th of the month" body="Most banks close their same-day window at 3:30. If you run payroll at 4, your team waits until Monday. We built around that." button="Read how" displayUrl="tallyhand.example" />
          <U.PlatformFrame frame="post" width={340} platform="x" brandName="Harbour Loaf" brandColor="#8a4316" body={"Forty loaves a day.\nWe don't make forty-one."} button="Reserve" displayUrl="harbourloaf.example" />
        </div>
      </Block>
    </>
  );
}

const publishRows: U.TimelineRow[] = [
  { platform: "tiktok", status: "live", steps: [{ label: "Created", state: "done", time: "14:02" }, { label: "Sent", state: "done", time: "14:02" }, { label: "Reviewed", state: "done", time: "14:31" }, { label: "Live", state: "done", time: "14:31" }] },
  { platform: "meta", status: "in_review", steps: [{ label: "Created", state: "done", time: "14:02" }, { label: "Sent", state: "done", time: "14:03" }, { label: "In review", state: "active", time: "Usually under a day" }, { label: "Live", state: "waiting" }] },
  { platform: "reddit", status: "rejected", steps: [{ label: "Created", state: "done", time: "14:02" }, { label: "Sent", state: "done", time: "14:03" }, { label: "Rejected", state: "failed", time: "14:40" }, { label: "Live", state: "waiting" }], message: <><b>Reddit wants a price you can check.</b> We made a version that says “from £9 a class” and links to your price page.</>, action: <U.Button size="sm" variant="primary">Use the new version</U.Button> },
  { platform: "x", status: "submitted", steps: [{ label: "Created", state: "done", time: "14:02" }, { label: "Sending", state: "active" }, { label: "In review", state: "waiting" }, { label: "Live", state: "waiting" }] },
];

function Recipe() {
  return (
    <U.RecipeTrail
      steps={[
        { kind: "facts", items: [{ text: "Never more than four children in a group", detail: "littleotters.example/classes", href: "#" }, { text: "The pool is kept at 32 degrees", detail: "littleotters.example/pool", href: "#" }] },
        { kind: "phrases", items: [{ text: "“he cries when water gets in his eyes”", detail: "From 11 reviews of swim schools in Leeds" }] },
        { kind: "references", items: [{ text: "Start on the worry, show the change in one cut", detail: "From 3 ads for children's classes" }] },
        { kind: "framework", items: [{ text: "Before, after, how", detail: "Won 4 of the last 6 times for this brand" }] },
        { kind: "prompt", items: [], note: "A child at the pool edge, seen from the water, morning light, space for words at the top.", full: "Subject: a girl of about five sitting on the edge of an indoor pool, goggles pushed up. Scene: a small teaching pool with pale tiles.\nLight: low morning sun through high windows.\nLeave the top third empty for a headline." },
        { kind: "scores", badge: <U.DemoBadge>Simulated</U.DemoBadge>, items: [{ text: "Stops the thumb", value: "8.4" }, { text: "Sounds like us", value: "9.1" }, { text: "Twins who would click", value: "31 of 100" }] },
        { kind: "results", badge: <U.DemoBadge />, items: [{ text: "Sign-ups", value: "38" }, { text: "Cost per sign-up", detail: "The group's average is $6.10", value: "$4.30" }] },
      ]}
    />
  );
}

function Results() {
  const [split, setSplit] = useState<U.BudgetSegment[]>([{ id: "tiktok", label: "TikTok", platform: "tiktok", amount: 24, min: 20 }, { id: "meta", label: "Meta", platform: "meta", amount: 19, min: 5 }, { id: "reddit", label: "Reddit", platform: "reddit", amount: 9, min: 5 }, { id: "snapchat", label: "Snapchat", platform: "snapchat", amount: 5, min: 5 }, { id: "x", label: "X", platform: "x", amount: 3, min: 1 }]);
  const [groups, setGroups] = useState<U.BudgetSegment[]>([{ id: "a", label: "Parents of nervous swimmers", amount: 36 }, { id: "b", label: "Grandparents who pay", amount: 15 }, { id: "c", label: "Test: new to Leeds", amount: 9 }]);
  return (
    <>
      <Block title="Budget">
        <div className="flex flex-col gap-9"><U.BudgetBar label="Budget by group" currency="USD" segments={groups} onChange={setGroups} /><U.BudgetBar label="Budget by platform" currency="USD" segments={split} onChange={setSplit} /><U.BudgetBar size="sm" label="Budget by platform" currency="USD" segments={split} /></div>
      </Block>
      <Block title="Verdicts">
        <div className="flex flex-col gap-12">
          <U.Verdict as="h2" tone="warn" word="Costs too much" measures={[{ label: "Cost per order", value: 23.4, target: 18, format: usd, targetLabel: "Your target" }]}>31 orders at $23.40 each, $5.40 over your target.</U.Verdict>
          <U.Verdict as="h2" tone="learning" word="Too early to tell" note="We wait until an ad has spent about twice your target before judging it. That should be Thursday.">Four sign-ups so far, from $38.</U.Verdict>
        </div>
      </Block>
      <Block title="Where people drop off"><U.Funnel steps={[{ label: "Saw an ad", value: 128400 }, { label: "Clicked", value: 2180, typical: 0.013 }, { label: "Opened the page", value: 1720, typical: 0.82 }, { label: "Signed up", value: 42, typical: 0.06 }]} advice="Plenty of people open the page and few sign up. The form asks for nine things; try three." /></Block>
      <Block title="Cost per sign-up, against the month before"><U.TrendChart data={one} series={[{ key: "cost", label: "Cost per sign-up" }]} label="Cost per sign-up by day" format={usd} target={{ value: 8, label: "Target" }} compare /></Block>
      <Block title="Clicks today, by hour"><U.TrendChart granularity="hour" height={190} data={hours} series={[{ key: "clicks", label: "Clicks" }]} label="Clicks by hour" /></Block>
      <Block title="Who is responding">
        <div className="max-w-lg"><U.SplitBars label="Cost per sign-up by age" format={usd} average={{ value: 6.1, label: "Average" }} rows={[{ key: "a", label: "Women 25 to 34", value: 3.2, highlight: true, note: "19 sign-ups" }, { key: "b", label: "Women 35 to 44", value: 5.9, note: "11 sign-ups" }, { key: "c", label: "Men 25 to 34", value: 7.4, note: "7 sign-ups" }, { key: "d", label: "Men 35 to 44", value: 8.8, note: "5 sign-ups" }]} /></div>
      </Block>
      <Block title="What the twins said">
        <div className="flex max-w-2xl flex-col gap-8">
          <U.TwinQuote size="lg" person="Nurse, 34, Leeds" reaction={{ tone: "good", label: "Would click" }} badge={<U.DemoBadge>Simulated</U.DemoBadge>}>I'd stop for this. My son screams when water gets in his eyes and nobody ever says that part out loud.</U.TwinQuote>
          <U.TwinQuote person="Teacher, 41, Bradford" reaction={{ tone: "bad", label: "Would scroll past" }} moment="End of the month">“Free trial” means they call me every week after.</U.TwinQuote>
        </div>
      </Block>
      <Block title="Publishing"><U.Timeline rows={publishRows} /></Block>
      <Block title="How was this made?"><div className="max-w-xl"><Recipe /></div></Block>
    </>
  );
}

const SECTIONS: Record<string, () => ReactNode> = {
  foundations: Foundations, controls: Controls, feedback: Feedback, overlays: () => <Overlays />, lineup: Lineups, direction: Direction, frames: Frames, results: Results,
};
const SCREENS: Record<string, () => ReactNode> = { "screen-results": ResultsScreen, "screen-review": ReviewScreen, "screen-making": MakingScreen, "screen-signin": SignInScreen };

export interface GalleryProps { /** One of GALLERY_SECTIONS. Every component sheet when left out. */ section?: string; /** Opens one overlay: dialog, sheet or command. */ open?: string }
export const GALLERY_SECTIONS = [...Object.keys(SECTIONS), ...Object.keys(SCREENS)];

/** Every component in every state, with sample content from invented businesses. */
export function Gallery({ section, open }: GalleryProps) {
  const Screen = section ? SCREENS[section] : undefined;
  if (Screen) return <Screen />;
  const Section = section ? SECTIONS[section] : undefined;
  return (
    <div className="px-4 py-8 sm:px-10 sm:py-12">
      {section === "overlays" ? <Overlays force={open} /> : Section ? <Section /> : Object.entries(SECTIONS).map(([key, Part]) => <Part key={key} />)}
    </div>
  );
}
