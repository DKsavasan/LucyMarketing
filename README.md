# Lucy

**One sentence. Every platform. Better every time.**

**[app.heylucy.app](https://app.heylucy.app)** (sign-up is by invitation for now)

Lucy is the ad team for people who don't have one: solo founders, creators and small teams. Paste your website, connect your ad accounts once and type one sentence. Lucy's agents plan the campaign, make the ads and check every claim. You approve, and one click turns it into a campaign on Meta, TikTok, Snapchat, Reddit and X. Results come back to one place, and what worked goes into the next campaign.

## Why

Running ads today means five ad managers, five sets of rules, five report formats and an agency to handle them. Small teams have none of that. AI tools can write an ad, but they don't know what is true about your business, what your buyers say, or whether the last ad worked. Lucy does.

## What you get

- **Your brand, learned from your website.** Products, prices, facts, colours and voice, each with the page it came from. Even the app takes on your colours.
- **Your market.** What competitors promise, what buyers really say, and the gap nobody fills.
- **A plan from one sentence.** Audiences, platforms, dates and budget, with a reason for each choice.
- **Ads made for each platform.** Words, pictures and film shaped to how people use each app, instead of one ad resized five times.
- **Proof behind every claim.** Nothing goes out that your own website doesn't back up.
- **Changes in plain words.** "Make the room feel more lived in" is enough.
- **One click to publish.** Lucy writes each platform's own format, follows the review and fixes an ad that gets turned down.
- **One view of results.** The same measures across all platforms, a clear verdict and the next best move.
- **A memory.** Every ad's ingredients and results are kept, so each campaign starts smarter than the last.

## How the agents do the work

```mermaid
flowchart TD
  site([Your website]) --> brand[Brand agent]
  site --> market[Market agent]
  ask([One sentence]) --> plan[Planner]
  brand --> plan
  market --> plan
  plan --> make[Creative team]
  make --> check[Checker]
  check -- not true, or breaks a rule --> make
  check --> people[Audience panel]
  people --> you([You approve])
  you --> pub[Publisher]
  pub --> five[Meta, TikTok, Snapchat, Reddit, X]
  five --> results[Results and advice]
  results --> memory[(Memory)]
  memory --> plan
  memory --> make
```

| Agent | What it does | Where | Powered by |
| --- | --- | --- | --- |
| Brand | Reads the website: products, prices, facts, colours, voice | [`server/brand/scan.ts`](apps/web/src/server/brand/scan.ts) | Firecrawl, Claude |
| Market | Finds competitors, what buyers say, and gaps nobody fills | [`server/brand/market.ts`](apps/web/src/server/brand/market.ts) | Firecrawl, Claude |
| Planner | Turns one sentence into audiences, platforms, dates and budget | [`server/plan`](apps/web/src/server/plan) | Claude, plain code for the money |
| Creative team | Ideas, words, pictures and film | [`server/generation`](apps/web/src/server/generation), [`packages/renderer`](packages/renderer) | Claude, fal, design references from Vasa PANO |
| Checker | Matches each claim to a fact, and each ad to the platform's rules | [`generation/critic.ts`](apps/web/src/server/generation/critic.ts), [`core/src/engine/rules.ts`](packages/core/src/engine/rules.ts) | Claude, plain code |
| Audience panel | Simulated buyers react to each idea before any money is spent, and the weak ones drop out | [`apps/brox-demo-mcp`](apps/brox-demo-mcp) | Claude, over MCP |
| Publisher | Writes one campaign in each platform's own format, then follows the review | [`server/publish`](apps/web/src/server/publish), [`packages/connectors`](packages/connectors) | Plain code |
| Results | Puts five reports into one view and says what to do next | [`server/results`](apps/web/src/server/results) | Plain code, Claude for the wording |
| Memory | Keeps what each ad was made from and how it did, and passes the lessons on | [`apps/memory`](apps/memory), [`server/learning`](apps/web/src/server/learning) | TuringDB |

`server/` is short for `apps/web/src/server/`. Which model does which step is listed in [`supabase/seeds/40_models.sql`](supabase/seeds/40_models.sql), and every prompt is in [`supabase/prompts`](supabase/prompts). Budgets, rules and results are worked out in plain code, so a model never does the maths.

## Built with

Next.js, React and Tailwind for the app. Supabase for accounts and data, with every business kept separate. Inngest for the agents' background work. TuringDB for memory. Claude, fal, Firecrawl and Vasa PANO for reading, writing, pictures and design.

## Run it

You need Node 22 or newer, pnpm 9, Docker, the [Supabase CLI](https://supabase.com/docs/guides/local-development) and [uv](https://docs.astral.sh/uv/).

```bash
pnpm install
cp .env.example .env      # fill in the four keys at the top
pnpm dev
```

Open <http://localhost:3200> and sign up. [`scripts/dev.sh`](scripts/dev.sh) starts the database, the memory, the audience panel, the job server and the app. To try it without keys or cost, run `INTEGRATION_DOUBLES=1 pnpm dev`, which uses canned answers.

## What is in each folder

| Folder | What it holds |
| --- | --- |
| `apps/web` | The app: screens, agents and background jobs |
| `apps/memory` | The memory service in front of TuringDB (Python, FastAPI) |
| `apps/brox-demo-mcp` | The audience panel, as an MCP server |
| `packages/core` | Shared types and the maths: budgets, rules, insights |
| `packages/connectors` | One connector per ad platform |
| `packages/integrations` | Clients for Claude, fal, Firecrawl, Vasa PANO, the memory and the audience panel |
| `packages/renderer` | Sets the words on pictures and puts films together |
| `packages/simulator` | A practice ad market for trying campaigns without spending |
| `packages/ui` | The design system |
| `supabase` | Database tables, starting data and prompts |
| `deploy` | Scripts that put the app online |
| `docs` | The plan, the platform research and the design brief |

## Tests

```bash
pnpm --filter "./packages/*" --no-bail test         # no keys or database needed
bash -c 'source scripts/env.sh && pnpm test'        # everything in TypeScript, needs the local database
cd apps/memory && uv run pytest                     # starts its own TuringDB
```

They cover budgets, platform rules, the requests for all five platforms, picture and film rendering, the agents, and that one business can never see another's data.

## Status

Lucy is in active development. Ad accounts run in test mode today, so no real money is spent. Live publishing comes next, platform by platform.
