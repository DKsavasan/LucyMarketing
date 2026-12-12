# Lucy

Lucy makes and runs ads for small businesses that have no marketing team. You paste your website, connect your ad accounts once and type one sentence. AI agents plan the campaign, make the ads and check them. You approve, publish to Meta, TikTok, Snapchat, Reddit and X with one click, and see the results in one place. What worked feeds the next campaign.

Today the ad accounts and results are simulated. [What is real and what is not](#what-is-real-and-what-is-simulated) is listed below.

Built for a hackathon on 12 December 2026. Some folders and packages still carry the working name, MarketOne.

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
  check --> people[Test audience]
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
| Test audience | Invented people react to each ad, and the weak ones drop out | [`apps/brox-demo-mcp`](apps/brox-demo-mcp) | Claude, over MCP. A stand-in for Brox |
| Publisher | Writes one campaign in each platform's own format, then follows the review | [`server/publish`](apps/web/src/server/publish), [`packages/connectors`](packages/connectors) | Plain code |
| Results | Puts five reports into one view and says what to do next | [`server/results`](apps/web/src/server/results) | Plain code, Claude for the wording |
| Memory | Keeps what each ad was made from and how it did, and gives lessons to the planner and creative team | [`apps/memory`](apps/memory), [`server/learning`](apps/web/src/server/learning) | TuringDB |

`server/` is short for `apps/web/src/server/`. Which model does which step is listed in [`supabase/seeds/40_models.sql`](supabase/seeds/40_models.sql), and every prompt is in [`supabase/prompts`](supabase/prompts).

## What is real and what is simulated

The demo uses IKEA as an example. IKEA is not a customer or a partner.

| Real | Simulated |
| --- | --- |
| On 12 December 2026 Lucy read 14 pages of ikea.com/gb and found 20 products and 79 facts in 76 seconds | The ad accounts. No platform is connected and no money is spent |
| Competitors and buyer quotes, read from the web the same day | Publishing and ad review. Lucy builds each platform's request but does not send it |
| The ad pictures and the two short films are made by AI models on fal | The test audience. Its people are invented, and marked so on screen |
| The memory runs on a real TuringDB database | Results. They come from [`packages/simulator`](packages/simulator), or from sample data in the demo |

## Run the demo

The demo is a prepared walkthrough in the browser. It needs no keys, no database and no internet once installed. You need Node 22 or newer and pnpm 9.

```bash
pnpm install --filter "@marketone/showcase..."
pnpm --filter @marketone/showcase dev
```

Open <http://127.0.0.1:3400/?auto=1> and it plays by itself. Without `?auto=1` you click through it.

Keys: right and left arrow change the scene, `R` replays it, `P` turns hands-free on or off, `Space` pauses, `.` shows all scenes.

IKEA's logo and product photos belong to IKEA and are not in this repository, so a cloned copy shows empty places where they go.

## Run the app

You also need Docker, the [Supabase CLI](https://supabase.com/docs/guides/local-development) and [uv](https://docs.astral.sh/uv/). Built and run on macOS; Linux has not been tried.

```bash
pnpm install
INTEGRATION_DOUBLES=1 pnpm dev
```

Open <http://localhost:3200> and sign up with any email address; it stays on your machine. [`scripts/dev.sh`](scripts/dev.sh) starts the local database, the memory, the test audience, the job server and the web app. The first start takes a few minutes. Ctrl-C stops everything except the database.

`INTEGRATION_DOUBLES=1` uses canned answers, so it costs nothing. For real answers, copy `.env.example` to `.env`, fill in the four keys at the top and run `pnpm dev`; those services charge for use. Add the email you sign up with to `ADMIN_EMAILS` in `.env` to open `/demo`, where you can play two weeks of simulated results in two minutes.

## What is in each folder

| Folder | What it holds |
| --- | --- |
| `apps/web` | The app: screens, agents and background jobs (Next.js, Inngest) |
| `apps/showcase` | The demo walkthrough (Vite) |
| `apps/memory` | The memory service in front of TuringDB (Python, FastAPI) |
| `apps/brox-demo-mcp` | The simulated test audience, as an MCP server |
| `packages/core` | Shared types and the maths: budgets, rules, insights |
| `packages/connectors` | One connector per ad platform |
| `packages/integrations` | Clients for Claude, fal, Firecrawl, Vasa PANO, the memory and the test audience |
| `packages/renderer` | Sets the words on pictures and puts films together |
| `packages/simulator` | Makes believable ad results from published ad prices |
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

The tests cover budgets, platform rules, the requests for all five platforms, the simulator, picture and film rendering, the agents with canned answers, and that one business cannot see another's data.

## Not finished

- Real ad accounts: signing in to a platform and sending ads are not built. The live connectors refuse with a clear message.
- The IKEA campaign was taken through the app's own agents with paid services as far as ads ready for approval, with pictures only and without the test audience. The finished pictures and films in the demo were made separately with fal.
- Publishing, results and learning have only been tested with simulated accounts.
- Real Brox is not connected.
- One of the 994 package tests fails: it checks a list of prompt files, and the newest prompt is not on the list yet.
