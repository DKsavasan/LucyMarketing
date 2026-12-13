# Lucy

**One sentence. Every platform. Better every time.**

**[app.heylucy.app](https://app.heylucy.app)** (sign-up is by invitation for now)

Lucy is the ad team for people who don't have one.

Solo founders, creators and small teams compete for the same attention as companies with agencies, but they can't afford the people, the tools or the months of trial and error. With Lucy, they type one sentence and get a marketing team that gets better every time they use it.

## How it works

1. **Share your website,** or just a link and a few photos. Lucy learns your brand, your products, your buyers and the gaps your competitors have missed.
2. **Type one sentence,** such as "get more bookings this month for £10 a day".
3. **Her agents take over.** They plan the audience and budget, write the copy, create the images and films, and shape every ad for how people really behave on Meta, TikTok, Snapchat, Reddit and X.
4. **The ideas are tested before you spend anything on ads.** Brox AI tries them on an audience of digital twins, and Lucy checks every claim against your own facts, so only the strongest, truthful ads go forward.
5. **You approve and publish everywhere in one click.** You connect your ad accounts once. Lucy writes each platform's own format, follows the review and fixes an ad that gets turned down.
6. **You see what each sale costs and what to do next,** in plain words and in one place. Within the limits you set, Lucy moves budget towards what's working and replaces what isn't.
7. **Lucy remembers.** Every campaign teaches her what your customers respond to, on which platform and why, so the next one starts smarter.

## What you gain

- **Less wasted spend.** Weak ideas drop out before you pay to show them, and budget follows what sells.
- **Hours back every week.** One sentence and one click replace five ad managers, five sets of rules and five reports.
- **Agency-level marketing** for anyone with something worth selling.
- **Knowledge your business owns.** What works for your customers is kept and grows with every campaign.

## What makes Lucy different

AI tools can write an ad, but they don't know what is true about your business, what your buyers say, or whether the last ad worked. Lucy does.

- **She knows your brand.** Products, prices, facts, colours and voice, each with the page it came from. Even the app takes on your colours.
- **She knows your market.** What competitors promise, what buyers really say, and the gap nobody fills.
- **She explains herself.** Every audience, platform and amount in the plan comes with a reason, and every ad shows how it was made.
- **She makes ads for each platform,** not one ad resized five times.
- **She only says what's true.** Every claim is matched to a fact about your business.
- **She takes feedback in plain words.** "Make the room feel more lived in" is enough.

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
  check --> people[Audience panel, Brox AI]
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
| Audience panel | Digital twins of your buyers react to each idea before any money is spent on ads, and the weak ones drop out | [`apps/brox-demo-mcp`](apps/brox-demo-mcp) | Brox AI, over MCP (simulated with Claude today) |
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

Lucy is in active development, and this page describes where she is heading.

- **Working today, still being improved:** reading your website and market or starting from your own words, planning, making and checking ads, and the app around them.
- **Simulated today:** ad accounts, publishing, results and the Brox AI audience. No real ad money is spent.
- **Next:** live publishing, platform by platform, and the live Brox AI connection.
