
# Ad campaign platform: product and architecture plan
 · 
## Summary
The product is an AI marketing team in a box: a user pastes their website, and the app returns a brand kit, a first campaign ready to post everywhere, and a dashboard that gets smarter with every post.
Four tools carry the work:
- Firecrawl reads the business. It scrapes the site and returns the logo, colours, fonts and page text, which an LLM turns into a brand profile: what they sell, who to, and in what voice.
- fal makes the creative. One API key reaches 1,000+ image, video and voice models, so each platform gets its own size and format.
- Vasa raises the design quality. Its PANO library of over 70,000 curated design references, tagged by style, colour, mood, typography and industry, gives the AI a professional reference point before it generates, so ads look designed rather than generic.
- TuringDB remembers and learns. Every brand, audience, campaign, post, prompt, model and result becomes a connected graph with git-style history, so the app can show how each ad was made and steer the next one toward what worked.
The winning idea is the learning loop. Agencies win because they remember what worked across many clients; this app does the same automatically for one-person businesses, and explains it in plain words.
The design rule is one main action per screen. The user approves or tweaks; the app does the marketing thinking.
## What the app offers
The app has three screens and one chat box: Brand, Campaigns and Results, with a single text box on every screen where the user says what they want in their own words.
### Onboarding in four steps
- Paste your website (the only field). Firecrawl reads it while a progress line says what it found: "Found your logo, 3 colours, 14 products."
- Check your brand card. One card shows name, what you sell, who you sell to, voice (for example "warm, local, a bit cheeky"), colours, fonts and logo. Every line is editable in place; one button: Looks right.
- Connect where you post. One button opens a single sign-in sheet listing the networks. Skippable: the user can download posts instead.
- Get your first campaign. The app proposes one campaign built from the site (a launch, an offer, a seasonal hook) with posts already sized for each network. One button: Publish everywhere.
The target: a brand-new user goes from URL to a live, multi-network campaign in a few minutes, with three button presses.
### Create
- Goal in plain words. "Get more bookings for Saturday brunch." The app turns that into an objective, audience, offer, message angle and a posting plan.
- One brief, many formats. Copy, images and short video are generated per network: a 9:16 reel for TikTok and Instagram, a 1:1 image for Facebook, a text-first post for X and LinkedIn, a community-style post for Reddit.
- Variants by default. Each post comes in 2 to 3 versions so the app can learn which angle wins. The user sees the recommended one first, with a one-line reason.
- Edit by talking. "Make it more premium", "use a photo of the shop", "shorter". No design tools.
### Publish
- One button: Publish everywhere, or Schedule, where the app picks the best time per network from past results.
- Pre-flight check runs silently: size, character limits, hashtags, link rules and each network's ad policy. It only speaks up when something would fail.
### Track
- One number on top: the result the user asked for (clicks, bookings, followers, sales), not a wall of charts.
- A plain-language feed of insights: "Short videos with your team on camera got 3x the clicks of product photos. I'll make more of those."
- Next-move cards: "Boost this post", "Repost on Friday", "Turn this into a new campaign". One tap each.
### Intelligence layer (the part agencies charge for)
- Brand memory: voice, visuals and past winners shape every new draft, so output gets more "them" over time.
- What works for businesses like you: before a user has data of their own, the app borrows patterns from similar brands, audiences and networks (anonymised).
- "How was this made?" Every post opens to its recipe: the brief, the prompt, the model, the past winner it was based on, and how it performed.
- Weekly digest: one message with what worked, what didn't, and the next campaign already drafted.
## How each tool fits
Each tool has one clear job in the pipeline; an LLM (any frontier model) is the glue that plans, writes copy and writes prompts for fal.
### Firecrawl: from URL to brand profile
- Map and crawl the site (home, about, team, products, pricing, blog), capped at around 20 to 50 pages for speed.
- Branding format on the home page returns the logo, favicon, OG image, colour palette (primary, secondary, accent, background, text), font families and sizes, spacing and button styles. It does not return tone, so the LLM adds that.
- JSON format with a schema pulls structured facts from each page: business type, products and prices, locations, team members and roles, testimonials, offers, calls to action.
- Product format grabs product names, prices and variants without an LLM call, useful for shops.
- LLM synthesis reads the markdown and writes the brand profile: one-line positioning, audiences, voice (3 adjectives plus do and don't words), key messages, proof points, and the team people who could front content.
- Optional competitor scan: Firecrawl Search finds 3 to 5 similar businesses and runs the same extraction, so the app can say "your rivals all lead with price; you can lead with quality".
- Change monitoring: a re-scrape every few weeks spots a new product or offer and suggests a campaign for it.
Output: a Brand node in TuringDB, the logo and site images in file storage, and a brand kit the user confirms once.
### LLM plus fal: from brief to creative
- Planner turns the goal into a campaign plan: objective, audience, angle, offer, networks, schedule, and 2 to 3 variants per post.
- Copywriter writes per-network copy within each network's limits, in the brand voice, using past winners as examples.
- Art director writes a fal prompt per asset, carrying the brand colours, style cues from matching Vasa references and, where useful, the site's own photos as image inputs.
- fal generates through its queue with webhooks, so many assets run in parallel and the app is told when each is done:
- Images and ad graphics: Nano Banana 2 or Pro (strong with text and edits), FLUX 2 or FLUX Kontext (style and reference edits), Recraft V4 (vector-style brand graphics).
- Short video: Kling 3.0, Veo 3.1 or LTX-2, from a still or a script.
- Voice-over and music: MiniMax Speech or Chatterbox TTS, Beatoven or ElevenLabs Music.
- Brand check: a vision-capable LLM looks at each output against the brand kit (colours, logo use, text spelling, policy issues) and regenerates if it fails.
- Resize and format: each asset is cut to 1:1, 4:5 and 9:16 and converted to what each network accepts (Instagram takes JPEG only).
Every call logs the prompt, model, seed, settings, cost and output URL. That record is what makes the learning loop and the "How was this made?" view possible. fal returns media as CDN links, so the app copies finished files into its own storage before publishing, because networks fetch the file from a public URL.
### Vasa: design references that raise the visual bar
Vasa's PANO is a library of over 70,000 curated design references (branding, UI, editorial, illustration, photography, fonts), each with a written description and tags for style, colour, mood, typography and industry. AI tools reach it through a hosted MCP server with a per-account API key, which can search the catalogue, fetch item details and work with colour palettes.
It fixes the main weakness of AI ads, a generic look, by giving the Creative agent a professional reference point before it writes a prompt:
- At onboarding, search references by the brand's industry and mood. If the site's own design is weak, offer a refreshed palette and type pairing on the brand card, accepted with one tap.
- Before each asset, pull 3 to 5 references that match the brand, the network format and the campaign angle. The Creative turns their tags and descriptions (layout, colour, typography, mood) into the fal prompt and checks the palette against the brand kit.
- In the Checker, judge each output against the chosen references as well as the brand kit.
- In TuringDB, link each post to the references it followed, so the app learns which design styles win for each industry and network.
Use the references to guide style only. PANO states that its imagery stays the property of its rights holders and is for study and reference, so its images should not be fed into fal as inputs or appear in ads. Access needs a Pro plan after a 14-day free trial (PANO).
### Publishing: one button, many networks
Two routes, and the hackathon should take the first:
- An aggregator API such as Ayrshare. One integration posts to 14 networks, including Facebook, Instagram, X, LinkedIn, TikTok, Reddit, Threads, YouTube and Pinterest, with per-user profiles, webhooks and post analytics. It saves weeks of app reviews.
- Direct network APIs later, for control and margin.
|
Network | 
Direct route | 
What to know | 
|
Instagram | 
Graph API content publishing | 
Professional accounts only; 100 API posts per 24 hours; JPEG images, reels, carousels, stories | 
|
Facebook | 
Pages API | 
Page token and Meta app permissions | 
|
X | 
X API, pay per use | 
About $0.015 per post, $0.20 per post with a link | 
|
TikTok | 
Content Posting API | 
Posts stay private until the app passes TikTok's audit | 
|
LinkedIn, Reddit | 
Their own APIs | 
Reddit communities have strict self-promotion rules | 
Organic posting comes first. Paid boosting (Meta Marketing API, TikTok Ads, Google Ads) is a later step, because it needs ad accounts, billing and a further review.
### Metrics ingestion
- A scheduler pulls metrics for each live post at 1 hour, 24 hours, 3 days and 7 days, then weekly. Webhooks from the aggregator trigger extra pulls.
- Raw numbers (impressions, reach, likes, comments, shares, saves, clicks, video watch time, follower change) land in a time-series table.
- A rollup job writes one summary score per post into TuringDB at each checkpoint, normalised against that account's own average, so a small café and a large brand are judged fairly.
- UTM tags on every link, plus an optional pixel or Shopify connection, tie posts to real outcomes (visits, bookings, sales), which is the number the user cares about.
## Where TuringDB adds value
TuringDB should be the app's memory: one graph of every brand, audience, campaign, post, creative choice and result, so the AI can answer "what worked for businesses like this one, on this network, for this audience" in a single query.
It suits this job for four reasons, all from its own docs:
- Graph with Cypher queries, including multi-hop paths, MERGE and aggregations (count, avg, percentiles), so "brand to similar brands to their best posts" is one query.
- Built-in vector search (kNN over embeddings) that feeds straight into graph traversal, so the app can find similar brands or posts by meaning, then walk to their results.
- Git-style versioning: every write is a commit inside a change (like a branch), changes are submitted to main, and any past commit can be checked out and queried. That gives full lineage and "time travel" for free.
- Fast in-memory columnar engine with a Python SDK that returns tables, plus a browser visualiser for showing the graph in a demo.
### The graph model
Nodes, grouped by what they describe:
- Who: Brand, Product, TeamMember, Competitor, Industry, Audience (persona).
- What was made: Campaign, Post (one variant on one network), Asset (image, video, voice), Prompt, Model (for example Kling 3.0), Run (one generation call with seed, settings, cost), Reference (a Vasa design reference with its style, mood and palette tags).
- Creative traits: Hook (question, offer, story, testimonial), Format (reel, carousel, single image, text post), Style (photo, illustration, UGC look), CTA, Tone. An LLM tags every post with these when it is made.
- Where and when: Platform, TimeSlot.
- Results: Outcome (a scored checkpoint: 24 hours, 7 days) and Insight (a learned rule in plain words).
The key relationships:
- Brand SELLS Product, TARGETS Audience, IN Industry, SIMILAR_TO Brand.
- Campaign FOR Brand, AIMS_AT Audience; Post PART_OF Campaign, ON Platform, USES Hook, Format, Style, CTA.
- Post MADE_FROM Asset; Asset PRODUCED_BY Run; Run USED Prompt and Model.
- Prompt INSPIRED_BY an earlier winning Post (the learning link) and FOLLOWS a Vasa Reference (the design link).
- Post SCORED Outcome; Insight SUPPORTED_BY the Posts that prove it.
### Three features it powers
1. "How was this made?" (lineage). Any post opens to its full recipe by walking back through the graph: brief, audience, angle, prompt, model, seed, the past winner it borrowed from, and its results. Because every generation is a commit, the app can also show the brand profile and the learned rules exactly as they were on the day the ad was made.
2. The learning loop. Before generating, the planner asks the graph three questions:
- Which past posts of this brand, on this network and for this audience, scored best, and which traits did they share?
- With little history: which brands are most similar (vector search on the brand profile), and which traits win for them on this network?
- Which traits have we not tried yet?
The answers become concrete instructions: "use a question hook, a 9:16 video with a person on camera, under 12 words of text". Most variants follow the winners; one variant always tests something new, so the app keeps learning instead of repeating itself. When results come in, scores flow back onto the traits, and Insights are created or updated.
3. Insights the user can trust. Aggregations over the graph turn into plain sentences with evidence: "Reels with your team on camera got your best click rate in 6 of 8 posts". Each insight links to the posts behind it. Learned rules are commits, so the weekly digest can show "what I learned this week" as a short diff, and the user can undo a rule they disagree with.
Two extra uses worth having:
- Drafts as changes: a campaign in progress lives in its own change, and publishing submits it to main. Discarded ideas never pollute the learning data.
- Cross-customer patterns: anonymised trait-to-result links across all brands in an industry give new users good defaults on day one. This is the agency-scale memory a small business can't build alone.
### Where a graph database is not the right fit
- Raw metrics over time. Hourly likes and views per post are a time series; keep them in Postgres (with TimescaleDB) or ClickHouse, and write only rolled-up scores into the graph. TuringDB writes go through change, commit and submit, so many tiny writes per minute are the wrong pattern.
- Accounts, billing, OAuth tokens and schedules. Ordinary relational data; Postgres is simpler and safer.
- Media files. Object storage (S3 or similar) with a CDN; the graph only holds links.
- Job queues. A queue or workflow engine handles retries; the graph is not a queue.
- Operational caveats. The docs describe self-hosting only (package, Docker or server), under a Business Source License, so the team runs it. A few query limits apply (for example the vector in VECTOR SEARCH must be written inline, and LIMIT takes a literal number), so the app should build these queries server-side. The speed figures are the vendor's own benchmarks. Keep the graph rebuildable from Postgres so a bad day for the graph is not a bad day for the product.
## Architecture
The app is a thin web front end over one orchestrator that runs a team of AI agents; Postgres is the source of truth and TuringDB is the memory that learns.
Everything the user does goes through the orchestrator. The highlighted path is the learning loop: scored results in TuringDB steer the Planner's next campaign.
Agents are steps in a workflow, each with a clear input and output, not free-roaming bots. That keeps costs, failures and retries predictable.
### The five flows
- Onboard. The Brand agent sends the URL to Firecrawl (branding, JSON and product formats). The LLM writes the brand profile. The profile goes to Postgres; Brand, Product, TeamMember and Competitor nodes go to TuringDB as the first commit; logo and photos go to file storage.
- Create. The Planner reads the brand and asks TuringDB what worked, then plans the campaign and its variants. The Writer drafts copy, the Creative pulls matching Vasa references and writes fal prompts and submits jobs to fal's queue, and fal's webhooks report each finished asset. The Checker reviews every asset against the brand kit and policy. All of it is recorded in a TuringDB change: Runs, Prompts, Models, Assets and Posts with their traits.
- Publish. The user taps Publish everywhere. The Publisher sends each post through the posting service at its chosen time, stores each network's post ID, and submits the TuringDB change to main.
- Track. The scheduler wakes the Analyst at 1 hour, 24 hours, 3 days and 7 days after each post. Raw metrics go to the metrics store; a rollup writes one normalised Outcome score per checkpoint into TuringDB.
- Learn. The Analyst updates which traits win for this brand, audience and network, writes or updates Insight nodes, and commits them. The weekly digest reads these, and the next Create starts from them.
### Stack at a glance
|
Layer | 
Component | 
Job | 
|
Front end | 
Mobile-friendly web app | 
Three screens, one chat box, live progress while agents work | 
|
Orchestration | 
API service plus a durable workflow engine (for example Temporal or Inngest) | 
Runs agent steps, retries failures, schedules metric pulls | 
|
Intelligence | 
A frontier LLM with vision and tool calling, plus an embedding model | 
Plans, writes, tags traits, checks brand fit, writes insights; embeddings power similarity search | 
|
Brand input | 
Firecrawl | 
Scrape, crawl, branding, JSON extraction, search | 
|
Creative | 
fal and Vasa (PANO) | 
Image, video, voice and music models through its queue and webhooks; Vasa's PANO supplies curated design references and palettes through its MCP server | 
|
Publishing | 
Aggregator API (for example Ayrshare), direct network APIs later | 
Account connection, posting, post analytics | 
|
Source of truth | 
Postgres | 
Users, brands, campaigns, network tokens, schedules, billing | 
|
Metrics | 
TimescaleDB or ClickHouse | 
Raw engagement numbers over time | 
|
Files | 
Object storage plus a CDN | 
Logos and generated media, with public links networks can fetch | 
|
Memory | 
TuringDB (self-hosted server) | 
Graph of brands, posts, traits, lineage, outcomes and insights, with vector search | 
## Hackathon MVP, roadmap and risks
The hackathon build should prove one loop end to end: URL in, brand kit, campaign generated, posted, scored, and a visibly better second campaign.
### Hackathon MVP
- Paste URL: Firecrawl branding plus JSON extraction, LLM writes the brand card, user confirms
- Goal box: planner and copywriter produce one campaign with 2 variants per network
- fal images in brand style (one image model), guided by Vasa references for layout, palette and type, plus one short video if time allows
- Publish to 2 or 3 networks through an aggregator (X, LinkedIn, Facebook or Instagram); TikTok and Reddit come later
- TuringDB graph with the model above, writing every run and post as commits
- "How was this made?" panel that walks a post's lineage, plus the TuringDB visualiser for the demo
- Learning loop demo: seed the graph with a realistic history (sample brands, posts and scores), so the second campaign visibly follows past winners; real metrics need days to arrive
- Results screen with one headline number and 3 plain-language insights
Demo story in 3 minutes: paste a real local business URL, show the brand card, generate and post, open the lineage of one ad, then generate a second campaign and show how it changed and why.
### Roadmap after the hackathon
- Direct network APIs and app reviews for Meta, TikTok (audit lifts private-only posting), LinkedIn and Reddit.
- Paid boosting with budgets: Meta Marketing API, TikTok Ads, Google Ads, with the app suggesting spend per post.
- Real outcome tracking: pixel, Shopify and booking-tool connections, so the score is sales, not likes.
- Smarter experiments: automatic A/B tests and a budget that shifts toward winners.
- Brand-trained visuals: custom style models from the user's own photos, and consented team members as presenters.
- Monitoring: Firecrawl watches the site and competitors and drafts campaigns for new products or rival offers.
- Agency and multi-brand workspaces, and other languages.
### Key risks
|
Risk | 
Why it matters | 
Mitigation | 
|
Platform approvals | 
Meta permissions, TikTok audit and LinkedIn access take weeks; unaudited TikTok posts stay private | 
Start with an aggregator; apply for direct access early | 
|
Rate limits and per-post costs | 
Instagram allows 100 API posts per 24 hours; X charges per post, more with links | 
Queue and pace posts; show costs in plans | 
|
Ad and community policy | 
Banned claims, health or finance rules, Reddit self-promotion rules | 
Policy check before publish; human approval stays the default | 
|
AI image mistakes | 
Misspelt text, wrong logo, off-brand look | 
Vision brand check and regenerate; user approves before posting | 
|
Rights and likeness | 
Using site photos, team faces or design reference images in ads | 
Ask the user to confirm rights and consent at onboarding; use Vasa references to guide style only, never as image inputs | 
|
Cold start | 
Learning needs results, which take days | 
Cross-brand defaults and seeded patterns; one test variant per post | 
|
Cross-customer data | 
Sharing patterns between businesses | 
Share only anonymised traits and scores, never content; let users opt out | 
|
Generation cost | 
Video models are the expensive part | 
Images by default, video on request or for proven winners | 
|
TuringDB maturity | 
Young product, self-hosted, vendor benchmarks | 
Keep Postgres as the source of truth and rebuild the graph from it | 
One open question for the team: which other sponsor tools are available. The plan above uses Firecrawl, fal, Vasa and TuringDB plus an LLM and a posting service, so any extra tool (analytics, payments, voice) can slot in without changing the core.