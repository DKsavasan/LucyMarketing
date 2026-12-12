# Ad campaign platform: full app plan, onboarding to tracking

Dec 12, 2026

## Summary

The app runs paid ad campaigns on five platforms from one screen: a user pastes their website once, says what they want in a sentence, approves the ads, presses Publish, and then reads plain-language advice instead of raw numbers.

This plan builds on the earlier [Ad campaign platform: product and architecture plan](<Earlier product and architecture plan.md>), which covers Firecrawl, fal, Vasa and TuringDB in depth. Three things change here:

- **Paid ads, not organic posts.** Publishing goes through each platform's ads API (Snapchat, Reddit, TikTok, Meta, X) instead of a posting aggregator, so the user controls budget, audience and objective.
- **Campaign, audience group, ad.** The app uses the same three-level structure every ad platform and agency uses, with a campaign as the big group and individual ads inside it.
- **A pre-launch judge.** Several ad versions are made for each audience group, and Brox (or a stand-in) picks the best before any money is spent. Real results later check how good those picks were.

The design rule from the earlier plan still holds: one main action per screen, and the app does the marketing thinking while the user approves.

Nothing in this plan has been tested on a live ad account. The team has no ad accounts yet, so every platform detail below comes from the two research files and the platforms' public docs.

Final review, 12 December 2026: the stack holds, and seven things were fixed or added. Every platform's metrics are now stored in its own format and in one normalised table; the dashboard goes from all platforms down to one ad; a memory outbox means no lesson is lost if TuringDB is down; there is a security section; demo accounts and Publish show each platform's real status words; the metric list was checked against each platform's current reporting docs; and there is a checklist for connecting real ad accounts tomorrow.

## Build instructions for the coding agent

This doc is the build spec. A coding agent such as Claude Code should be able to build the whole MVP from it, together with the two research files and the earlier plan, which go into the repo under `docs/`. Where a detail is marked as unconfirmed, the agent checks the vendor's current docs before coding it, and leaves a TODO with the link if it still can't confirm it.

### Ground rules

1. **TypeScript everywhere** except the memory service, which is Python because TuringDB's official SDK is Python. Strict mode, and zod schemas at every boundary: API routes, workflow events, integration inputs and outputs, LLM structured output.
2. **Nothing brand-specific in code.** Brand data, goals, playbooks, copy frameworks, platform rules, prompts, banned phrases and model choices are data in Postgres, loaded at run time. See "Everything adapts: nothing hardcoded per brand".
3. **Ad platforms run through demo connectors only.** While `ADS_MODE=demo`, no code path may call a real ad platform API. Live connectors exist as stubs that throw "not enabled" until they are built.
4. **One client module per integration** in `packages/integrations`, each with timeouts, retries, cost and latency logging, and a test double. Nothing else calls a vendor directly.
5. **Secrets only in environment variables**, never in the repo or the browser. The browser reaches fal only through the server proxy.
6. **Every generated item writes its lineage** to TuringDB through the memory service.
7. **Model IDs are never hardcoded.** They come from the model registry table (task, provider, model ID, parameters, price, fallback).
8. **Designed, not default.** Every screen follows the design brief in "The app's own design", with designed empty, loading and error states.

### Repo layout

A monorepo with pnpm workspaces and Turborepo:

- `apps/web`: the Next.js app (App Router): screens, API routes, the fal proxy, webhooks and the Inngest endpoint.
- `apps/memory`: the Python FastAPI memory service that sits beside TuringDB on Railway.
- `apps/brox-demo-mcp`: the demo Brox MCP server (Node).
- `packages/core`: domain types (zod), the rules engine and loaders for playbooks, frameworks and templates.
- `packages/integrations`: clients for fal, Firecrawl, Vasa PANO, the LLM, the memory service and Brox.
- `packages/connectors`: the ad platform interface, demo connectors, request builders and live stubs.
- `packages/simulator`: the results simulator.
- `packages/ui`: the design system (tokens and components).
- `supabase/`: migrations and seed data (platform rules, playbooks, frameworks, banned phrases, model registry, benchmarks).
- `docs/`: this plan, the research files, the design brief and the recorded PANO tool list.

### Build order

Each milestone ends in something that can be shown.

1. **Foundations:** repo, Supabase schema and auth, design system, Inngest, TuringDB and the memory service on Railway, the demo Brox MCP server, the security basics (row-level security, Vault, webhook checks and the audit log), and a smoke test for every integration client.
2. **Onboarding intelligence:** website to brand card, business and competitor mapping, buyer briefs, the setup guide and demo connections.
3. **Campaign creation:** the plan card, goals, audience groups and budget.
4. **Generation pipeline:** facts, concepts, Brox round 1, PANO references, fal assets, copy, the critic, Brox round 2 and review.
5. **Publish:** the pre-flight check against the rules table and the demo publish timeline.
6. **Results:** the simulator, ingestion in each platform's report format through metric\_map, the dashboard views from all platforms down to one ad, and insights.
7. **Learning loop:** outcomes into TuringDB, recall, judge grading and Autopilot within the user's limits.
8. **Demo mode:** the scripted end-to-end demo, reset and the fast clock.

A milestone is done when it works on a fresh workspace with a real website URL, contains no brand-specific code, passes its tests, and shows its errors in Sentry.

### Environment variables

- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Inngest:** `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`
- **fal:** `FAL_KEY`
- **Firecrawl:** `FIRECRAWL_API_KEY`, `FIRECRAWL_WEBHOOK_SECRET`
- **Vasa PANO:** `PANO_API_KEY`
- **LLM:** the chosen provider's key, plus `LLM_PROVIDER`
- **Memory service:** `MEMORY_SERVICE_URL`, `MEMORY_SERVICE_TOKEN`, and `TURINGDB_AUTH_TOKEN` on the memory service and TuringDB only
- **Brox:** `BROX_MCP_URL`, `BROX_MCP_TOKEN`
- **Modes:** `ADS_MODE=demo`, with a per-platform workspace setting that can override it. Going live adds META\_APP\_ID, META\_APP\_SECRET, TIKTOK\_APP\_ID, TIKTOK\_APP\_SECRET, SNAP\_CLIENT\_ID, SNAP\_CLIENT\_SECRET, REDDIT\_CLIENT\_ID, REDDIT\_CLIENT\_SECRET, X\_CLIENT\_ID and X\_CLIENT\_SECRET
- **Other:** `RESEND_API_KEY`, `SENTRY_DSN`

## MVP demo mode: what is real and what is simulated

In the MVP only the ad platforms are simulated: connecting accounts, publishing, and the results that come back. Everything before Publish runs for real, so the brand card, the ads, the design references and the TuringDB lineage a viewer sees are genuine output.

| Part | In the MVP | How it becomes real later |
| --- | --- | --- |
| Brand from website (Firecrawl) | Real | No change |
| Design references (Vasa MCP) | Real | No change |
| Copy, images and video (LLM, fal) | Real | No change |
| Brand and policy check | Real | No change |
| Pre-launch test (Brox) | Real MCP calls to the app's own demo Brox server, with twins simulated by real LLM calls and labelled as simulated | Brox demo results imported, then Brox's own MCP server through the same adapter |
| TuringDB graph, lineage, "How was this made?" | Real | No change |
| Ad account setup guide | Real guide content; its checklist ticks itself when a demo connection completes | Ticks come from real checks on the platform |
| Connect platforms | Demo: Connect opens an in-app sign-in sheet in each platform's style, waits a moment, and returns a sample ad account, page or profile, pixel and currency | Real sign-in per platform, saving the same fields |
| Publish | Real pre-flight check against the rules table, then a simulated launch: each platform moves through Submitted, In review and Live, and one platform can be set to reject an ad to show the auto-fix | Real create-paused-then-activate calls per platform |
| Results dashboard | Simulated performance data (see below) | Real report pulls on a schedule |

### How the swap works

Each platform has two connectors behind the same interface (connect, create, update, pause, report): a demo connector and a live connector. A workspace setting, and a per-platform override, picks which one runs. Everything above the interface (onboarding, the plan card, publish flow, dashboard, learning) is the same code in both modes, and the demo connector stores the same records as the live one, with IDs marked as demo. Turning a platform live later means writing its live connector and flipping the switch, with no change to screens or workflows.

Every demo account, demo campaign and simulated number carries a small Demo badge, so the build is honest in front of judges or early users.

### Demo accounts and Publish, today

Today the app has to open, run end to end and show exactly what a connected account would show. Each demo platform behaves like the real one in four places.

- **Connect.** The in-app sheet ends on a connected card with an account name, an account ID in that platform's format (for example act\_ and digits for Meta, a UUID for Snapchat), currency, time zone, pixel status, the page or profile, the permissions granted and when the connection runs out (30 days for TikTok). The card reads Connected, with the Demo badge.
- **Publish.** The timeline shows each object created paused and then switched on, with the platform's own status words under the app's plain ones:
  - Meta: effective\_status IN\_PROCESS, then PENDING\_REVIEW, then ACTIVE, or DISAPPROVED with review feedback.
  - TikTok: secondary\_status AD\_STATUS\_AUDIT, then AD\_STATUS\_DELIVERY\_OK, or AD\_STATUS\_AUDIT\_DENY.
  - Snapchat: review\_status PENDING, then APPROVED, with delivery\_status moving to VALID and the ad squad in its learning phase, or REJECTED with review\_status\_reasons.
  - Reddit: configured\_status ACTIVE with effective\_status PENDING\_REVIEW, then ACTIVE, or REJECTED with a rejection\_reason (values to check).
  - X: entity\_status PAUSED on creation, then ACTIVE once switched on, with servable true when it can deliver.
- **View API request.** Each step opens the exact method, endpoint path and body that would be sent, and a response in the platform's own response shape.
- **Results.** On first open the dashboard has 60 to 90 days of history, live campaigns fill in on the fast clock, each platform shows its freshness line, and recent days are marked as not final, just as live data will be.

What must work today, run on a fresh workspace before the demo: sign up, website to brand card, competitor map, plan card, ad generation, both Brox rounds, demo connect on all five platforms, Publish to Live with one forced rejection and its auto-fix, the dashboard at every level, one insight acted on, and a second campaign that shows what it learned.

Campaign generation is fully real from start to finish: Firecrawl, the facts bank, buyer briefs, concepts, Vasa references, fal images and video, copy, the anti-generic critic and the brand check all make real calls at real cost. The one exception before Publish is Brox, which is a real MCP call to the app's own demo Brox server until Brox access exists.

### Demo results data

Nothing is really published, so the dashboard runs on simulated results. They are built to look and behave like a real account of the same size and industry, so the insights, the learning loop and the parsing code all run on data shaped like the real thing.

- **Calibrated to published benchmarks.** Starting values per platform, goal and industry (cost per thousand views, click rate, cost per click, conversion rate, cost per result, video view rates) come from published benchmark reports and the platforms' own benchmark pages, stored in a benchmarks table with source and date. Gathering them is a build task listed under open items, and no number is made up.
- **A realistic account profile.** Each demo workspace gets an account profile built from the real brand card: industry, country, daily budget and account age. A new account starts weaker and steadies over the first week. An established-account profile also gets 60 to 90 days of past campaigns, so the dashboard isn't empty on first open.
- **Real-world behaviour.** Noisy first days during the learning phase, with a higher cost per result until about 50 results a week; creative fatigue, where click rate falls as frequency rises; weekday and time-of-day patterns; spend that paces near the budget rather than exactly on it; rising costs as a small audience is used up; conversions that arrive up to 7 days late and revise earlier days, which is why the app re-pulls the last 7 days; and whole numbers drawn with real randomness, so a small ad can show 3 clicks one day and none the next.
- **Ad quality matters, but the judge isn't always right.** Each ad gets a hidden appeal score mixed from its features (format fit for the platform, the hook, a concrete offer, a real product photo), a modest share of the twins' score, and noise. The mix is set so the twins' top pick wins about as often as Brox's stated accuracy suggests and loses sometimes, so grading the judge has something real to learn.
- **Each platform's own report format.** The simulator writes rows with each platform's field names, units, currencies, time zones and attribution windows into the same raw tables the live connectors will fill, so the code that cleans, joins and reads the numbers is the code that will run on real data. IDs, status words and money units (such as X's micros) look like each platform's.
- **Fixed seed and fast clock.** The same demo plays out the same way every time, which matters for a pitch, and 14 days play in about two minutes.

Every simulated number keeps the Demo badge. The benchmarks table lists its sources, so the team can show where the ranges come from. They are starting points for a typical account, not a prediction for this brand.

### TuringDB in the MVP: fully real, learning on a demo branch

Chosen on 12 December 2026, so that everything should be real and TuringDB configured properly. TuringDB runs for real, with the full schema, lineage and learning jobs, and it learns from the simulated results for real. Those lessons live on a separate demo branch, a TuringDB change marked as simulated, so the demo shows the loop working: the second campaign changes and says why. When real ad accounts connect, the app switches to the main branch and sets the demo branch aside, so made-up lessons never mix with real ones. If the team would rather learn on the main branch, that is one setting.

What configured properly means for the MVP:

- **Hosting:** self-hosted TuringDB in Docker on Railway, with a persistent volume, daily backups and a health check.
- **Schema by migration:** nodes for Brand, AudienceGroup, Campaign, Concept, Ad, PlatformAd, Asset, PromptTemplate, Framework, Fact, Phrase, Objection, BroxRun, JudgeScore, Outcome and Insight, created by versioned scripts so every environment matches.
- **Every write tagged:** each node and edge carries its workspace and a source of real or simulated.
- **Learning jobs:** scheduled Inngest jobs read only from the active branch: recall at campaign start, outcome checkpoints at day 1, 3, 7 and 14, judge grading and template win rates.
- **Smoke test:** before each demo, a test campaign is written and its lineage is read back through "How was this made?".

## Platforms in scope

The MVP connects five platforms that, per the research files, can create, publish and report ads without waiting on a company approval. Each one has a catch the product has to design around.

| Platform | How the app connects | What works before any approval | Catch to design around |
| --- | --- | --- | --- |
| Snapchat | Marketing API, OAuth app made in Snap Business Manager | Full create, edit and report; no review step described | Listing public profiles needs Snap's approval, so users paste their profile ID once |
| Reddit | Ads API v3 | Full control; Reddit's own API description says no allowlisting is needed | Every ad group needs a Reddit pixel; images and video must sit at a public URL; docs are thin |
| TikTok | TikTok's official MCP server, as a custom agent with the user's OAuth consent | Create, edit and report with no developer account | Consent expires after 30 days; 6 queries a second per tool; ads must be Spark Ads tied to a TikTok profile |
| Meta (Facebook, Instagram) | Marketing API under the team's own app | Full control, but only on ad accounts owned by people with a role on the app | Outside customers need App Review and business verification before launch |
| X | Ads API with OAuth 2.0, enrolled through the "Ads Project" setting | Full control if the setting grants access at once | Unconfirmed; the fallback is X's access form, up to 3 business days |

Google and Pinterest, both on the whiteboard, are held for later because both need an approval wait (Google's Standard access and verification, Pinterest's Standard tier). LinkedIn, Microsoft, Amazon and Apple follow the same path after launch.

Two product rules follow from the table. Every connector sits behind one internal interface (create, update, pause, report), so TikTok can move from its MCP server to the regular Marketing API later without touching the rest of the app. For the MVP every connector runs in demo mode (see MVP demo mode above). Once the team has its own ad accounts, Meta, TikTok and Snapchat are the first to try live, since each allows that before review.

## How campaigns are structured

Agencies never run ads one by one: every platform, and every agency, nests ads in three levels, and the app should use the same three.

1. **Campaign: one goal.** It holds the objective (sales, visits, awareness), the dates and usually the total budget. A new campaign is only made for a different goal, budget owner or legal category, not for a new audience.
2. **Ad group: one audience.** It holds who sees the ads (place, age, interests, communities), where they show, the bid and often a daily budget. The platform's algorithm learns per ad group.
3. **Ad: one creative.** The image, video or carousel plus its text, button and link. Several ads sit in each group so the platform can show more of the one that works.

The five platforms use different names for the same levels:

| Level | Meta | TikTok | Snapchat | Reddit | X |
| --- | --- | --- | --- | --- | --- |
| Campaign | Campaign | Campaign | Campaign | Campaign | Campaign |
| Audience level | Ad set | Ad group | Ad squad | Ad group | Line item (ad group) |
| Creative level | Ad | Ad | Ad (with creative) | Ad | Promoted post |

How agencies run them in 2026, mostly shaped by Meta's guidance ([Segwise](https://segwise.ai/blog/meta-ads-account-structure-2026)):

- **Few, well-fed ad groups.** An ad group leaves its learning phase after about 50 results in a week, so agencies merge thin audiences instead of splitting them. A simple rule: weekly budget divided by (50 times the target cost per result) gives the number of ad groups the budget can support.
- **Variety lives in the creative.** Platforms now find the audience themselves, so agencies put several different concepts in one broad group rather than one concept per narrow audience.
- **Testing is kept apart from scaling.** Adding an ad to a running group can restart its learning, so new concepts go into a separate test group, and winners move to the main group on a set rule.

### The structure the app uses

The user sees one **Campaign**, its **Audience groups**, and the **Ads** inside each group. Behind the scenes, one app campaign becomes one campaign on each chosen platform, each audience group becomes an ad group on each platform, and each ad is adapted to each platform's format.

- A campaign holds: name, goal, what is promoted (product, offer, event, app), landing page, dates, total budget, platforms, and the success target (for example "sign-ups under $8 each").
- An audience group holds: a plain-language persona ("Young professionals in London who cook at home"), its targeting per platform, and its share of the budget.
- An ad holds: the concept (angle, hook, offer, button), its assets in every needed size, its text per platform, and its predicted score from the judge.
- Each audience group starts with 3 to 5 ads. After enough spend, the app pauses the weak ones and adds fresh versions of the winner into a test group, so the main group keeps learning.

Campaign size is just how many of each level it has:

| Size | Platforms | Audience groups | Ads per group | Typical use |
| --- | --- | --- | --- | --- |
| Quick boost | 1 | 1 | 1 to 3 | Promote one offer for a few days |
| Standard | 2 to 3 | 1 to 2 | 3 to 4 | A month of steady sales or sign-ups |
| Launch | All 5 | 2 to 4 | 3 to 5 | New product or app launch with a test lane |
| Always-on | Any | 1 main plus 1 test | 3 to 5, refreshed | Ongoing sales, with the app rotating new ads in |

The app proposes the size from the budget and goal using the ad-group rule above, so a $10-a-day user is never handed four audience groups that can never leave learning.

## Onboarding

Onboarding collects everything a campaign will ever need, once, so that creating a campaign later asks only for the goal and the budget. It has six steps and the user can stop after any of them and come back.

1. **Sign up.** Google or email. The app reads the browser's country, time zone and currency as defaults.
2. **Paste your website.** Firecrawl reads the site and the app returns one brand card: name, what they sell, who to, voice, colours, fonts, logo, products with prices, key pages and the team members who could front content (see Business and competitor mapping below). Every line is editable in place; one button: Looks right.
3. **Five questions the website can't answer.** Asked as tappable choices, each with a one-line reason:
   - What counts as a win: sales, sign-ups or leads, website visits, app installs, or people knowing about you.
   - Where your customers are: countries or cities, prefilled from the site.
   - Roughly what you can spend a month, as ranges. The app shows what each range buys (for example "$300 a month is enough to test 2 platforms properly").
   - Do you have an app, an online shop, or a booking page? This decides which goals and pixels apply.
   - Is your business about housing, jobs, credit or finance, politics, alcohol, health or gambling? These are special categories with legal rules on Meta and other platforms, so the app declares them for every campaign automatically.
4. **Ad account setup guide.** A checklist per platform the user picks, with screenshots and deep links, that checks itself off as the app detects each item after connection. For each platform the guide covers: create the business account, create the ad account, add a payment method, create or link the public profile or page, and install the tracking pixel. For the pixel, the app gives one copy-paste snippet and plain instructions for Shopify, WordPress, Wix and Google Tag Manager. The app recommends starting with 2 platforms and shows which fit their business best (for example TikTok and Snapchat for a young audience, Reddit for niche hobbies, Meta for almost everyone).
5. **Connect.** One sign-in per platform. After each, the app lists what it found and preselects the obvious choice: the ad account, page or profile, pixel and, on X, the funding source. Snapchat asks the user to paste their public profile ID, with a picture showing where to find it. TikTok shows a note that it will ask to reconnect every 30 days. In the MVP this step is a demo connection that returns sample accounts.
6. **Tour on their own first campaign.** Instead of a tour of empty screens, the app drafts the first campaign from the brand card and walks the user through it in four stops: the campaign and its audience groups, the ads and why each was picked, the Publish button and what happens after, and the Results screen with a sample insight. The user can publish it or keep it as a draft.

### Business and competitor mapping

When the user pastes their URL, the app maps the business and its market, not just the logo. It runs as one workflow with parallel steps and fills the screen as results arrive: the brand card first, then the market and the buyers, while the user answers the five questions.

1. **Site map.** Firecrawl's map lists the pages. A small LLM call sorts them (home, product, pricing, about, reviews, FAQ, blog, contact) and picks up to 25 to read.
2. **Brand identity.** The home page is scraped with the `branding` format (colours with their roles, fonts, type scale, logo, favicon, social image, and a read of tone, energy and audience) plus a screenshot. The logo is saved to storage, with its background removed by fal when needed.
3. **Offer.** Product and pricing pages are scraped with the `product` format (title, price, variants, stock, images) and a JSON schema for features, benefits, guarantees, shipping and returns. Product images are saved as reference photos for fal edits.
4. **Proof.** Reviews, testimonials, ratings, press mentions, customer logos and numbers go into the facts bank with their source pages.
5. **Positioning and goals.** An LLM reads the home, about and pricing pages and drafts what they sell, to whom, the price tier, the main promise, what sets them apart, the business model (online shop, software, local service, app, lead generation), likely goals and seasonality. The user confirms it, and their answers to the five questions win.
6. **Design profile.** The screenshot and branding data are described in PANO's own vocabulary (style, colour, typography, mood, industry), so every later reference search starts from the brand's real look.
7. **Competitors.** Candidates come from three places: the LLM's suggestions from the brand card, Firecrawl searches such as "alternatives to {brand}", "{brand} vs" and "best {category} in {country}", and the user, who can add or remove any. Up to five are kept. For each, the app maps the site and reads the home page, pricing and top products with the same formats, and builds a competitor card: offer, price points, promise, differentiators, proof, visual style, logo and tone.
8. **Buyer voice.** Firecrawl searches limited to forums, Reddit and review sites, plus searches about the category's problems, collect buyer phrases, pains and objections for each audience group. These feed the buyer briefs.
9. **The market map.** A comparison of the brand and its competitors on price, promise, proof and style, and the gaps the brand can use, such as "the only one with a free trial" or "everyone shows lifestyle photos and nobody shows the product in use". Each gap becomes a concept angle.
10. **Competitors' live ads (later).** Meta's Ad Library and TikTok's Creative Center show competitors' running ads. Their access rules weren't checked for this plan, so this stays out of the MVP.

The brand card screen has three tabs: Your brand, Your market and Your buyers. Every line can be edited, and an edit is saved as a correction that wins over scraped data on the next refresh. The map refreshes weekly, using Firecrawl's cache, and changes such as a competitor's new price or product become insights on the dashboard.

Everything lands in Postgres (brands, brand assets, products, facts, competitors, phrases, design profile) and in TuringDB as Brand, Competitor, Product, Fact, Phrase and Gap nodes linked by COMPETES\_WITH, OFFERS, PROVES and SAYS edges.

A full mapping costs roughly 250 to 300 Firecrawl credits per brand, before the `branding` and `product` formats, whose cost Firecrawl doesn't publish. The targets are a brand card in under 45 seconds and the full market map in under 3 minutes.

### What is collected once and never asked again

| Item | Source | Used for |
| --- | --- | --- |
| Business name, logo, colours, fonts, voice | Firecrawl, confirmed by the user | Every ad, brand check, the Snapchat brand name field |
| Products, prices, offers, landing pages | Firecrawl | What to promote, destination links, ad copy |
| Team members and photos (with consent) | Firecrawl, confirmed by the user | People-led ads, which tend to do well on TikTok and Snapchat |
| Success event and target cost | Question | Platform objective, optimisation event, dashboard headline |
| Countries, cities, languages | Website plus question | Targeting on every platform |
| Monthly budget range | Question | Campaign size, budget split, warnings about minimums |
| Special ad category | Question | Legal declarations on every campaign |
| Currency and time zone per ad account | Platform connection | Budgets, schedules, reporting |
| Ad account, page or profile, pixel, funding source per platform | Platform connection, Snapchat by paste | Every publish |
| Starting audience personas | Generated from the brand card, confirmed by the user | First audience groups |

Onboarding target: a new user reaches a ready-to-publish draft with about ten taps, and the account setup guide is the only part that can take longer, because it happens on the platforms' own sites.

## Creating a campaign

The user types one sentence ("Fill our Saturday brunch slots in Brighton next month") or taps one of five goal chips, and the app answers with one editable plan card. Everything on the card is prefilled from onboarding and past results; the user changes only what they want.

### The plan card

- **Goal** in plain words, with the platform objective it maps to shown underneath for the curious.
- **What we promote:** the product, offer or page, picked from the brand card.
- **Audience groups:** 1 to 4 personas, each with a one-line description and an "edit who" link.
- **Platforms:** the connected ones that fit this goal and audience, with a one-line reason each ("Reddit: your buyers talk in r/espresso and r/coffee").
- **Budget and dates:** total spend, start and end, and how it is split, with warnings when a platform's minimum would eat the budget.
- **Ads:** how many will be made per group, and whether they are images, carousels or video.
- **What to expect:** a range of likely results (for example sign-ups and cost per sign-up), clearly labelled as an estimate from the user's past campaigns or, with no history, from similar campaigns.

One button: Make my ads. A small Advanced drawer keeps marketer controls out of the way: bid strategy, placements, schedule by hour, frequency cap, excluded audiences and attribution window. Defaults are the platforms' automatic options, which suit small budgets best.

### Goals, written for people who don't know marketing

Each goal is one chip, and the app translates it into each platform's objective. The dashboard then leads with the number that goal is judged by.

| The user's goal | Meta | TikTok | Snapchat | Reddit | X | Judged by |
| --- | --- | --- | --- | --- | --- | --- |
| Get people to know us | Awareness | Reach | Awareness and engagement | Brand awareness and reach | Reach | Cost per 1,000 people reached |
| Get visits to my site | Traffic | Traffic | Traffic | Traffic | Website traffic | Cost per site visit |
| Get sales or sign-ups | Sales | Website conversions (Smart+ from 1 Jan 2027) | Sales | Conversions | Website conversions | Cost per sale, return on spend |
| Get leads | Leads | Lead generation (Smart+ from 1 Jan 2027) | Leads | Conversions on a lead event | Website conversions | Cost per lead |
| Get app installs | App promotion | App promotion (Smart+ from 1 Jan 2027) | App promotion | App installs | App installs | Cost per install |

The objective names are from each platform's public docs and should be checked against the API version the app builds on. Goals that count sales, sign-ups or leads need the platform's pixel firing on the site, so the app blocks those goals on a platform until its pixel has reported an event, and suggests Traffic in the meantime.

### Audience groups

The app writes personas from the brand card (and later from who actually converted), then translates each persona into each platform's targeting. The user only ever sees and edits the persona.

| Platform | What the persona becomes |
| --- | --- |
| Meta | Locations, age, gender and interests, passed as suggestions so Meta's automatic audience can look wider |
| TikTok | Locations, age bands, gender, interests and behaviours; broad targeting recommended for small budgets |
| Snapchat | Locations, age, gender and lifestyle interests |
| Reddit | Locations, communities and interests; Reddit has no age targeting, so communities do the work |
| X | Locations, one age bracket per ad group, keywords and interests |

Two plain rules guide the user: "Broad is usually better: the platform finds your buyers itself once your pixel has data", and "Each audience group needs enough budget to learn, so fewer groups is better on a small budget." Retargeting groups (people who visited the site) appear as an option once a pixel has enough visitors.

### Budget

The user sets one total. The app splits it across platforms and groups, keeps about a fifth for the test group on larger campaigns, and checks each platform's minimum from a rules table it maintains. Known minimums from the research: TikTok needs about $20 a day, Snapchat $5 a day per ad squad, and a Snapchat campaign spend cap, if set, at least $20 ([Snap docs](https://developers.snap.com/marketing-api/Ads-API/campaigns)). Meta, Reddit and X minimums still need checking. When the total is too small for every chosen platform, the app says so and suggests fewer platforms rather than starving all of them.

### What is asked before publishing, and only if missing

- A destination page, if the goal needs one and the brand card has none.
- Reddit communities, preselected from the persona, shown once for a quick look.
- Confirmation of the special ad category, when the business answered yes in onboarding.
- A missing connection item: pixel, profile ID or funding source, with a link straight to the fix.

## Generating the ads

The app makes more ads than it needs, has a judge pick the best few for each audience group, and only then spends money. The user can ask for text only, a single image, several images (a carousel), or video, and the default follows the platforms chosen: video first for TikTok and Snapchat, images and carousels for Meta, Reddit and X.

### The pipeline for one campaign

1. **Recall.** The Planner asks TuringDB what worked before for this brand, these personas and these platforms (hooks, formats, styles, lengths), and which traits have not been tried yet.
2. **Concepts.** For each audience group the LLM writes 6 to 8 concepts. A concept is an angle (price, quality, story, social proof, urgency), a hook line, the offer, the button and a visual idea. About four in five follow past winners; the rest test something new. Before any images or video are made, these concepts go through the Brox concept test described below.
3. **Design references.** For each concept the Creative pulls 3 to 5 matching references from Vasa (PANO) by industry, mood and format, and turns their tags into layout, colour and type instructions. References guide style only and are never used as image inputs, per PANO's terms.
4. **Make the assets with fal.** Images in brand style; carousels as 3 to 5 related frames; short video either from a still (image-to-video) or from a script with voice-over and music. Each asset is produced in the sizes the chosen platforms need: 9:16 for TikTok, Snapchat and Stories, 1:1 and 4:5 for Meta feeds, 1.91:1 for X and Reddit link ads.
5. **Write the text per platform.** Headline, body and button for each platform within its limits, in the brand voice. Known limits from the research: TikTok body up to 100 characters with no emoji, Snapchat headline up to 34 characters and brand name up to 32. Meta, Reddit and X limits go in the rules table after a test.
6. **Check.** A vision-capable LLM checks each finished ad against the brand kit (logo, colours, spelling of on-image text), the platform's specs and obvious policy risks (claims, before-and-after images, restricted products), and regenerates any that fail.
7. **Judge and pick (Brox).** The surviving ads, typically 6 to 8 per group, go to the judge, which scores how well each one lands with that group's persona and returns its reasons. The top 3 to 5 per group go into the campaign; the reasons are shown to the user as "why this ad".
8. **Review.** The user sees each group's picked ads with the judge's reason, and can swap in a runner-up, edit by talking ("warmer", "show the shop", "shorter"), or regenerate one.

Every step writes its record to TuringDB: concept, references, prompt, model, seed, cost, check result and judge score. That record is what lets the app later compare the judge's prediction with real results.

### Brox: testing on digital twins before content and before spend

Brox builds a one-to-one digital twin of each real person on its panel, rather than an averaged persona. There is no Brox access yet, so in the MVP this step runs against a demo Brox MCP server that behaves like the real one, described further down.

#### What follows Brox's approach, and what is our own design

- **From their approach:** a test before any content is made, since twin testing comes before content production in their workflow. A fixed question set where only the campaign description changes. Using twins to pick the best ads before spending. Access through an MCP server.
- **Our design, to confirm with Brox:** a second round on the finished ads, with their images or video, right before publish. Ads have to exist to be ranked, but we don't know yet whether Brox runs a second round or whether twins can look at images and video. Until that is confirmed, round 2 sends each image with a written description of it, and each video as key frames plus its script.
- **Also our design:** suggesting that the user drop an audience group the twins clearly reject, and grading Brox against real results by sector.

Questions to take back to Brox:

1. Can twins judge images and video, or only text?
2. What are the real MCP tool names and response format?
3. How many twins can match one audience group, and how long does a study take?
4. Can twins be filtered by country, age band and interests, and which countries are covered?
5. Does the monthly price include unlimited studies?

#### Where Brox sits in create, publish and track

| Stage | Brox step | What goes in | What comes out | What it changes |
| --- | --- | --- | --- | --- |
| Create, after concepts (step 2) | Round 1: message test | Campaign description, the audience group, 6 to 8 concepts per group as text (angle, hook, offer, visual idea), optional mood or moment | Score per concept, first-second reactions, objections, the twins' own words | Weak angles are dropped before fal spends money; winning angles, phrases and objections go into the copy and image prompts |
| Create, after the assets (step 7) | Round 2: final pick, our design | The finished ads per group: text, image or key frames, platform | Rank per group with reasons and a confidence | The top 3 to 5 per group go live, and the reasons show as "why this ad" |
| Track, at day 3, 7 and 14 | No Brox call: grading | Real results against the twins' ranking | How often Brox was right, by sector, platform and audience | How much weight Brox gets in the next pick |

#### How Brox results shape the content

- **Concepts:** concepts below the cut are dropped, and the next batch borrows the angles that won.
- **Copy:** the twins' words from questions 1 and 8 go into the buyer brief as wording to reuse, and each top objection gets one ad that answers it.
- **Images and video:** the feeling words from question 9 set the mood and lighting in the visual spec sent to fal, and what caught attention in the first second sets the hook frame.
- **Moments:** where timing matters (payday, a stressful week, a holiday), round 1 runs once with that context added to each twin, and the campaign is timed or worded for the moment that scored best.
- **Audience:** if nearly every twin in a group scores low on relevance, the app suggests dropping or redefining that group before any money is spent.

Both rounds use the same 10 questions below. Round 1 shows a concept as text with a description of the visual, and round 2 shows the finished ad.

#### The 10-question validation set (draft)

The set is written once; for each campaign only the campaign description, the audience group and the ads change. Each twin in the matching audience group gets this context first, with the parts in braces filled in by the app:

> {Brand} sells {product or offer}. You are scrolling {platform} on your phone. {Optional context: mood or moment}. You see the following ad: {headline, body text, and the image or video or a description of it}.

1. **Stop:** Would you stop scrolling for this ad? Answer 1 to 5, and say what caught or lost your attention in the first second.
2. **Understanding:** In one sentence, what is this ad offering you?
3. **Relevance:** How relevant is this to you right now? Answer 1 to 5, and why.
4. **Offer:** How attractive is the offer or price? Answer 1 to 5. What would make it better?
5. **Trust:** How much do you trust this brand from what you see? Answer 1 to 5. What raises or lowers your trust?
6. **Next step:** What would you most likely do next: tap through, save it, look it up later, or scroll past?
7. **Intent:** How likely are you to {goal action: buy, sign up, book, install} in the next week? Answer 1 to 5.
8. **Barrier:** What is the main thing stopping you from {goal action}?
9. **Feeling:** Pick three words for how this ad makes you feel.
10. **Head to head:** Of these {N} ads, which one would you most likely act on, and which least? Why?

How the app scores the answers:

- Questions 1, 3, 5 and 7 make a weighted score per ad, with intent (7) weighted highest because it is closest to the campaign goal.
- Question 2 is checked against the message the ad was meant to carry; an ad most twins misread fails, whatever its score.
- Question 8's objections go back to the copywriter for the next versions, and become "why people hesitate" notes on the dashboard.
- Question 9 is compared with the brand voice from onboarding, as a brand-fit check.
- Question 10 breaks ties and gives the final rank per audience group.

Every answer is stored in TuringDB as the ad's judge score with the twins' reasons, so it can be graded against real results later.

#### How Brox results feed TuringDB

- Each study is a BroxRun node (round, panel size, context, and which adapter ran it: simulated, Brox demo import or Brox live), linked to the concepts or ads it tested, with a JudgeScore per item and question.
- Twin answers are stored under an anonymous twin reference and never with personal data. Quotes are kept as short text.
- Objections and buyer phrases become their own nodes linked to the AudienceGroup, so the next campaign for that group starts with them.
- At day 3, 7 and 14 the Outcome nodes are compared with the BroxRun's ranking. The match rate by sector, platform and round updates a Brox weight that the selector uses. Some topics, such as restaurants and politics, start with a low weight until our own results come in.
- In the MVP these runs come from the demo server, are tagged as simulated and are stored on the demo branch with the simulated results.

#### Demo Brox MCP server, built like the real one

Brox hasn't shared its MCP tools, so the app runs its own small MCP server with the shape a twin-testing service would plausibly have, and talks to it through a real MCP client, the same way it will talk to Brox. The tool names and fields below are our proposal. An adapter maps them to Brox's real ones when access arrives.

- `list_panels`: which twin panels exist, with counts by country, age band and interests.
- `match_twins`: takes an audience description (age range, location, interests, situation) and returns twin references with a match score.
- `run_study`: takes the twin references, the question set, the campaign description, the items to test (concepts, or finished ads with image links) and an optional context such as a mood or moment. Returns a study ID.
- `get_study`: returns progress, then the answers per twin, a score and rank per item, a confidence and any sector caveats.
- `ask_twin`: one follow-up question to one twin inside a study, such as "what put you off the headline?", for the drill-down on the demo page.

An illustrative `get_study` result (all values are examples):

```json
{
  "study_id": "st_demo_0142",
  "status": "complete",
  "source": "simulated",
  "round": 2,
  "panel": {"requested": 40, "matched": 38, "match_quality": 0.81},
  "sector": "skincare",
  "confidence": {"overall": 0.74, "sector_prior": 0.85, "caveats": []},
  "items": [
    {"item_id": "ad_7f2", "rank": 1, "score": 4.1,
     "questions": {"stop": 4.3, "relevance": 4.0, "trust": 3.8, "intent": 3.9},
     "understood_correctly": 0.92,
     "top_reasons": ["The before and after on real skin felt honest"],
     "objections": ["Not sure it suits sensitive skin"],
     "feelings": ["calm", "curious", "reassured"]}
  ],
  "twin_answers": [
    {"twin_ref": "tw_4481", "item_id": "ad_7f2", "question": "stop", "score": 5,
     "answer": "The close-up looked like my bathroom mirror, so I stopped."}
  ]
}
```

How the demo twins are made so the results feel real:

- **Stable twins:** for each audience group the demo server keeps 30 to 50 synthetic individuals. Each has a stored profile and answers to a fixed bank of background questions, modelled on Brox's earlier-answers approach, made once with an LLM and saved, so the same twin answers consistently from study to study.
- **Independent answers:** each twin answers in its own LLM call with only its own profile and the context, so twins don't influence each other, as with Brox.
- **Real disagreement:** twins are made with different budgets, tastes and levels of doubt, and a check rejects panels where everyone agrees, so results are not all positive.
- **Confidence:** worked out from panel size, agreement between twins and a sector table that starts from Brox's stated 85% and is lower for restaurants and politics. The demo labels these as estimates.
- **Timing and labels:** a study takes a minute or two and reports progress, like a real service. Every response carries "source": "simulated", and the page shows the Demo badge.

#### Swapping in Brox later

The judge is one step with a fixed contract: audience group, optional context, items and question set in; scores per question, an overall score, a rank, a confidence and quoted reasons out. Three adapters sit behind it:

1. **Simulated (MVP):** the demo MCP server above.
2. **Brox demo import:** Brox runs our question set on real twins from their own machine and sends back a file, which the app imports in the same format, tagged as a Brox demo.
3. **Brox live:** the app's MCP client points at Brox's server, and the adapter maps the tool names and fields. Nothing else in the app changes.

The demo page, "Test with audience twins", shows per audience group: panel size and match quality, a score bar per item, the winner and runners-up, the confidence with any sector caveat, quoted reasons and objections, and a drill-down that asks one twin a follow-up. It has one button: Use the top picks.

Two product rules follow. For sectors where we have less reason to trust simulated answers (restaurants and fast food, politics), the app gives the twins' verdict less weight, relies more on the live test, and says so. And real Brox fits a premium or agency tier, while the simulated panel serves smaller users.

## Making ads that feel made for this audience, not generic AI

Generic AI ads come from generic inputs: a one-line prompt with no facts, so the model falls back on the average of everything it has seen. This app feeds every generation things a chatbot doesn't have: the brand's real facts and photos, the buyer's own words, a strategy for the goal, platform-native formats, the twins' reactions and TuringDB's record of what worked. Then it throws away anything that still reads as generic. fal stays the image and video engine; what changes is what goes into it and what is allowed out.

| Input | Typed into a chatbot | Sent by this app |
| --- | --- | --- |
| Facts | What the user remembers to type | A facts bank scraped from the site: products, prices, reviews, numbers |
| Audience | "Millennials who like coffee" | A buyer brief with their situation, pains, objections and own phrases |
| Strategy | None | The goal and funnel stage set the angle, offer and button |
| Format | One generic ad | A native script per platform and placement |
| Visuals | An image made from scratch | fal edits on the brand's real product photos, in brand colours, laid out from Vasa references |
| Quality bar | Whatever comes out first | Many drafts, a critic, two Brox rounds, then a live test |
| Memory | None | TuringDB: what won before for this brand and audience |

### The layers

1. **Facts bank (Firecrawl).** At onboarding and per campaign, Firecrawl reads the product pages, prices, reviews and testimonials, FAQ and about page. An LLM turns them into a structured bank: product names, prices, specs, guarantees, delivery terms, review quotes with rating and source page, and numbers such as a review count. Every ad must use at least one concrete fact from the bank. Claims that are not in the bank are not allowed, and quotes are used word for word with their source kept in the lineage. The user can add facts.
2. **Buyer brief per audience group.** The situation and moment, what they want the product to do for them, pains, the result they want, objections, and phrases in their own words. The phrases come from Firecrawl searches of public places where these buyers talk (reviews of the brand and competitors, Reddit threads, forums), where each site's terms allow it, kept as short phrases with no usernames or personal details, plus round 1 objections from Brox. The copywriter is told to use the buyer's words, not marketing words.
3. **A playbook per goal.** Awareness: a pattern break and brand memory, no hard sell. Traffic: curiosity plus one specific benefit. Sales: the offer, proof, and urgency only when it's real. Leads: a low-effort promise. App installs: the app in use. Retargeting: answer the objection, remind, offer. The playbook sets the mix of angles, the offer, the button and the kind of proof.
4. **Copy frameworks with slots.** A library of proven structures: problem, agitate, solve; before, after, bridge; testimonial first; us against the usual way; a numbered list; the founder's story; objection buster; offer stack; first-person creator script; how it's made. The LLM picks a framework per concept and fills its slots from the facts bank and buyer brief, rather than writing freely. Each framework is a versioned template in TuringDB with its win rate.
5. **Platform-native voice.** TikTok and Snapchat: first person, the hook on screen and spoken in the first 2 seconds, native captions, a phone-shot look rather than a studio one. Reddit: reads like a post, honest and specific, led by the title, no hype words. X: one idea, short and conversational. Meta: the first line works before "see more", and proof comes early. Each platform's character limits come from the rules table.
6. **A visual spec for fal, not a one-line prompt.** Each image is built from a structured spec: the subject is the real product, with the brand's own product photos as reference inputs to fal's image-editing models so the label, shape and colour stay exact (which fal models to use is checked during the build); the scene is where this buyer would really be, from the buyer brief; composition and type come from Vasa references, for style only; the palette uses the brand's hex colours; plus lighting, a camera look and a format-native finish; and negatives such as warped hands, garbled text, plastic skin, stock gradients and unrelated people.
7. **Text stays out of the image model.** Headline, price, logo and button are laid over the image by the app's own template renderer in the brand fonts, so spelling and logos are exact and layouts stay on brand.
8. **Brand style lock.** A small reference set per brand keeps images consistent. Later, a small style model trained on the brand's own photos, if fal's training endpoints suit.
9. **Video built from a script.** The copy framework gives a script, then a shot list, image-to-video per shot on fal, burned-in captions, optional voice-over and music, then assembly. The first frame is chosen for the hook.
10. **An anti-generic critic.** Before anything reaches Brox, a vision-capable LLM critic checks each draft: a banned phrase list (such as "elevate", "unlock", "game-changer", "seamless", "look no further", "take it to the next level"), editable per brand; a specificity score that counts concrete facts, numbers, named things and buyer phrases; a swap test that fails any ad a competitor could run unchanged; a claim check against the facts bank; visual checks for AI artifacts, a warped product, garbled text and missing brand colours; and a sameness check with embeddings that drops near-duplicates, so a group really tests different ideas. A failed draft is regenerated with the critic's note, a few times at most.
11. **A selection funnel.** Wide and cheap first, narrow and costly later: 6 to 8 concepts per group, round 1 keeps 3 or 4, two executions each, the critic, round 2 keeps the top 3 to 5, then the live test, and Autopilot moves budget to winners.
12. **Learning in TuringDB.** Frameworks, prompt templates, visual specs and banned lists are versioned nodes linked to outcomes, so the app learns which framework, hook type and visual style win for each audience and platform. When the user edits an ad (shortens it, removes an emoji, swaps a word), the edit is stored as a voice preference and used next time.

### Creative settings the user controls

One panel with sensible defaults: words to use and never use; things every ad must mention, such as a guarantee or a delivery promise; tone sliders (playful to serious, bold to calm); a moodboard picked from Vasa references; real people in images on or off; use only my own photos; and how strict claims must be. Advanced users can edit the templates.

For the hackathon demo, the clearest proof is side by side: the same brief typed into a general chatbot next to the app's ad, with "How was this made?" showing the facts, buyer phrases, framework and twin reactions behind it.

## Publishing in one click

One Publish button creates the campaign on every chosen platform, because everything each platform requires was either collected at onboarding or generated by the app. In the MVP, Publish runs the real pre-flight check and then a simulated launch, as MVP demo mode describes. The table lists what each platform needs and where the app gets it.

| Platform | Stored at onboarding | Made per campaign | Rules the app enforces |
| --- | --- | --- | --- |
| Meta | Ad account, Facebook Page, Instagram account, pixel, special ad category | Campaign with objective, ad set with audience and budget, creative with 1:1, 4:5 and 9:16 assets, text, button, link | Ads wait in review before running; special categories limit targeting; Pages can't be created by API |
| TikTok | Ad account, TikTok profile, pixel | Campaign, ad group, video (or image carousel with music), body text, button | Ads must be Spark Ads tied to the profile; body up to 100 characters with no emoji; about $20 a day minimum; Sales, App and Lead campaigns through Smart+ from 1 Jan 2027; reconnect every 30 days |
| Snapchat | Ad account, public profile ID (pasted), pixel | Campaign, ad squad, 9:16 creative, headline, brand name, button | Headline up to 34 characters, brand name up to 32; public profile required on Snap Ads |
| Reddit | Ad account, Reddit profile, pixel | Campaign, ad group with communities, ad with headline, media at a public URL | A pixel for conversion goals (whether every ad group needs one is unconfirmed); no age targeting; reporting limited to 60 requests a minute |
| X | Ad account, funding source, X handle | Campaign, line item, a post to promote, card with media | One age bracket per line item; no button on website cards; created paused by default |

No platform publishes a complete list of required fields, so the app keeps its own rules table per platform and API version, and every rule marked here as unverified gets tested on a real account first.

### What happens when the user presses Publish

1. **Pre-flight.** The app checks every ad against each platform's rules table. Meta also offers a true dry run, so it is used there. Anything that would fail is fixed automatically where possible (crop, shorten text) or shown as one plain question.
2. **Create paused.** On each platform, in order: campaign, ad group, media upload, creative, ad. All are created paused, so a half-finished campaign never spends money.
3. **Switch on.** Each platform that succeeded is activated. A platform that failed shows its error in plain words with a Retry button and never blocks the others.
4. **Track status per platform:** In review, Live, Rejected or Paused, with the platform's reason when rejected. A rejected ad gets an auto-fix offer ("Meta rejected this for a before-and-after image. Use the runner-up instead?").
5. **Save the map.** Every platform ID is stored against the app's campaign, group and ad, so results flow back to the right place and later edits (pause, budget change, swap an ad) go to every platform at once.

Background jobs handle what users forget: reconnect reminders before TikTok's 30-day consent ends or X's token goes stale, alerts when a payment method fails, and re-checks of pixel health.

The app never drives the platforms' own ads manager websites with a browser. The research found every platform's terms forbid it and the penalty lands on the customer's ad account.

## The results dashboard

The dashboard answers three questions in this order: is it working, what should I do now, and why. Platforms show numbers; this screen turns them into a verdict and up to three next moves, each one tap. In the MVP it runs on simulated results, badged as demo.

### Screen layout, top to bottom

1. **Verdict line.** One sentence and one number: the goal's cost per result against the target, and spend against budget. "You got 42 sign-ups at $6.10 each, under your $8 target. On track."
2. **Do this now.** Up to three action cards, ranked by money at stake: "Move $15 a day from X to TikTok, where sign-ups cost half as much" with Apply and Not now.
3. **Platforms side by side.** One row per platform: results, cost per result, spend, trend over the last 7 days, and a status word (Best, Fine, Weak, Learning).
4. **Audience groups and ads.** A leaderboard with thumbnails, cost per result and a label: Winner, Learning, Tiring, Weak, Rejected. Tapping an ad opens its "How was this made?" recipe and its judge score next to its real result.
5. **Where people drop off.** A funnel from people reached to clicks to site visits to results, with the weakest step named.
6. **Who is responding.** Breakdowns by country or city, age, gender, device, placement and day of week, shown only when one slice clearly differs ("Women 25 to 34 sign up at half the cost of everyone else").

A Show all numbers drawer holds every raw metric per platform for users who want it; it is closed by default.

### Views: all platforms down to one ad

One screen with two controls at the top, so every view is the same layout at a different zoom:

- **Scope:** all platforms, or just one of Meta, TikTok, Snapchat, Reddit and X.
- **Level:** a breadcrumb from the workspace to a campaign, an audience group and one ad. Clicking a row goes one level down, and the breadcrumb goes back up.

What changes with the scope:

- **All platforms:** only the normalised metrics, so every column means the same thing everywhere. A campaign row adds up its campaigns on each platform, and the platforms block shows the split. Money is shown in the workspace currency, with the original currency on hover.
- **One platform:** the same columns plus that platform's own metrics (listed below), its own status words and its breakdowns.
- **One ad:** its preview in a phone frame in the platform's feed, its status on each platform with any rejection reason, a daily trend, its breakdowns, its "How was this made?" recipe, and its judge score next to its real result.

On every view:

- A date range with presets (today, yesterday, the last 7, 14, 30 and 90 days, this month, custom) and a compare-to-previous-period switch. Days follow each ad account's own time zone, as the platforms report them.
- Filters for goal, audience group, status and format, and a column picker fed by the metric catalogue.
- A trend chart by day, or by hour for today and yesterday, above a table that sorts on any column.
- A freshness line per platform, such as "Meta updated 12 minutes ago; recent days can still change", and a marker on numbers that aren't final yet.
- The view saved in the URL, and CSV export of what's on screen.

Every view reads from the rollup tables, so it loads in under a second even with 90 days of history.

### The metrics that matter

Every platform reports spend, impressions, clicks and conversions, which is enough for one dashboard. The app computes the ratios itself so they mean the same thing everywhere, because X and Snapchat don't return click-through rate or cost per click.

| Metric | Plain meaning | Why it is watched |
| --- | --- | --- |
| Spend | Money used so far | Pacing against budget |
| Results | Sales, sign-ups, leads, installs or visits, whichever the goal is | The point of the campaign |
| Cost per result | Spend divided by results | The main judge of every ad, group and platform |
| Return on spend | Revenue divided by spend, when the pixel sends order values | Whether ads make money, for shops |
| Reach and frequency | How many people saw it, and how many times each | Frequency rising while clicks fall means the ad is tiring |
| Click-through rate | Clicks per 100 impressions | Whether the ad grabs attention |
| Conversion rate | Results per 100 clicks | Whether the landing page does its job |
| Cost per 1,000 impressions | Price of attention | Rising costs mean competition or a tired audience |
| Hook rate and completion rate | Share of viewers who keep watching past the opening, and to the end | Whether a video's first seconds work |
| Engagement | Comments, shares, saves | Early sign of a strong concept, mainly on TikTok, Reddit and X |

Two accuracy rules. Each platform counts conversions its own way and several can claim the same sale, so the app never adds them up as if exact; it shows platform-reported results per platform, and a separate site-side count from its own link tags (UTM parameters) as the cross-check. And numbers keep changing after the day ends, for a different length of time on each platform, so the app re-pulls each platform's own correction window (see "How results are pulled").

### Every metric each platform reports

Checked against each platform's public reporting docs on 12 December 2026. Reddit's own API reference could not be opened, so its fields come from data-connector docs (Airbyte, Fivetran and Databricks) and are marked to check. Field names are the APIs' own.

The normalised metrics, and where each one comes from:

| App metric | Meta | TikTok | Snapchat | Reddit (to check) | X |
| --- | --- | --- | --- | --- | --- |
| Spend | spend | spend | spend (unit to check) | spend, in millionths | billed\_charge\_local\_micro, in millionths |
| Impressions | impressions | impressions | impressions | impressions | impressions |
| Reach | reach | reach | uniques | reach | separate reach endpoint |
| All clicks | clicks | clicks | swipes | clicks | clicks |
| Link clicks | inline\_link\_clicks | clicks | swipes | clicks | url\_clicks |
| Results | the goal's entry in actions | conversion or result | the goal's conversion\_ field | the goal's conversion\_ clicks plus views | the goal's conversion\_ or mobile\_conversion\_ field |
| Conversion value | action\_values | total\_purchase\_value or the complete\_payment value fields | conversion\_purchases\_value | conversion\_purchase\_total\_value, in hundredths | in the conversion fields (to check) |
| Return on spend | purchase\_roas | complete\_payment\_roas | worked out by the app | conversion\_roas | worked out by the app |
| Video starts | video\_play\_actions | video\_play\_actions | not reported; impressions used | video\_started | video\_content\_starts |
| Short views | video\_continuous\_2\_sec\_watched\_actions | video\_watched\_2s | video\_views (definition to check) | video\_watched\_3\_seconds | video\_3s100pct\_views |
| Longer views | video\_6\_sec\_watched\_actions | video\_watched\_6s | video\_views\_5s | video\_watched\_5\_seconds | video\_6s\_views |
| Watched 25 to 100% | video\_p25 to p100\_watched\_actions | video\_views\_p25 to p100 | quartile\_1 to 3, view\_completion | video\_watched\_25 to 100\_percent | video\_views\_25 to 100 |
| Average watch time | video\_avg\_time\_watched\_actions | average\_video\_play | avg\_screen\_time\_millis | not confirmed | not reported |
| Engagement | inline\_post\_engagement | engagements | shares, saves, profile\_clicks | upvotes, comment\_submissions | engagements |

Formulas the app works out the same way on every platform:

- Click-through rate is link clicks divided by impressions; cost per click is spend divided by link clicks; cost per 1,000 impressions is spend divided by impressions, times 1,000.
- Cost per result is spend divided by results; return on spend is conversion value divided by spend; conversion rate is results divided by link clicks.
- Frequency is impressions divided by reach, for the same period only.
- Hook rate is short views divided by impressions; completion rate is 100% views divided by video starts.

The platforms' own ratios, such as Meta's ctr, which counts every click, are kept in the extras column and shown in one-platform view, but totals always use the app's formulas.

Only on one platform, shown in one-platform view:

- **Meta:** outbound\_clicks, landing\_page\_view\_per\_link\_click, results and cost\_per\_result, cost\_per\_thruplay, estimated\_ad\_recallers, creative\_fatigue\_summary, and the quality, engagement rate and conversion rate rankings (which may have been retired in v27; to check).
- **TikTok:** profile\_visits, follows, likes, comments, shares, engaged\_view and engaged\_view\_15s, anchor\_clicks, real-time conversions, and the split into view-through and click-through results (vta\_conversion, cta\_conversion).
- **Snapchat:** swipe\_up\_percent, story\_opens, story\_completes, screen\_time\_millis, saves, shares, paid\_impressions and earned\_impressions, native\_leads, and installs by device.
- **Reddit:** upvotes, downvotes, comment\_submissions, viewable\_impressions, engaged\_click, 10-second and viewable 15-second views, key\_conversion\_total\_count, and each conversion split into clicks and views.
- **X:** retweets, replies, likes, follows, card\_engagements, carousel\_swipes, qualified\_impressions, billed\_engagements and video\_cta\_clicks.

### Breakdowns each platform offers

| Platform | Breakdowns | Limits |
| --- | --- | --- |
| Meta | age, gender, country, region, DMA, placement, device, hour | Only set combinations, such as age with gender; hourly rows have no reach or video fields; some breakdowns now need an async job |
| TikTok | age, gender, country, placement, platform, device brand, language, province | These come from the audience report, about 16 hours late |
| Snapchat | country, region, DMA, age, gender, interest, operating system, device make and model | None with hourly data |
| Reddit (to check) | community, country, region, DMA, gender, interest, keyword, operating system, placement | A date or hour breakdown is required |
| X | age, gender, metro, region, platform, conversion tag | Async jobs only, one breakdown per job, 45 days at most |

### How results are pulled

| Platform | Report call | Detail | When numbers are final | Rate limit |
| --- | --- | --- | --- | --- |
| Meta | GET /{object}/insights, or an async job by POST for large pulls | Account to ad; daily rows with time\_increment=1, hourly through a breakdown; attribution windows chosen per request | Can change for 28 days | Per app and per ad account, read from the x-fb-ads-insights-throttle header |
| TikTok | GET /open\_api/v1.3/report/integrated/get/ (async jobs need allowlisting) | Advertiser to ad; daily or hourly; up to 30 days per call with daily rows; attribution set on the ad group | Most metrics in about 30 minutes, reach and audience in 16 hours, corrected daily | Not published; the MCP server allows 6 queries a second per tool |
| Snapchat | GET /v1/{level}/{id}/stats, async with async=true | DAY, HOUR, TOTAL or LIFETIME; hourly at most 7 days per call; swipe and view attribution windows per request | 48 hours after the day ends | 20 requests a second per app, 10 per token |
| Reddit (to check) | POST /api/v3/ad\_accounts/{id}/reports | Level set by an ID breakdown; date or hour required; attribution set on the ad account | Settles within about 6 hours | 60 report requests a minute |
| X | GET stats/accounts/{id}, or POST stats/jobs/accounts/{id} for async | Campaign, line item or promoted post; HOUR, DAY or TOTAL; 20 IDs and 7 days per sync call, 90 days per async job | Metrics after 24 hours, spend up to 14 days | 250 sync calls per 15 minutes; 100 jobs running per account |

The pull schedule follows from that table:

- Every hour: today and yesterday at ad level, in daily rows, plus statuses for every live object.
- Every night: each platform's correction window again (28 days for Meta, 14 for X, 7 for the rest), setting is\_final once a day is past its window.
- Every night: breakdowns for the last 7 days, through async jobs where the platform has them.
- Money is converted on the way in: X's micros and Reddit's spend are divided by 1,000,000 and Reddit's conversion values by 100. Snapchat's spend unit is to be checked.
- Each row stores the attribution setting it was counted under, and the freshness line shows it, because the platforms default to different windows (Snapchat 28-day swipe and 1-day view; Reddit 28-day click and 1-day view).

### Insights, not numbers

Each insight has the same four parts: what happened, why it matters in money, what to do (one tap), and the evidence behind it. The app waits for enough data before calling anything, roughly until an ad has spent about twice the target cost per result, and says "too early to tell" before then.

| Insight | Signal | Suggested action |
| --- | --- | --- |
| Winner found | One ad's cost per result clearly below the group's | Give it more budget; make 3 new versions of it |
| Weak ad | Clearly above the group after enough spend | Pause it |
| Ad is tiring | Frequency up, click-through rate down for several days | Swap in fresh versions of the same concept |
| Better platform | One platform's cost per result well below another's | Move budget, within each platform's minimum |
| Landing page leak | Many clicks, few results | Check the page; offer a different destination |
| Weak opening | Low hook rate on video | Regenerate the first seconds with a stronger hook |
| Surprise audience | One age, place or device converts far cheaper | Make it its own audience group |
| Stuck learning | An ad group far below 50 results a week | Merge groups or switch to an easier goal |
| Pacing | Spending too fast or too slow for the end date | Adjust daily budget |
| Something broke | Ad rejected, payment failed, pixel silent, connection expiring | One-tap fix or reconnect |

Changes that move money always wait for the user's tap. An optional Autopilot lets the app make them itself within limits the user sets (for example "never more than $20 a day per platform"), and every automatic change is listed with an undo.

A weekly digest repeats the verdict, the three biggest lessons and a next campaign already drafted.

## The learning loop

The loop closes when every ad's real result flows back onto the traits that made it, so the next concept, the next judge pick and the next budget split all start from evidence. TuringDB holds this memory; the graph model in the earlier plan stays, with four additions for paid ads.

&#91;embedded content: The learning loop · a fast loop inside a campaign, a slow loop between campaigns\]

The dashed link is the fast loop inside a running campaign; the highlighted link carries what was learned into the next campaign.

### What TuringDB adds for paid campaigns

- **AudienceGroup** nodes (the persona and its targeting per platform), linked Campaign HAS\_GROUP AudienceGroup and Ad IN\_GROUP AudienceGroup.
- **PlatformAd** nodes that tie one app ad to its ID on each platform, with objective, bid strategy and budget.
- **JudgeScore** nodes (Brox or stand-in) on each ad, with the persona it was judged for and its reasons.
- **Outcome** checkpoints at 1, 3, 7 and 14 days with cost per result, click-through rate, hook rate and frequency, each scored against the brand's own average and against similar campaigns, so a small café and a big brand are judged fairly.

Raw hourly numbers stay in Postgres; TuringDB gets the rolled-up checkpoints only, as the earlier plan recommends.

### Three speeds of learning

1. **Inside a running campaign (hours to days).** The app compares ads in each group as results arrive, and moves budget toward the likely winner using a method that weighs both the result and how sure it is (Bayesian, in the style of Thompson sampling). Losers are paused; the winner's traits seed 2 or 3 fresh versions in the test group.
2. **Across one brand's campaigns (weeks).** After each campaign the Analyst updates which hooks, formats, styles, personas and platforms win for this brand, writes plain-language Insight nodes with the ads that prove them, and commits them. The next campaign's Planner reads them first.
3. **Across brands (months).** Anonymous trait-to-result patterns by industry give new users sensible defaults on day one. This needs care: Meta's platform terms require a tech provider to keep each client's data separate and use it only at that client's direction, so results that come from Meta's API stay out of cross-brand learning until a lawyer has read the terms. The other platforms' terms need the same check.

### Grading the judge

Every ad carries a predicted score from the judge and, later, a real result. After each campaign the app measures how often the judge's top picks beat its rejected or lower-ranked ads, per platform and per persona. That number sets how much weight the judge gets next time against the history in TuringDB and against live testing, and it is shown to the team as the honest answer to "is Brox worth paying for?".

### Always keep exploring

One ad in every group, and about a fifth of concepts overall, deliberately tries something the brand has not tested. Without that, the loop only ever repeats early winners and stops improving.

### Explaining the learning to the user

Because every learned rule is a TuringDB commit, the weekly digest shows "what I learned this week" as a short list of changes with the evidence for each, and the user can switch off a rule they disagree with. Any ad opens to its full recipe: the brief, persona, references, prompt, model, judge score, the earlier winner it was based on, and how it did.

## Architecture and MVP tech stack

The MVP runs on four managed services and three small containers, with no cloud infrastructure to configure: a Vercel-hosted web app, Supabase for data, Inngest for background workflows, and, on Railway, TuringDB, the memory service in front of it and the demo Brox MCP server. Each has a free or low-cost starting tier and sets up in minutes.

### How the parts fit

&#91;embedded content: MVP architecture · workflows in the middle, two stores below\]

Every job passes through the workflow layer; the highlighted link is the learning loop, where TuringDB's past winners steer the next ads.

- **Web app** shows the screens and calls the app's own API routes.
- **Workflows** run every multi-step job as durable steps that retry on failure: onboarding (Firecrawl, brand card), making ads (Planner, Writer, Creative, Checker, Judge), publishing (one connector per platform), pulling results on a schedule, and learning (Analyst).
- **Connectors** share one internal interface (create, update, pause, report). Meta, Snapchat, Reddit and X call each platform's REST API; TikTok calls TikTok's MCP server through a standard MCP client. Vasa is reached the same way through its MCP server.
- **Supabase** is the source of truth: users, brands, campaigns, groups, ads, platform IDs, encrypted platform tokens, the rules table, raw metrics and generated media.
- **TuringDB** is the memory, reached only through a small memory service: the graph of traits, lineage, judge scores, outcomes and insights.

### Stack

| Layer | Pick | Why this one | Easy alternative |
| --- | --- | --- | --- |
| Web app and API routes | Next.js on Vercel | One project for screens and API; deploys from GitHub with no server setup | Remix or SvelteKit on Netlify |
| Interface kit | Tailwind and shadcn/ui, charts with Recharts | Fast to build a clean dashboard | Mantine |
| Database, sign-in, file storage | Supabase | Postgres, Google sign-in, file buckets with public links (Reddit and others fetch media from a URL), Vault for encrypting platform tokens, row-level security per user, all in one dashboard | Neon for Postgres plus Clerk for sign-in plus Cloudflare R2 for files |
| Background workflows and schedules | Inngest | Durable steps with retries, cron schedules for result pulls, and "wait for event" for fal's finished-job webhooks, running on Vercel with no queue to manage | Trigger.dev |
| Memory graph | TuringDB in a Docker container on Railway | TuringDB is self-hosted only; Railway runs a container from a template with a disk and one click | Fly.io |
| LLM | One frontier LLM API with vision and tool use, plus an embedding model | Plans, writes, tags traits, checks images, runs the stand-in judge | Any provider with the same features |
| Brand input | Firecrawl API | Website to brand kit | None needed |
| Creative | fal API (images, video, voice, music) and Vasa (PANO) MCP | Generation and design references | None needed |
| Pre-launch judge | Brox when available; the demo Brox MCP server until then | Picks the best ads per audience group | Skip the step |
| Email | Resend | Weekly digest and alerts | Postmark |
| Error tracking | Sentry | See failed publishes and API errors | Vercel's own logs |
| Memory service | Python FastAPI service beside TuringDB on Railway | TuringDB's official SDK is Python, and its vector indexes load from the server's disk | A thin TypeScript client on TuringDB's REST query endpoint, once its paths are confirmed |
| LLM toolkit | Vercel AI SDK with zod schemas | Structured output, streaming and embeddings with the provider as a setting | The provider's own SDK |
| Similarity search | pgvector in Supabase | Row-by-row inserts for the sameness check and phrase search; TuringDB vectors load only in bulk | TuringDB vector indexes rebuilt nightly |
| MCP | Official MCP TypeScript SDK, streamable HTTP | One client for Vasa PANO, the Brox demo server, real Brox and TikTok's server | None needed |
| Repo and tooling | pnpm workspaces and Turborepo on the current Node LTS | Fast installs and cached builds across the apps and packages | Nx |

Why not Supabase alone for workflows: its Edge Functions and scheduled jobs could run the simple parts, but making ads and publishing to five platforms are long, multi-step jobs that must retry one step without redoing the rest, which is what Inngest is for.

Results live in Postgres as described under "Database: how it is wired": raw responses, a normalised daily table and rollups. A time-series store such as TimescaleDB (available as a Postgres extension) only matters once many customers pull hourly data.

Keep the graph rebuildable from Supabase, as the earlier plan advises, so a TuringDB problem never takes the product down.

### Database: how it is wired

Supabase Postgres is the one source of truth. TuringDB holds the learning graph and is fed from Postgres, never the other way round, so the graph can always be rebuilt.

Core tables, each with a workspace\_id and row-level security:

- **Accounts:** workspaces, workspace\_members (user and role), brands, brand\_assets.
- **Connections:** ad\_connections, one row per platform account: platform, external account ID, name, currency, time zone, pixel, page or profile, scopes granted, token expiry, mode (demo or live) and a Vault secret ID. The token itself never sits in this table.
- **What the app makes:** campaigns, audience\_groups, ads and assets, at the app's own level, so one app campaign can span five platforms.
- **The ID map:** platform\_entities, one row per object created on a platform: platform, level (campaign, ad group or ad), the app object it belongs to, the external ID and its parent's, the platform's own status fields exactly as returned, the app's plain status, any review reason and the last sync time. Unique on platform, connection and external ID.
- **Publishing:** publish\_runs and publish\_steps, holding each request body, the response and its status. The "View API request" link reads from here.
- **Results:** metric\_pulls (a log of every report request), metrics\_raw (each response as returned, append only, partitioned by month), metrics\_daily (the normalised table), metric\_breakdowns\_daily (one row per breakdown value) and the dashboard rollups.
- **Rules and learning:** the rules table, metric\_map, model\_registry, prompt templates, benchmarks, fx\_rates, insights, suggested actions, usage\_costs, audit\_log and memory\_outbox.

metrics\_daily has one row per platform object, date and attribution setting, with the date in the ad account's own time zone. Its columns are the normalised metrics, the original currency, an amount in the workspace currency, a JSON column for metrics only that platform has, an is\_final flag and a source of demo or live. Pulls upsert on that key, so re-pulling a day replaces it rather than adding to it.

Reach is never added up across days or platforms, because the same person would be counted twice. It comes from separate lifetime or date-range pulls, and the all-platforms view shows reach per platform side by side.

The write path for results:

1. An Inngest job calls the connector's report method and stores the response in metrics\_raw.
2. normalise reads the metric\_map rows for that platform and API version (source field, target field, unit divisor) and upserts metrics\_daily. Field names are data, so a renamed field is a row change, not a code change.
3. The rollups for the affected campaigns and dates refresh, and Supabase Realtime tells open dashboards that new numbers are in.
4. The insight job runs on the new rows.
5. At each checkpoint (day 1, 3, 7 and 14) an outcome row goes into memory\_outbox.

The memory outbox. Every write meant for TuringDB (lineage, platform IDs, outcomes, judge scores, insights) is first a row in memory\_outbox, written in the same database transaction as the change it describes. An Inngest function sends pending rows to the memory service with an idempotency key, marks them done and retries failures. This closes a gap in the earlier wiring, where a TuringDB outage could lose a write, and it means the whole graph can be rebuilt by replaying the outbox into an empty graph.

Indexes: (workspace\_id, platform, level, date) on metrics\_daily, the external ID on platform\_entities, and pending rows on memory\_outbox. Dashboard queries read rollups, never raw rows.

### The learning loop, wired end to end

The path a lesson takes, and which part does each step:

1. **Recall at campaign start.** The Planner calls the memory service's /recall for the brand, audience group and platform, gets winning traits and insights, and adds similar past winners from pgvector. Both go into the plan prompt with their evidence.
2. **Lineage while making ads.** Each ad's concept, references, prompt template version, model, Brox scores and the user's edits go through the outbox into TuringDB.
3. **IDs at publish.** Each platform object becomes a PlatformAd node linked to its ad.
4. **Results.** Pulls fill metrics\_daily, as described above.
5. **The fast loop, in Postgres.** Every few hours a budget job reads metrics\_daily, runs Thompson sampling per audience group and writes suggested actions. Autopilot applies them only within the user's limits, and every change goes to audit\_log.
6. **Checkpoints.** At day 1, 3, 7 and 14 an outcome job scores each ad against the brand's own average and the benchmark for its platform and goal, records whether those numbers were final, and sends the result to /outcome.
7. **The slow loop.** When a campaign ends, the Analyst reads outcomes from TuringDB with the supporting numbers from Postgres, writes Insight nodes and grades the judge through /grade-judge, all committed as one TuringDB change.
8. **The next campaign.** Step 1 now returns the new insights, and the plan card says what changed and why.

Three guards keep the loop honest: no lesson is drawn from an ad that has spent less than about twice the target cost per result; an outcome is scored again when late conversions change a checkpoint; and demo and live data never share a TuringDB branch.

### Security

- **Sign-in and access:** Supabase Auth, with row-level security on every table based on workspace membership. The service role key is used only in server code and Inngest functions, never in the browser.
- **Platform tokens:** kept in Supabase Vault, with only the secret ID in ad\_connections. A database function that only the service role can call decrypts a token inside the Inngest step that needs it, and tokens are never logged. Refresh jobs renew tokens before they expire; X's refresh token changes on every refresh, and TikTok's consent lasts 30 days.
- **OAuth from tomorrow:** each sign-in uses a state value, and PKCE where the platform supports it, asks for the fewest scopes that let the app manage ads and read reports, and records the scopes granted.
- **Webhooks:** fal is checked with ED25519 signatures, Firecrawl with its HMAC, and the Inngest endpoint with Inngest's signing key. Old timestamps are rejected.
- **Internal services:** TuringDB runs with auth on and no public address. The memory service and the Brox demo server each need their own bearer token, and the memory service is reached over Railway's private network.
- **Abuse and cost:** rate limits on the app's API routes through Vercel's firewall rules, per-workspace concurrency in Inngest, and the cost cap per campaign.
- **Untrusted content:** scraped pages, competitor ads and twin answers go to the LLM as data, never as instructions, and the steps that read them have no tools that publish or spend. A website URL a user types is checked to be a public https address before the app fetches anything itself.
- **Media:** drafts stay in a private bucket with signed links. Only approved ad media goes to the public bucket, at unguessable paths, because platforms fetch media by URL.
- **Audit log:** every connection, publish, budget change, pause and Autopilot action is written to an append-only audit\_log with who or what made it.
- **Personal data:** twins are synthetic, no customer lists are uploaded in the MVP, and deleting a workspace deletes its Postgres rows, its stored files and its TuringDB graph.
- **Demo guard:** while a platform is in demo mode its live transport refuses to run, and a test fails the build if any code path reaches a real ad platform host.

## Integrations: how the app connects to each tool

Each integration below says how the app connects, how it authenticates, what it calls, where in the flow it runs and how the agent uses the results. Details were checked against each vendor's public docs on 12 December 2026; anything that couldn't be confirmed is marked.

### Firecrawl: the business and market map

- **Connection:** REST API v2 at `https://api.firecrawl.dev/v2` through the Node SDK (`npm install firecrawl`, `new Firecrawl({ apiKey })`). Header `Authorization: Bearer fc-…`. Server side only.
- **Calls:** `map` to list a site's pages; `startBatchScrape` for the chosen pages with `formats: ["branding", "markdown", "product", { type: "json", schema }]`; `scrape` with a `screenshot` format for the design read; `search` with `query`, `limit`, `sources` (web, news), `tbs` for recency, `location`, `includeDomains` (for example Reddit and review sites) and `scrapeOptions` to read the results in the same call.
- **Async pattern:** the batch is started with a `webhook`. The route `/api/webhooks/firecrawl` checks the `X-Firecrawl-Signature` header (an HMAC-SHA256 of the raw body) and sends an Inngest event; the workflow waits for it with a timeout and falls back to the SDK's `getBatchScrapeStatus`.
- **Caching:** Firecrawl's `maxAge` (default 2 days, up to 7) is set to 7 days for competitor pages. The app also keeps its own cache of results keyed by URL and formats.
- **Avoid:** `/v2/extract` was deprecated and scheduled for removal on 10 December 2026. Use the JSON format, or `/v2/agent` for open-ended research.
- **Limits:** per plan; the Hobby plan allows 100 scrape, map or search requests a minute and 5,000 credits a month, and Standard allows 500 a minute and 100,000 credits. Hobby is enough for the hackathon.
- **Unconfirmed:** the credit cost of the `branding` and `product` formats, and the exact status endpoint paths (the SDK handles them).

### Vasa PANO: design references

- **Connection:** the hosted MCP server at `https://mcp.vasa.works/mcp` over streamable HTTP, through the official MCP TypeScript SDK client (`@modelcontextprotocol/sdk`, `StreamableHTTPClientTransport`), with the header `Authorization: Bearer <PANO_API_KEY>`. The key is a personal key from the PANO account page. MCP access needs the Pro plan ($15 a month, with a 14-day free trial).
- **What it can do:** natural-language search with filters for style, colour, typography, mood, industry and category; a reference's full description (layout, hierarchy, type treatment, colour use and the key takeaway); similar references; the facet vocabulary; and palette tools that analyse, generate and suggest pairings.
- **Facets:** 18 categories (including Ad Creatives, Photography, Branding, Brand Style Guides, UI & Product, Website Styles, Data Visualization, Motion, Mockups), 28 styles, 13 colour classes, 9 typography classes, 11 moods and about 30 industries.
- **Unconfirmed:** the exact tool names, parameters and result fields aren't public; only `list_facets` appears in one source. So the client calls `tools/list` at startup, and a mapping file (`docs/pano-tools.json`) maps PANO's tools to the app's four functions: search, describe, similar and palette. The first build task with the trial key is to record the real tool schemas in that file. A renamed tool then needs a config change, not a code change.
- **How the agent uses it, per concept:**
  1. It builds a query from the concept and the brand's design profile: category Ad Creatives (or Photography for scenes), the brand's industry, a mood from the twins' feeling words, the brand's colour class and style, plus one sentence such as "bold product-first ad, dark, high contrast".
  2. It takes the top results, reads the full description of the best 3 to 5, and skips any that are too close to recent picks, so campaigns don't all look alike.
  3. An LLM turns those descriptions and tags into the visual spec: layout and focal point, text zones and type treatment for the overlay renderer, colour roles taken from the brand palette (with PANO's palette tool suggesting pairings), composition, lighting and mood. That spec goes into the fal prompt and the overlay template. Reference images are never sent to fal.
  4. The reference IDs and the spec are saved in TuringDB (Concept INSPIRED\_BY Reference), so the app learns which styles win for each audience.
- **Other uses:** the app's own design brief (see "The app's own design") and the brand palette check.
- **Terms:** references are for study and inspiration, images stay with their rights holders, and descriptions may not be reproduced in bulk. So the app caches only results it used, per workspace, for 24 hours, and never builds a mirror of the library.

### fal: images, video, voice and music

- **Connection:** `@fal-ai/client` on the server with `FAL_KEY`. Browser uploads go through `@fal-ai/server-proxy` at `/api/fal/proxy`, so the key never reaches the browser.
- **Pattern for every job:** an Inngest step calls `fal.queue.submit(modelId, { input, webhookUrl })` and gets a `request_id`. The route `/api/webhooks/fal` verifies the signature (headers `X-Fal-Webhook-Request-Id`, `X-Fal-Webhook-User-Id`, `X-Fal-Webhook-Timestamp`, `X-Fal-Webhook-Signature`; ED25519 keys from `https://rest.fal.ai/.well-known/jwks.json`, cached for no more than 24 hours; the signed message is the request ID, user ID, timestamp and the SHA-256 hex of the raw body, joined by new lines; reject timestamps more than 300 seconds off), then sends an Inngest event. The workflow waits for that event, matched on `request_id`, with a 10-minute timeout, and falls back to `fal.queue.status` and `fal.queue.result`. Use the status and result URLs the submit call returns, because hand-built URLs that include a model's sub-path fail.
- **Inputs:** the brand's product photos are uploaded once with `fal.storage.upload` (or served from the public Supabase bucket) and passed as `image_urls`. Outputs are copied to Supabase Storage straight away, because fal's default file retention isn't confirmed.
- **Starting models**, kept in the model registry so they can change without code (IDs and prices from fal's model pages):
  - Product-faithful edits for finalists: `fal-ai/nano-banana-pro/edit` (`prompt`, `image_urls` up to 14, `aspect_ratio`, `resolution`, `num_images`, `seed`; $0.15 an image).
  - Cheaper drafts: `bytedance/seedream/v5.5/edit` (from $0.03 an image, no seed) or `fal-ai/flux-2-pro/edit` (with seed).
  - Scenes without the product: `blackforestlabs/flux-3.1/text-to-image` ($0.03 to $0.28 an image).
  - Image to video: `fal-ai/kling-video/v3/standard/image-to-video` (`start_image_url`, `duration` 3 to 15 seconds, `generate_audio`; $0.084 a second without audio) as the default, and `fal-ai/veo3.1/image-to-video` (`aspect_ratio` 9:16, 4 to 8 seconds; $0.20 to $0.60 a second) for premium video.
  - Voice-over: `fal-ai/elevenlabs/tts/eleven-v3` ($0.10 per 1,000 characters, with timestamps for captions).
  - Music: `fal-ai/elevenlabs/music` (`music_length_ms`, `force_instrumental`; $0.60 a minute).
  - Background removal: `fal-ai/bria/background/remove` ($0.018 an image). Upscaling: `fal-ai/seedvr/upscale/image`.
  - Brand style model (later): `fal-ai/flux-2-trainer` on a zip of 10 or more brand photos, then `fal-ai/flux-2/lora` or its edit version.
- **Sizes:** `aspect_ratio` takes 9:16, 1:1 and 4:5 directly. No model offers 1.91:1, so those are made at 16:9 and cropped by the app's renderer.
- **Captions and text:** the app's own renderer burns in captions from the voice-over timestamps in the brand fonts. `fal-ai/workflow-utilities/auto-subtitle` is the fallback.
- **Rough cost of a standard campaign:** 3 audience groups with 8 cheap drafts each (about $1), 12 finalists at $0.15 (about $2) and three 5-second videos (about $1.30), so about $4 to $5 before voice and music. This is an estimate from list prices.
- **Unconfirmed:** default file retention, Seedance and some other prices, and the exact LoRA input shape on `fal-ai/flux-2/lora`.

### The LLM

- **Connection:** through the Vercel AI SDK (`ai` package) with the provider's adapter, so the provider and model are settings rather than code. Structured steps use the SDK's object generation with zod schemas (brand card, concepts, briefs, critic verdicts), chat edits use streaming text, and embeddings use its embed functions. Check the current AI SDK version's function names when building.
- **Requirements:** tool use, JSON-schema output, vision (for the critic and the screenshot read), prompt caching for the long brand context, a small fast model for sorting pages, the critic's first pass and twin answers, and an embedding model.
- **Model registry:** one row per task (page sorting, brand card, concepts, copy, critic, twin answer, insight), each with a fallback model.
- **Prompts:** versioned templates in Postgres with named variables. TuringDB records the template version behind every output.
- **Unconfirmed:** the provider is the team's choice.

### TuringDB, through the memory service

- **Why a memory service:** TuringDB's official SDK is Python (`pip install turingdb`, version 3.1), its REST paths aren't fully documented, and its vector indexes load from files on the server's disk. So `apps/memory` is a small FastAPI service in the same Railway project, talking to TuringDB over the private network and giving the web app typed endpoints.
- **TuringDB container:** image `turingdbai/turingdb` with a pinned tag (the docs mention both `latest` and `nightly`), started with `turingdb start -i 0.0.0.0 -p 6666 -turing-dir /data/turing -auth-on`, a volume at `/data/turing`, and `TURINGDB_AUTH_TOKEN` set. It is not exposed to the internet; only the memory service reaches it.
- **Graphs:** one graph per workspace (`CREATE GRAPH ws_<id>`), loaded on demand, for clean separation between brands.
- **Demo branch:** in demo mode the memory service creates one change per workspace (`CHANGE NEW`), keeps its ID in Postgres, checks it out for every write, commits, and never submits it. Real mode writes to main. Whether a long-lived change survives restarts isn't documented, so this is tested in milestone 1, and the fallback is a separate `ws_<id>_demo` graph.
- **Query language:** a Cypher subset with MATCH, CREATE, WHERE, ORDER BY, SKIP, LIMIT and SET. MERGE, DELETE, OPTIONAL MATCH, WITH, UNWIND, aggregations and query parameters aren't documented, so the memory service does upserts as a MATCH followed by a CREATE, computes aggregates in Python, and escapes values itself. Every node and edge needs a label, and queries return properties explicitly.
- **Endpoints:** `POST /lineage`, `POST /outcome`, `GET /recall` (what worked for a brand, audience group and platform), `POST /brox-run`, `GET /lineage/{ad_id}` for "How was this made?", `POST /grade-judge`, `POST /mode` (demo or real) and `GET /health`, all behind `Authorization: Bearer <MEMORY_SERVICE_TOKEN>`.
- **Vectors:** live similarity (the sameness check and phrase search) uses pgvector in Supabase, because TuringDB has no per-row vector insert. The memory service can rebuild TuringDB vector indexes nightly from files if graph-side similarity is needed.
- **Licence:** Business Source License 1.1. Its use grant needs checking before a commercial launch (listed under open items).

### Brox demo MCP server

- **Server:** `apps/brox-demo-mcp`, a Node service built with the official MCP TypeScript SDK and its streamable HTTP transport, deployed on Railway behind a bearer token. It offers the five tools from the Brox section with zod input schemas. `run_study` queues the work, and twins answer in parallel with the small LLM, within a concurrency limit. Twin profiles are generated once per audience group with a fixed seed and stored in their own Postgres schema.
- **Client:** `packages/integrations/brox` connects with the MCP client and `StreamableHTTPClientTransport` to `BROX_MCP_URL`, through the adapter that maps tool names and fields. Switching to real Brox means a new URL, token and mapping file.

### Ad platforms: demo connectors, configured properly

- **One interface for all five:** `connect`, `refreshToken, listAccounts, validate, buildRequests, create (paused), activate, pause, update, syncStatus`, `report` and `normalise`.
- **Only the transport is fake.** `validate` and `buildRequests` are real code that builds each platform's own request bodies from its object model and the rules table, so the demo shows the exact payload that would be sent, through a "View API request" link on the publish timeline. The demo transport stores the request, returns IDs in the platform's format and simulates review and rejection. The live transport is a stub until real accounts exist.
- **Per-platform config** in `packages/connectors/<platform>/config.ts` plus rules table rows: API and version, auth type and scopes, object names, objective names, field limits, rate limits and report fields. From the research files: Meta Marketing API v27.0 (campaign, ad set, ad creative, ad; Insights for reports); TikTok Marketing API v1.3, or TikTok's MCP server with 6 queries a second per tool and 30-day consent; Snapchat Marketing API (campaign, ad squad, creative, ad; about 20 requests a second per app); Reddit Ads API v3 (campaign, ad group, ad; a pixel for conversion goals; 60 report requests a minute); X Ads API v12 with OAuth 2.0 (campaign, line item, promoted post, card). Exact field names come from "Campaign connection and fields by platform" in `docs/`, and must be checked against each API reference before going live.
- **Demo sign-in:** an in-app sheet styled for each platform, saving connection rows with the same columns a live connection will have (account ID, currency, time zone, pixel, page or profile, and a token slot encrypted in Supabase Vault).
- **Rate limits:** the live transport will use per-platform throttles in Inngest. The demo transport honours the same limits, so timing looks real.

  Reporting: each connector's report method follows "How results are pulled" in the dashboard section, and its normalise method reads the metric\_map rows for its platform.

  Ad platform MCP servers: TikTok (business-api.tiktok.com/open\_mcp), Meta (mcp.facebook.com/ads) and X (ads-api.x.com/mcp) now run MCP servers whose tools mirror their APIs, including reporting tools such as TikTok's report\_integrated\_get and X's get\_account\_stats. The connectors use the REST APIs, because those are documented field by field. TikTok's connector can use either route behind the same interface, whichever access is approved first. On X, one app and user get one grant, so signing in through X's MCP server with the app's own credentials would cancel the app's token.

### Supabase and Inngest

- **Supabase:** Postgres with pgvector, Auth, Storage (a public bucket for ad media, because platforms fetch media by URL), Realtime for live progress on screen, and Vault for tokens. Row-level security per workspace on every table.
- **Inngest:** one function per pipeline (onboarding, generation, publish, results pull, learning, demo clock), using durable steps, `waitForEvent` for fal and Firecrawl webhooks, concurrency keys per workspace and per provider, throttles, retries and cron schedules.

## Speed, scale and reliability

The stack holds up on review: Next.js on Vercel, Supabase, Inngest and Railway are fast to build on and scale without servers to manage. Three changes came out of the review: a small Python memory service in front of TuringDB, pgvector in Supabase for live similarity search, and the Vercel AI SDK so the LLM provider can be swapped. Use pnpm, Turborepo and the current Node LTS.

### How every pipeline is built

- **Fan out.** Work per audience group and per ad runs as parallel Inngest steps, never one after another. Concurrency keys per workspace and per provider stop one big campaign from starving everyone else.
- **Show early, finish later.** Each step writes progress to a table that the screen follows through Supabase Realtime. The brand card shows before the market map, and images show before video.
- **Never hold a request open.** fal and Firecrawl jobs run through webhooks and `waitForEvent`, so no web request waits on a long job.
- **Cheap first, costly last.** Small models and cheap image models for drafts and twin answers; premium models only for finalists.
- **Cache what repeats.** Firecrawl's cache and the app's scrape cache, prompt caching for the brand context, PANO results for 24 hours, and stored embeddings.
- **Safe to retry.** Every step has an idempotency key made from its inputs, so a retry never generates or pays twice.
- **Timeouts, retries and fallbacks.** A timeout per call type (Firecrawl scrape 60 seconds, LLM 60 seconds, MCP 30 seconds, fal jobs 10 minutes), exponential backoff, and fast failure on validation errors. Each task in the model registry has a fallback model.
- **Cost caps.** Every call logs its cost to a usage table, and a campaign stops generating when it reaches its cap.
- **Visible failures.** Sentry, Inngest's run history, logs tagged with the run ID, and an admin timeline page per pipeline run.

### Speed targets

These are targets to measure against, not guarantees.

| Pipeline | Target | How |
| --- | --- | --- |
| Brand card | Under 45 seconds | Site map plus a parallel scrape of the 5 key pages |
| Full market map | Under 3 minutes, in the background | Competitors and searches in parallel |
| Campaign plan card | Under 15 seconds | One structured LLM call on the cached brand context |
| Brox round 1 | Under 90 seconds | 40 twins answering in parallel on a small model |
| Ads ready to review | Under 4 minutes for a standard campaign | Parallel fal jobs, cheap drafts, premium finalists, video after images |
| Publish (demo) | Under 20 seconds to Live | Pre-flight in milliseconds, simulated statuses |
| Dashboard load | Under 1 second | Daily totals computed ahead into their own table |

The web app is stateless and Inngest scales the workflows. For the MVP, one TuringDB container and one memory service are enough; both move to a bigger machine later without code changes.

## Everything adapts: nothing hardcoded per brand

The app has to work for any brand, goal and audience, and get better for each one as it is used.

- **Rules are data.** Platform rules, goal playbooks, copy frameworks, banned phrases (global and per brand), the model registry, prompt templates, benchmarks, insight rules and the industry list (using PANO's facets) are Postgres tables, seeded at setup and editable in an admin screen, with versions.
- **The brand profile drives everything.** The brand card, design profile, facts bank, buyer briefs, market map and creative settings feed every prompt. No screen or prompt assumes an industry.
- **Everything plugs in.** Ad connectors, the judge, image and video models, the scraper and design references each sit behind an interface. A new ad platform is a new connector plus rules rows; a new model is a registry row.
- **It learns per brand.** TuringDB recall is weighted by brand, audience group and platform; budget moves use Thompson sampling over ad traits; templates and frameworks carry win rates; the user's edits become voice preferences; and Brox's weight is set per sector from its track record.
- **It changes as it's used.** The business map refreshes weekly, competitor changes become insights, new audience groups are proposed from results, and the playbook adjusts to what works.
- **One code rule:** no conditions on brand names or industries anywhere in code. Industry-specific behaviour, such as special ad categories or sectors where the twins count for less, lives in rows.

## The app's own design

The product has to look as good as the ads it makes, because presentation is part of what wins attention. The coding agent designs the app before building screens.

1. **Direction from PANO.** Search PANO for references in the UI & Product, Website Styles, Website Sections, Data Visualization and Brand Style Guides categories, with moods such as Premium, Bold, Calm and Technical, in the Marketing and SaaS industries. Pick 10 to 15, read their descriptions, and write a design brief in `docs/design-brief.md`: personality, layout principles, type pairing, colour system, chart style and motion. The team approves the brief before screens are built.
2. **Design system.** Tokens in `packages/ui` for colour (light and dark), a type scale with a distinctive display font and a readable interface font (free licensed fonts), spacing, radius, elevation and motion timing. shadcn/ui components are restyled from these tokens, never left in their default look. Colour pairings are checked with PANO's palette tools and meet WCAG AA contrast.
3. **Assets from fal.** Hero art, onboarding illustrations, empty-state art and sample ad mockups are generated with fal in one consistent style and saved in the repo. PANO images are never used.
4. **Signature moments.** The brand card filling in live as the scrape lands; the market map; the ad gallery with each ad shown inside a phone frame in its platform's feed; the publish timeline with platform logos (official brand assets, used as each platform's guidelines allow); and the dashboard's verdict line. Motion uses the Motion library, and charts use Recharts themed with the tokens.
5. **Quality bar.** Every screen has designed empty, loading and error states, works on mobile, and is checked with screenshots against the brief at the end of each milestone.

## End-to-end demo

The demo is built into the app, not staged. A hidden `/demo` page lets the presenter reset the workspace, pick the seed, set the fast clock's speed, choose which platform rejects an ad, and show or hide API requests.

The script, about 7 minutes:

1. **Sign in** with a prepared account.
2. **Paste a real website.** Pick a brand with good public reviews, outside restaurants and politics, where simulated answers are weakest. The brand card fills in live, then Your market shows competitors and gaps, and Your buyers shows real buyer phrases.
3. **Answer the five questions and connect three platforms** through the demo sign-in sheets; the setup checklist ticks itself.
4. **Create a campaign in one sentence,** such as "sell our new product to young professionals, $500 budget". The plan card shows audience groups and the budget split.
5. **Brox round 1:** two weak angles are dropped, with twin quotes explaining why.
6. **Generation:** images arrive first, then video. "How was this made?" shows the facts, buyer phrases, PANO references, framework, prompt and model behind one ad.
7. **Side by side:** the same brief typed into a general chatbot next to the app's ad.
8. **Brox round 2 and Publish:** the top picks, the pre-flight check, the timeline per platform, one rejection fixed automatically, and the real API request the app would send.
9. **Fast clock:** 14 days play in 2 minutes. The dashboard shows the verdict and action cards, and Autopilot moves budget within the user's limits.
10. **Learning:** a second campaign is created, and it changes and says why, from what TuringDB learned on the demo branch.

**Fallback:** if a provider is slow on the day, a replay mode plays back a stored run of the same brand made earlier with the same real pipeline, and the page says it's a replay.

**Before the demo:** the PANO trial or Pro plan is active, Firecrawl credits and the fal balance are topped up, the memory service smoke test passes, and the chosen website has been run once.

## Going live tomorrow: connecting real ad accounts

Real accounts connect one platform at a time, through the per-platform mode setting, starting with the team's own accounts. The screens, workflows and tables stay the same; only the transport changes.

Steps for every platform:

1. Create the developer app and get API access, as listed below.
2. Set the callback URL to /api/oauth/\<platform>/callback on the live domain, and add the client ID and secret to the environment.
3. Build that platform's live transport: OAuth with a state value, token storage in Vault and refresh, the same request builders the demo uses, and report pulls through metric\_map.
4. Switch one workspace to live for that platform, connect, and read the ad accounts back.
5. Create a small campaign, left paused, read it back and compare its fields with the platform's ads manager.
6. Pull a report for an existing campaign and compare the numbers with the ads manager for the same dates and attribution window. Any difference is fixed in metric\_map, not in code.
7. Switch that workspace's TuringDB writes to the main branch.

Per platform:

- **Meta:** a Meta developer app of the Business type with the Marketing API added, and business verification started. Until App Review grants advanced access, only ad accounts where the team has a role on the app can connect, so start with the team's own. Permissions to confirm: ads\_management and ads\_read, plus business\_management and Page permissions for creatives. The ad account needs a payment method, a Page, a linked Instagram account and a pixel.
- **TikTok:** a TikTok for Business developer app with Marketing API access approved, then advertiser authorisation. The sandbox doesn't return the review status, so review states are tested on a real account. Spark Ads need the TikTok profile authorised, plus a pixel and a balance or payment method. If the MCP route is used instead, its consent lasts 30 days.
- **Snapchat:** an OAuth app created in Snapchat Business Manager with Marketing API access, the public profile, a Snap Pixel and a payment method.
- **Reddit:** API access for the Reddit Ads account, an OAuth app, a pixel or Conversions API events, and a payment method. Read the v3 API reference from a signed-in browser first, since it couldn't be opened in this research, and correct metric\_map and the status list from it.
- **X:** a developer app with Ads API access, OAuth 2.0 with PKCE and the scopes ads.read, ads.write and offline.access, and a funding source on the ad account. Use a separate app for X's MCP server if the team wants both, because a second sign-in with the same app cancels the first token.

Before the first live token: rotate any keys used during the hackathon, confirm row-level security with a second test user, and check that the audit log records the first real publish.

## Unverified items and open questions

Twenty-five things should be tested on a real account or answered by the team before building on them.

- [ ] Whether X's "Ads Project" setting grants Ads API access at once, or the access form is needed.
- [ ] That Reddit's API really needs no allowlisting for writes, and its headline and media limits. Reddit's API description could not be opened during this research.
- [ ] How Spark Ads work through TikTok's MCP server: whether the app must post the video to the user's TikTok profile first.
- [ ] Meta, Reddit and X daily budget minimums and text limits, for the rules table.
- [ ] Each platform's current objective names in the API version used.
- [ ] Snapchat public profile listing approval, to remove the paste step later.
- [ ] Brox access. Until then the demo Brox MCP server runs.
- [ ] Whether cross-brand learning is allowed under each platform's terms, starting with Meta's.
- [ ] Meta App Review and business verification, started early, because outside users can't connect Meta without them.
- [ ] Brox's answers to the five questions in the Brox section, above all whether twins can judge images and video, which decides how round 2 works.
- [ ] Published benchmark figures per platform, goal and industry for the results simulator, each with its source and date.
- [ ] Which fal image-editing models keep a real product photo exact, and whether fal's style training suits a per-brand style lock.
- [ ] Vasa PANO's real MCP tool names, parameters and result fields, recorded from tools/list with the trial key.
- [ ] Whether a TuringDB change that is never submitted survives restarts, and TuringDB's REST query paths.
- [ ] TuringDB's Business Source License use grant, before a commercial launch.
- [ ] The Firecrawl credit cost of the branding and product formats.
- [ ] Access rules for Meta's Ad Library and TikTok's Creative Center, for showing competitors' live ads later.
- [ ] How long fal keeps generated files by default.
- [ ] Reddit's report request body, field names, money units and status values, which came from data-connector docs because Reddit's own API reference wouldn't open.
- [ ] Whether every Reddit ad group needs a pixel, or only those with conversion goals.
- [ ] Meta v27's field list: whether the quality rankings and a ThruPlay count remain, and what the default attribution window is.
- [ ] TikTok's reporting rate limit, and whether the app gets allowlisted for async report jobs.
- [ ] X's conversion value field, the review status values for promoted posts, and whether the MEDIA metric group was retired.
- [ ] Snapchat's spend unit and the exact meaning of video\_views.
- [ ] Each platform's OAuth scopes, and the tool names on Meta's ads MCP server.

## Sources

- The team's two research files: "Ad platform API and MCP access" and "Campaign connection and fields by platform" (12 December 2026), and the whiteboard photo.
- [Ad campaign platform: product and architecture plan](<Earlier product and architecture plan.md>), the earlier plan for Firecrawl, fal, Vasa and TuringDB.
- [Segwise: Meta ads account structure in 2026](https://segwise.ai/blog/meta-ads-account-structure-2026)
- [Snap Marketing API: Campaigns](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- [Supermetrics: creating Snapchat campaigns](https://docs.supermetrics.com/docs/how-to-create-and-edit-snapchat-ads-campaigns)
- [VentureBeat on Brox, 6 May 2026](https://venturebeat.com/data/market-research-is-too-slow-for-the-ai-era-so-brox-built-60-000-identical-digital-twins-of-real-people-you-can-survey-instantly-repeatedly)
- [eMarketer on Brox, 13 May 2026](https://www.emarketer.com/content/brox-s-60-000-digital-humans-could-reshape-how-brands-predict-behavior)
- [fal docs: queue, webhooks and Next.js proxy](https://fal.ai/docs/documentation/model-apis/inference/queue.md)
- [Firecrawl docs: scrape API reference](https://docs.firecrawl.dev/api-reference/endpoint/scrape.md)
- [Vasa PANO: MCP setup](https://pano.vasa.works/mcp)
- [TuringDB docs](https://docs.turingdb.ai/commands)
- [Meta Marketing API: Insights](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights.md)
- [Meta Marketing API: Insights breakdowns](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns)
- [TikTok API for Business: basic report metrics](https://business-api.tiktok.com/portal/docs/basic-reports-supported-metrics/v1.3)
- [TikTok API for Business: data latency for reports](https://business-api.tiktok.com/portal/docs/data-latency-for-reports/v1.3)
- [TikTok for Business MCP server: available tools](https://business-api.tiktok.com/portal/docs/available-tools-in-tiktok-for-business-mcp-server/v1.3)
- [Snapchat Marketing API: measurement](https://developers.snap.com/marketing-api/Ads-API/measurement)
- [Snapchat Marketing API: rate limits](https://developers.snap.com/marketing-api/Ads-API/rate-limits)
- [X Ads API: analytics](https://docs.x.com/x-ads-api/analytics.md)
- [X Ads API: MCP server](https://docs.x.com/x-ads-api/mcp.md)
- [Airbyte: Reddit Ads connector (secondary source)](https://docs.airbyte.com/integrations/sources/reddit-ads)
- [Reddit for Business: web attribution](https://business.reddithelp.com/articles/Knowledge/Web-Attribution-Overview)
