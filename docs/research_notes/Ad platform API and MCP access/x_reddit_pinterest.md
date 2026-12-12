# X Ads, Reddit Ads, Pinterest Ads: API and MCP access for third-party software (state as of December 2026)

Research date: 2026-12-12. Evidence labels used below:
- **[Primary]** = fetched from the platform's own docs/newsroom during this research.
- **[Secondary]** = third-party guide, vendor blog, connector documentation, or news article.
- **[Snippet]** = seen only in a search-result summary; the page itself was not opened. Treat as lower confidence.

Important access caveat: Reddit's official docs host (`ads-api.reddit.com`) could not be fetched by the research tool, so every Reddit fact is secondary (Airbyte, Databricks, Unified.to, news) unless stated. Pinterest's changelog page returned 404 at the URL tried.

---

## 1. Does an official ads API exist, is it open to new third-party developers in 2026, and what can / cannot it do?

### Takeaway
All three platforms have an official ads API that supports full create/edit/report workflows, and all three still accept new third-party developers in late 2026, but each gates access differently: X by a per-app approval form (plus an apparently newer self-serve "Ads Project" toggle), Reddit by a Business Manager developer app plus reported case-by-case allowlisting for writes, and Pinterest by a Trial-to-Standard app review with a demo video. None is closed outright; Reddit's write access and Pinterest's review queue are the least predictable.

### Cited Findings

**X Ads**
- [Primary] The X Ads API is a live, documented product. Capability areas listed by X: campaign management (create, schedule, manage campaigns), custom audiences (Tailored Audiences from X, web or mobile data), creatives (draft and publish posts, add Cards, manage images and videos), lead generation (native lead forms on Cards, lead export), analytics (async and synchronous endpoints), plus tools (client libraries, Postman collection, `xurl` CLI, and an MCP connector) — [X Ads API introduction](https://docs.x.com/x-ads-api/introduction)
- [Primary] Access is requested via a form and is open to new applicants: "To request Ads API access, submit the Ads API Access Form." / "Allow up to 3 business days for review." — [X Ads API introduction](https://docs.x.com/x-ads-api/introduction)
- [Primary] Two access levels for new applicants: **Conversion Only** ("Access to Mobile and Web Conversion endpoints with read & write access") and **Standard Access** ("Access to Analytics, Campaign Management, Creatives, Custom Audiences, and Conversion endpoints with read & write access") — [X step-by-step guide](https://docs.x.com/x-ads-api/getting-started/step-by-step-guide)
- [Primary] The concrete write surface, as exposed by X's own MCP tool list (74 tools mapped to 74 `/12/` routes): create/update/activate campaigns and line items; add/remove targeting criteria; `create_ad_post` (nullcast/promoted-only post) and `promote_post`; create/update/delete custom audiences, do-not-reach lists, cards, media library items, account media, media creatives, web event tags (conversion pixels), app event tags, tracking tags, app lists. Reads cover accounts, campaigns, line items, placements, funding instruments, promoted posts, targeting search, audiences, cards, media, conversion tags, `get_account_stats`, `get_campaign_reach`, `estimate_audience`, post previews — [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference); [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- [Primary] Structural facts relevant to a campaign builder: budget, schedule and pacing are set on the line item (not the campaign); `create_campaign` does not accept `standard_delivery`; placements are a comma-separated string on the line item — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- [Secondary] Publishing promoted-only posts via a developer token requires a separate composer permission, visible through the `TWEET_COMPOSER` value; account roles include Account administrator, Ad manager, Campaign analyst, Organic analyst, Creative Manager — [singhamandeep.com (consultancy, last updated 2026-12-01)](https://singhamandeep.com/x-ads-api-access/)
- [Primary] Funding instruments are read-only in the tool list (list/get only), i.e. billing/payment setup is not creatable through these routes — [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference)

**Reddit Ads**
- [Secondary] Reddit Ads API v3 is described as GA, at `https://ads-api.reddit.com/api/v3/...`, separate from the Data API (`oauth.reddit.com`). Hierarchy: Business/Organization → Ad Account → Campaign → Ad Group → Ad. Example paths: `accounts/{account_id}/campaigns` (GET/POST), `accounts/{account_id}/reports` (GET) — [Unified.to (published 2026-05-29, updated 2026-11-29)](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Secondary] Developer apps are created inside Reddit Ads Business Manager (Business → Developer Portal → Developer Applications → Create App); fields are app name, description, About URL, redirect URI, primary contact (a business admin email) — [Databricks Lakeflow Connect docs (last updated 2026-11-25)](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/reddit-ads-source-setup); [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads)
- [Secondary] "Only business admins with a verified Reddit account can create a developer app." Existing apps from Preferences → Apps can be migrated via Add Apps → "Migrate an existing app", which limits the app's scope to the Ads API — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads)
- [Secondary] Ad groups hold targeting, bidding, schedule and `conversion_pixel_id`; since 2026-07-13 all ad groups and CBO campaigns require a `conversion_pixel_id` — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Snippet] v3 has endpoints to list/create/update/delete custom audiences (email lists, mobile IDs, pixel-based audiences) and reporting at campaign/ad group/ad level (impressions, clicks, conversions) — [apis.io Reddit Ads API catalog](https://apis.io/apis/reddit/ads-api/); [Composio Reddit Ads toolkit docs](https://docs.composio.dev/toolkits/reddit_ads)
- [Secondary] Whether writes are open is disputed. Unified.to: "Most Ads endpoints, especially campaign management writes, require allow-listing by Reddit's ads or partner team"; API partners email `adsapi-partner-support@reddit.com`; approval is "informal and case-by-case, with no documented timeline or self-serve upgrade path" — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key). Contradicted in part by Airbyte and Databricks setup guides, which describe no allowlist or approval step at all for read (`adsread`) access — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads); [Databricks docs](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/reddit-ads-source-setup)

**Pinterest Ads**
- [Primary] Pinterest API v5 is open to self-registration, with two tiers. Both Trial and Standard can read ads/audiences/boards/Pins/catalogs and can **create ads, audiences and catalogs**; the difference is that Trial-created Pins and boards are sandbox entities visible only to the creator, and Trial rate limits are daily per app — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Primary] Standard access is "recommended for offering Pinterest features to users or running in production" — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Secondary] Base URLs: production `https://api.pinterest.com/v5/...`, sandbox `https://api-sandbox.pinterest.com/v5/...`; a Pinterest Business account is required to register apps (consumer accounts cannot) — [Unified.to (published 2026-05-29, updated 2026-11-29)](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)
- [Snippet] The v5 spec includes bulk endpoints: bulk download, bulk upsert (create/update ad entities) and a GET to check a bulk request by `bulk_request_id`; docs also cover Performance+ endpoints, Performance+ Creative optimizations, audience creation/sharing, and asynchronous upload jobs for large customer lists — [Pinterest batch modification docs](https://developers.pinterest.com/docs/api-features/modify-items-in-batch/); [pinterest/api-description releases](https://github.com/pinterest/api-description/releases); [apis.io Pinterest Bulk API](https://apis.io/apis/pinterest/pinterest-bulk-api/)
- [Primary] Rate-limit categories confirm the API surface: `ads_read`, `ads_write` (create/edit/delete ad entities), `ads_analytics`, `ads_conversions`, `advanced_auction_read/write` (bid options), `catalogs_read/write`, `trends_read` — [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits)
- Conflict: Unified.to states Trial is "generally read-only" and that writes (campaigns, ads, pins) return 403 on Trial — [Unified.to](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key); contradicted by Pinterest's own table, which lists "Creating ads, audiences, catalogs: Trial Yes" — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/). The official table should be treated as authoritative.

### Inferences
- For a "create from scratch, publish, edit, track" portal, all three APIs are functionally sufficient; the constraint is the approval path, not the endpoint coverage.
- X is the most complete confirmed write surface (tool-by-tool evidence from primary docs). Reddit's write surface is plausible but only secondarily evidenced here.
- On Pinterest, ads can technically be created on Trial, but an agency-facing SaaS must be on Standard because of the per-app daily cap (1,000 requests/day total) and sandboxed organic Pins.
- On X, billing/funding instruments must already exist on the advertiser's account; the portal can only select them.

### Gaps
- No primary Reddit documentation could be read; the exact list of v3 creative types (video, carousel, free-form, product ads), media upload endpoints, and anything the API cannot do versus Ads Manager is unconfirmed. One source describing creative-upload endpoints used `/api/v1` paths and was not relied on.
- X docs do not publish an explicit "not available via API" list. Carousel and video ad creation were not explicitly confirmed on the pages read (only "Cards" and "images and videos").
- Pinterest's ad-format coverage (video, carousel, collections, idea ads, shopping) via API was not verified page-by-page.
- Whether newer platform-native automation products (Reddit Max campaigns, Pinterest Performance+ campaigns in full) are creatable via API was not confirmed.

---

## 2. Current API version and notable 2025–2026 changes

### Takeaway
X Ads API is still on v12 (introduced October 2022, no v13 found); Reddit is on v3; Pinterest is on v5. The 2025–2026 changes that matter are access-plumbing changes (Reddit's Business Manager app migration, X's official MCP server and "Ads Project" enrollment, Pinterest's alpha MCP and tighter app review), not new API major versions.

### Cited Findings

**X Ads**
- [Primary] Current version is 12.0 (path `/12/`), introduced 2022-10-27, deprecation and end-of-life "TBD". v11 (introduced 2022-03-31) is also listed with TBD dates. No later version appears in the table — [X Ads API versioning](https://docs.x.com/x-ads-api/fundamentals/versioning)
- [Primary] Versioning policy: breaking changes are bundled into a new version; existing versions are deprecated six months after a new one is announced; responses carry `x-current-api-version`, deprecated calls carry `x-api-warn`; 90-day notice for fundamental breaking changes — [X Ads API versioning](https://docs.x.com/x-ads-api/fundamentals/versioning)
- [Primary] X now ships an official remote Ads MCP server at `https://ads-api.x.com/mcp` (page is undated) — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- [Primary] Docs inconsistency: the getting-started example still calls `/11/accounts` while reference pages and the MCP use `/12/` — [X step-by-step guide](https://docs.x.com/x-ads-api/getting-started/step-by-step-guide); [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference)
- [Primary] The general X API moved to pay-per-usage pricing with no subscriptions (credits bought in advance, optional spend cap per billing cycle) — [X API pricing](https://docs.x.com/x-api/getting-started/pricing). [Snippet] X was reported testing this model in October 2025 — [TechCrunch, 2025-10-21](https://techcrunch.com/2025/10/21/x-is-testing-a-pay-per-use-pricing-model-for-its-api/)

**Reddit Ads**
- [Secondary] Current version: Ads API v3 (GA) — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key); [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads)
- [Snippet] A Reddit notice effective 2025-09-30 required all applications to be migrated to Business Manager; unmigrated applications lose Ads API access. (Search summaries attributed a reproduced notice to qveris.ai, but the fetched page did not contain it, so this is confirmed only indirectly by Airbyte's "Migrate an existing app" flow) — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads); [qveris.ai Reddit provider page](https://qveris.ai/providers/reddit)
- [Secondary] Since 2026-07-13, all ad groups and CBO campaigns require a `conversion_pixel_id` — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Secondary] Reddit Max (campaign management/automation tool) entered beta in January 2026 and expanded to mobile app ads in May 2026 — [Crypto Briefing, 2026-12-08](https://cryptobriefing.com/reddit-mcp-server-ai-agents-ads/)

**Pinterest Ads**
- [Primary/Secondary] Current version is v5 — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/); [Unified.to](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)
- [Primary] New restriction: apps registered on or after 2026-09-14 may receive HTTP 403 `PINNER_DATA_ACCESS_DENIED` when requesting a board or Pin for non-business users without Pinterest's authorization — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Primary] Pinterest announced "Pinterest MCP" at Cannes Lions 2026, being evolved "alongside alpha partners" — [Pinterest Newsroom, Cannes 2026](https://newsroom.pinterest.com/news/cannes-2026)
- [Primary] Same announcement: Business Assistant in closed US beta; updated Performance+ creative AI model available globally — [Pinterest Newsroom, Cannes 2026](https://newsroom.pinterest.com/news/cannes-2026)

### Inferences
- X's ads API has had no major version in four years; integration built on v12 is unlikely to be broken by a version sunset in the short term, but the docs are partly stale (v11 examples, legacy wording), so behavior should be verified against live responses.
- Reddit's `conversion_pixel_id` requirement means a campaign builder must force pixel/CAPI setup before ad group creation.

### Gaps
- Pinterest's official changelog (`developers.pinterest.com/docs/changelog/changelog/`) returned 404, so specific 2025–2026 endpoint additions/deprecations were not enumerated.
- No dated X developer-forum announcement for any 2025–2026 Ads API change was found; the MCP page and "Ads Project" feature carry no dates.
- Reddit's own v3 changelog was not reachable.

---

## 3. Access requirements: developer account, approval process, timelines, OAuth, scopes, cost

### Takeaway
X Ads API access is free of a separate fee and is a distinct approval from the paid X API (per-app form, officially "up to 3 business days", with a possibly newer self-serve "Ads Project" switch in the Developer Console); Reddit needs a verified business admin to create a Business Manager developer app, with read access effectively self-serve and write access reportedly allowlisted; Pinterest requires Trial approval, then a Standard upgrade with a demo video, and 2026 community reports show review queues of one to five-plus weeks.

### Cited Findings

**X Ads**
- [Primary] Process: (1) create a developer account, App and credentials in the Developer Console; (2) save keys/tokens and App ID; (3) "Submit a request for Ads API access for each of your developer app(s) using the Ads API Access Form." A basic developer account has "basic access to the X API, but not specific X Ads API functionality." — [X step-by-step guide](https://docs.x.com/x-ads-api/getting-started/step-by-step-guide); [Ads API access form](https://docs.x.com/forms/ads-api-access)
- [Primary] Official review time: "Allow up to 3 business days for review." — [X Ads API introduction](https://docs.x.com/x-ads-api/introduction)
- [Primary] Self-serve path described in the MCP docs: "Under Project Access, click MANAGE and select Ads Project to automatically enable Ads API access to your App ID." A 403 "means your app isn't enrolled yet." No approval step or form is mentioned on that page — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- [Primary] Conflicting/stale wording on the Conversion API page: new applicants "need a subscription plan for instant approval" and must request access through the Ads API Access Form — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions). This references subscription plans, while the X API pricing page says there are no subscriptions — [X API pricing](https://docs.x.com/x-api/getting-started/pricing)
- [Primary] After approval, user access tokens must be regenerated: "After your app is approved for Ads API access, you will need to regenerate any user access tokens." — [X step-by-step guide](https://docs.x.com/x-ads-api/getting-started/step-by-step-guide)
- [Primary] Legacy apps (access requested before July 2023) may hold narrower permissions and be limited to five user OAuth tokens; raising either requires contacting an X representative. No token limit is stated for newer apps — [X increasing access](https://docs.x.com/x-ads-api/getting-started/increasing-access)
- [Primary] Auth, two modes documented: classic Ads API rate limiting and user tokens use OAuth 1.0a ("All rate limiting uses OAuth 1.0A") — [X Ads API rate limiting](https://docs.x.com/x-ads-api/fundamentals/rate-limiting); the MCP server uses the user's OAuth 2.0 token with scopes `ads.read`, `ads.write`, `offline.access`, and `media` (for uploads), access tokens lasting about 2 hours with rotating refresh tokens, and only one live OAuth grant per app and user — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- [Primary] Per-user permissions: the connected X user must have access to at least one ads account; Conversion API tokens need AD_MANAGER or ACCOUNT_ADMIN access level — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp); [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions)
- [Secondary] Cost: a May 2026 Unified.to guide says the Ads API stayed outside the general X API's pay-per-use pricing and remains an approval-gated program (seen in search summary; page not opened) — [Unified.to X Ads guide](https://unified.to/blog/how_to_get_your_x_ads_twitter_ads_api_key). X's own Ads API pages state no price — [X Ads API introduction](https://docs.x.com/x-ads-api/introduction)
- [Secondary] Real-world approval experience (consultancy that sells approval services, so treat with caution): review "10–20 days (less or more)"; common rejection reasons are a use case that does not clearly describe an advertising tool, incomplete developer account/app details, and a description that does not match the product; Ads API calls need three-legged OAuth 1.0a — [singhamandeep.com, last updated 2026-12-01](https://singhamandeep.com/x-ads-api-access/). This contradicts X's stated "up to 3 business days" — [X Ads API introduction](https://docs.x.com/x-ads-api/introduction)

**Reddit Ads**
- [Secondary] Who can create the app: a business admin with a verified Reddit account, inside Ads Manager's Developer Applications page — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads); [Databricks docs](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/reddit-ads-source-setup)
- [Secondary] OAuth 2.0 authorization-code flow: authorize at `https://www.reddit.com/api/v1/authorize` (with `duration=permanent` to get a refresh token), token exchange at `https://www.reddit.com/api/v1/access_token` using HTTP Basic auth; access tokens last about one hour; refresh tokens are long-lived and may rotate — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Secondary] Ads scopes: `adsread` (reporting/read), `adsedit` (create/update campaigns), `adsconversions`, `adsdatadeletion` — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key). Conflict on Data API scopes: Unified.to says the Ads authorization screen rejects `identity`, `read`, `history`; [Snippet] other guides list `adsread, adsconversions, adsedit, history, read` as the accepted set — [Tealium Reddit Conversions connector](https://docs.tealium.com/server-side-connectors/reddit-conversions-connector/)
- [Secondary] Approval for writes: allowlisting by Reddit's ads/partner team; managed advertisers go through their Reddit rep; API partners and third-party tools email `adsapi-partner-support@reddit.com`; self-serve advertisers "typically need sustained spend or a strategic use case"; spend thresholds are reported but not formally documented — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Snippet] Timelines conflict across third-party tutorials: "1–5 business days", "three to seven business days", and "no documented timeline" — [Rapid Developers guide](https://www.rapidevelopers.com/md/bubble-integrations/reddit-ads); [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Secondary] Cost: the Ads API is priced and governed separately from the paid Reddit Data API; no Ads API fee is described — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)

**Pinterest Ads**
- [Primary] Path: register app → Trial access review → upgrade to Standard (My apps → Upgrade → verify use case and privacy policy link → upload video demo → submit) — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Primary] Standard requirements: app already approved for Trial; compliance with Developer Guidelines; video showing the app using the Pinterest API including the OAuth flow, with no sensitive information stored; sole users still need a video (terminal or Postman recordings accepted) — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Primary] Common denial reasons. Trial: privacy policy inaccurate, inaccessible, or not on a domain associated with the company/app; vague or incomplete app description. Standard: demo does not show the authentication flow; app uses a non-approved authorization method (collecting login credentials or session cookies instead of OAuth); demo does not show a live Pinterest integration (wireframes do not count) — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Primary] Timeline: Standard reviews are "conducted regularly" with no stated SLA; decision arrives by email; appeals via Help Center ticket — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Snippet] 2026 community reports of delays: Pinterest has a pinned known-issue thread acknowledging app-approval delays; developers report Trial pending about 12 days (from ~2026-04-28), Standard upgrades pending 2+ weeks, 26 days, and over 5 weeks (submitted ~2026-06-01), often with no status visibility; pending apps show "App secret unavailable while trial access pending" and API calls return 401 — [Pinterest community: known issue, Trial pending or denied](https://community.pinterest.biz/t/known-issue-support-for-trial-access-pending-or-denied-access/50249); [Standard pending 26 days](https://community.pinterest.biz/t/upgrade-to-standard-access-pending-26-days-what-is-the-current-review-time/50445); [Standard pending 2+ weeks](https://community.pinterest.biz/t/standard-access-upgrade-still-pending-after-2-weeks/50925); [Update: Developer App approvals](https://community.pinterest.biz/t/update-developer-app-approvals/45527)
- [Secondary] OAuth 2.0: authorize at `https://www.pinterest.com/oauth/`, token exchange at `https://api.pinterest.com/v5/oauth/token`; tokens are per user; scopes include `ads:read`, `ads:write`, `pins:read`, `pins:write`, `user_accounts:read`, `catalogs:read`, `catalogs:write`; long-running connections typically need yearly re-authorization (per third-party docs) — [Unified.to](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)
- [Snippet] Cost: the Ads API rides on Standard access with "no separate tier and no separate cost" — [Blotato Pinterest API pricing](https://www.blotato.com/blog/pinterest-api-pricing)

### Inferences
- X: the most likely current reality is that Ads API access is a separate, free, per-app enablement that is either self-serve via "Ads Project" in the new Developer Console or reviewed via the form; the docs describe both without reconciling them. The practical test is cheap: create an app, select Ads Project, and call `GET /12/accounts`; a 403 means the form route is still needed.
- X: because the classic Ads API uses OAuth 1.0a and the MCP uses OAuth 2.0 scopes (`ads.read`/`ads.write`), a new integration should confirm which auth the REST endpoints accept for a newly enrolled app before choosing a token model.
- Reddit: reads (`adsread`) appear self-serve once a Business Manager developer app exists, since two independent connector vendors document no approval step; write (`adsedit`) access is the uncertain part and should be raised with `adsapi-partner-support@reddit.com` early.
- Pinterest: plan for at least 4–8 weeks from app registration to Standard, and build the demo video around a working OAuth flow plus a real ads API call.

### Gaps
- No primary statement from X on whether Ads API usage is billed under pay-per-use; no X developer-forum threads from 2026 confirming approval/rejection outcomes were found, so "are new applications actually being approved" rests on X's docs (yes, process is open) and one commercially interested consultancy.
- The "Ads Project" feature has no date or policy text; whether it grants Standard Access to any app without review is unverified.
- Reddit: no primary confirmation of allowlist criteria, business-verification steps beyond "verified Reddit account", or Reddit Ads API terms text.
- Pinterest: no official review SLA; OAuth token lifetimes not confirmed from primary docs.
- Partner-program requirements (X Ads/Marketing partner, Reddit partner, Pinterest partner badges) were not researched to primary sources; no evidence was found either way on badge criteria.

---

## 4. MCP availability: official and community servers

### Takeaway
X is the only one of the three with a generally documented, official, read-write ads MCP server (74 tools at `https://ads-api.x.com/mcp`). Pinterest has an official "Pinterest MCP" limited to six named alpha partners, and Reddit has none yet (executives say one is being built, targeting 2027). Third-party hosted servers (AdKit, Pipeboard, InsightfulPipe, Composio, Zernio, Two Minute Reports) cover all three with varying write support.

### Cited Findings

**Official**
- [Primary] **X Ads MCP** — official remote MCP server built into X's API gateway; endpoint `https://ads-api.x.com/mcp`, Streamable HTTP (JSON-RPC over POST, SSE-framed responses); 74 tools (39 read, 35 write) on `/12/` routes; authenticated with the user's own OAuth2 token, so the agent sees only ad accounts that user can access; campaigns and line items are always created PAUSED and need `activate_campaign` / `activate_line_item` to spend — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp); [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference)
- [Primary] X Ads MCP supported clients: Grok (web connectors), Grok Build (CLI), Claude Code, and custom agents built on MCP SDKs or any client accepting a static `Authorization` header. Native App (public client) recommended; `client_secret_post` is rejected — [X Ads MCP overview](https://docs.x.com/x-ads-api/mcp)
- Conflict: search summaries described this server as having "23 tools"; both fetched X pages say 74 — [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference)
- [Primary] **Pinterest MCP** — official; announced at Cannes Lions 2026; provides "secure access to campaign, analytics, and keyword insights" and grounds AI workflows in Pinterest taste/trend/intent signals; alpha partners are PMG, Pacvue, Dentsu, Havas, Innovid by Mediaocean, and Omnicom's Jump450; no GA date, endpoint, docs, or self-serve access announced; the page does not say whether it is read-only — [Pinterest Newsroom, Cannes 2026](https://newsroom.pinterest.com/news/cannes-2026)
- [Secondary] Launch dated 2026-06-17; described as Alpha, named partners only, read access with "no write capability confirmed at launch" — [Digital Applied, 2026-06-21](https://www.digitalapplied.com/blog/advertising-mcp-servers-pinterest-microsoft-2026-guide)
- [Secondary] **Reddit** — no official MCP server exists yet. COO Jen Wong (Business Insider interview, late November 2026) and CEO Steve Huffman (Wells Fargo TMT Conference, December 2026) described work on an MCP server for AI agents to buy and manage Reddit ads; target rollout 2027; no technical details released — [Crypto Briefing, 2026-12-08](https://cryptobriefing.com/reddit-mcp-server-ai-agents-ads/)
- [Snippet] Vendor pages also state Reddit publishes an Ads API but no official MCP server (Ryze AI page updated 2026-09-05; Databloo) — [Ryze AI Reddit Ads MCP](https://www.get-ryze.ai/reddit-ads-mcp); [Databloo Reddit Ads connector](https://www.databloo.com/connectors/claude/reddit-ads/)

**Third-party / community (none are platform-built, even where listings say "official" or "approved")**
- [Snippet] **AdKit** — hosted servers at `mcp.adkit.so` (e.g. `https://mcp.adkit.so/reddit-ads`, `https://mcp.adkit.so/x-ads`); multi-platform "Ads MCP" repo lists Reddit and X as supporting campaign creation and performance analysis, with Pinterest in beta/"coming soon" depending on the listing; changes are saved as drafts and published after user approval; requires an AdKit account; from $29/month with 7-day trial. Glama also lists separate read-only AdKit documentation/help servers that do not manage ads, so listings are easy to confuse — [AdKit ads-mcp on Glama](https://glama.ai/mcp/servers/adkit/ads-mcp); [AdKit X Ads MCP on Glama](https://glama.ai/mcp/servers/adkit/x-ads-mcp); [AdKit Pinterest listing](https://mcpservers.org/servers/pinterest-ads-mcp-server-by-adkit); [AdKit Reddit listing](https://mcp.so/servers/reddit-ads-mcp-server-by-adkit)
- [Secondary] **Pipeboard** — hosted MCP; lists Reddit and Pinterest among supported networks with read and write access for bulk campaign management; free plan, paid from $29.99/month — [Zernio blog, 2026-09-15, updated 2026-10-12](https://zernio.com/blog/mcp-for-ads)
- [Secondary] **InsightfulPipe** — hosted MCP; lists X and Pinterest; supports creating, updating, pausing and resuming campaigns plus cross-platform reporting; from $29.99/month — [Zernio blog](https://zernio.com/blog/mcp-for-ads)
- [Secondary] **Zernio** — unified Ads API plus hosted MCP covering Google, TikTok, Meta, X, OpenAI, Pinterest and LinkedIn (Reddit not listed); agents can "create, update, pause, and resume ad campaigns"; video creative uploads; free plan (2 accounts, up to 500 ads), paid from $6/month per account plus $0.01 per ad/month beyond 500; no percentage of ad spend. Source is Zernio's own marketing blog — [Zernio blog](https://zernio.com/blog/mcp-for-ads)
- [Snippet] **Two Minute Reports "Twitter (X) Ads MCP"** — hosted, reporting-oriented (read), advertises no need for X Ads API developer credentials; source repo not found — [mcpservers.org listing](https://mcpservers.org/servers/twominutereports/twitter-ads-mcp)
- [Snippet] **Composio** and **Metorial** — hosted Reddit Ads connectors/toolkits exposed as MCP — [Composio Reddit Ads toolkit](https://composio.dev/toolkits/reddit_ads); [Metorial Reddit Ads](https://metorial.com/integrations/reddit-ads)
- [Snippet] Community Reddit Ads MCP packages: `RedditAdsMcp` (C#, NuGet, v1.1.1), npm `mcp-server-reddit-ads` and `mcp-reddit-ads`, plus Glama/LobeHub listings (e.g. `sbmeaper-reddit-ad-mcp`, `camlowe/mcp-server-reddit-ads`) — [NuGet RedditAdsMcp](https://nuget.org/packages/redditadsmcp); [Socket: mcp-server-reddit-ads](https://socket.dev/npm/package/mcp-server-reddit-ads); [Socket: mcp-reddit-ads](https://socket.dev/npm/package/mcp-reddit-ads); [Glama Reddit Ads MCP](https://glama.ai/mcp/servers/fhac0snbgg)
- [Snippet] Other multi-platform entries: Synter MCP server, `amekala/ads-mcp`, an Apify "Pinterest Ads MCP Server" actor — [Synter on Glama](https://glama.ai/mcp/servers/Synter-Media-AI/synter-mcp-server); [amekala/ads-mcp](https://github.com/amekala/ads-mcp); [Apify Pinterest Ads MCP](https://apify.com/zadexinho/pinterest-ads-mcp-server)

### Inferences
- For X, the official MCP is a viable integration surface in its own right (it mirrors the REST write surface and enforces paused-by-default), but its one-live-grant-per-app-and-user rule means it suits per-user agent sessions better than a multi-tenant backend holding many tokens; a SaaS should still integrate the REST API directly.
- For Pinterest and Reddit, no official MCP is usable by a new entrant in December 2026; the hosted third-party servers are wrappers over the same official APIs and inherit those approval constraints (the vendor holds the approved app).
- Community self-hosted Reddit/Pinterest MCP packages are numerous but unvetted here; none was inspected for read vs write coverage, maintenance, or license.

### Gaps
- Read/write capability, maintenance status, stars and licenses of the individual community packages (NuGet/npm/GitHub) were not verified; only their existence in registries was observed.
- No evidence of Pinterest MCP expanding beyond alpha partners after June 2026 was found, and none that it did not; status after June is unconfirmed.
- The official MCP registry was not queried directly.
- The Reddit MCP plan rests on one crypto-news article relaying Business Insider and conference remarks; the original interview was not read.

---

## 5. Conversion tracking via API

### Takeaway
All three offer a server-side Conversions API, and on each platform it is the easiest piece of access to obtain: X has a dedicated "Conversion Only" access level, Reddit's CAPI is reported as available to most advertisers without allowlisting, and Pinterest issues a dedicated conversion token from Ads Manager with unlimited event volume.

### Cited Findings

**X Conversion API**
- [Primary] Endpoint: `POST /12/measurement/conversions/:pixel_id` on `ads-api.x.com`; app installs and in-app events use a separate Conversion API for App Events — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions)
- [Primary] Prerequisites: developer account plus Ads API access (existing Ads API apps and tokens work); token user must have AD_MANAGER or ACCOUNT_ADMIN access; tokens for other handles come from a 3-legged OAuth flow — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions)
- [Primary] Identifiers: at least one of X Click ID (`twclid`, unhashed), email (SHA256), or phone (E.164, SHA256); IP address or user agent must be paired with another identifier. Deduplication with the pixel uses the same `conversion_id` in both — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions)
- [Primary] Limit: 60,000 events per account per 15-minute interval — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions). [Snippet] One source adds each request allows up to 500 events — [Tealium X Conversions connector](https://docs.tealium.com/server-side-connectors/x-conversions-connector/)
- [Primary] A Google Tag Manager server-side path exists for sending events without custom code — [X web conversions](https://docs.x.com/x-ads-api/measurement/web-conversions)
- [Primary] Web event tags (conversion pixels), app event tags and tracking tags can be created/updated/deleted via the API/MCP — [X Ads MCP reference](https://docs.x.com/x-ads-api/mcp/reference)

**Reddit Conversions API**
- [Secondary] The Conversions API "is generally available to most advertisers without allow-listing or high spend"; OAuth scope `adsconversions` — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Snippet] Reddit also offers a conversion access token: a long-lived, shareable key that any administrator of any ad account in the business can generate — [Tealium Reddit Conversions connector](https://docs.tealium.com/server-side-connectors/reddit-conversions-connector/)
- [Secondary] A `conversion_pixel_id` is mandatory on all ad groups and CBO campaigns since 2026-07-13 — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)

**Pinterest Conversions API**
- [Secondary] A CAPI token is generated in Ads Manager (Conversions → Set up API → Generate new token), is scoped to one ad account and tag, and is used at `/v5/ad_accounts/{ad_account_id}/events`; it returns 401 on general Marketing API endpoints — [Unified.to](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)
- [Primary] With standard OAuth tokens, `ads_conversions` is limited to 1,000/day per ad account per app (Trial) or 120,000/minute per ad account per app (Standard); Pinterest recommends the conversion access token, "which allows unlimited conversion-tracking events"; test events (`is_test` TRUE) are limited to 10 per app per second — [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits)
- [Snippet] Conflict: one Pinterest API spec excerpt says the events endpoint "has a rate limit of 5,000 calls per minute per ad account" — reported in search summary of [Pinterest rate limits](https://developers.pinterest.com/docs/reference/ratelimits/) and third-party guides

### Inferences
- A portal can offer CAPI setup on all three as a low-friction first integration even while campaign-write approval is pending (X: apply for Conversion Only if Standard is slow; Reddit and Pinterest: advertiser-generated conversion tokens).
- Reddit's pixel requirement makes CAPI/pixel provisioning a hard dependency of campaign creation, not an optional add-on.

### Gaps
- Reddit CAPI endpoint path, batch size and rate limits were not confirmed from Reddit's docs.
- Pinterest CAPI batch size and the 5,000 vs 120,000 per-minute discrepancy were not resolved.
- X batch size per request (500) is from a third-party connector doc only.

---

## 6. Rate limits

### Takeaway
X and Pinterest publish detailed category limits (confirmed from primary docs); Reddit's limits are known only via connector vendors and are comparatively tight for reporting (60 requests/minute). X states it does not raise Ads API limits for anyone.

### Cited Findings

**X Ads**
- [Primary] Limits apply per user token, and per ad account on supporting GET endpoints (headers `x-rate-limit-*` and `x-account-rate-limit-*`) — [X Ads API rate limiting](https://docs.x.com/x-ads-api/fundamentals/rate-limiting)
- [Primary] 1-minute window: writes (POST/PUT/DELETE) 450 per category; audience endpoints 1,500 — [X Ads API rate limiting](https://docs.x.com/x-ads-api/fundamentals/rate-limiting)
- [Primary] 15-minute window: synchronous analytics 250; core entity reads (campaigns, line items, etc.) 10,000 at ad-account level; other account reads 2,000; targeting criteria 400 (tv_markets/tv_shows 2,000); audience insights 400; keyword insights 500; global reads without `:account_id` 5; conversions 60,000 — [X Ads API rate limiting](https://docs.x.com/x-ads-api/fundamentals/rate-limiting)
- [Primary] "We do not increase the rate limits for any Ads API endpoint." — [X increasing access](https://docs.x.com/x-ads-api/getting-started/increasing-access)

**Reddit Ads**
- [Secondary] Limits apply per app, authorized user, and endpoint group: `ads-campaign-management-read` 400 requests per 60 seconds; `ads-reporting` 60 requests per 60 seconds — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads)
- [Snippet] Each user who authorizes the application gets their own set of limits — Reddit docs as summarized in search results; [Supermetrics on Reddit Ads rate limits](https://docs.supermetrics.com/docs/about-reddit-ads-rate-limits.md)
- [Snippet] Custom Audiences ingestion: 3,000 requests per 900 seconds with a burst limit of 500 per 60 seconds; a targeting suggestions endpoint is listed at 500 requests per 60 seconds — [Adobe Reddit Custom Audience connection](https://experienceleague.adobe.com/en/docs/experience-platform/destinations/catalog/advertising/reddit-custom-audience); [qveris.ai Reddit provider page](https://qveris.ai/providers/reddit)
- [Secondary] Headers `X-Ratelimit-Used`, `X-Ratelimit-Remaining`, `X-Ratelimit-Reset`; a "ballpark" of about 100 requests/minute per OAuth client is also cited; partner integrations may have negotiated higher limits — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- Conflict: figures of "1 request per second" also appear in third-party catalogs — [apis.io Reddit Ads API](https://apis.io/apis/reddit/ads-api/)

**Pinterest Ads**
- [Primary] Universal: Trial 1,000 requests/day for all API requests; Standard 100 requests/second per user per app — [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits)
- [Primary] Category limits (Trial per day / Standard per minute): `ads_read` 1,000 / 1,000; `ads_write` 300 / 400; `ads_analytics` 1,000 / 300; `ads_conversions` 1,000 / 120,000 (per ad account per app); `advanced_auction_read` 1,000 / 50; `advanced_auction_write` 1,000 / 25; `catalogs_read` 1,000 / 100; `catalogs_write` 1,000 / 100; `org_read` 1,000 / 1,000; `org_write` 300 / 100; `org_analytics` 1,000 / 60; `trends_read` 1,000 / 60 — [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits)
- [Primary] Headers `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset`; limits "subject to change without notice"; adjustments requested through API Technical Support in the Help Center — [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits)
- Conflict: Unified.to cites "around 1,000 requests per hour per app/user", which does not match Pinterest's table — [Unified.to](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)

### Inferences
- X's five-per-15-minutes cap on global reads (e.g. listing accounts without an account ID) and 250 synchronous analytics calls per 15 minutes push a multi-tenant dashboard toward async analytics jobs and incremental sync (`sort_by=updated_at-desc`).
- Reddit's 60 report calls/minute per app-user is the binding constraint for agency dashboards with many accounts under one login.
- Pinterest Trial (1,000 calls/day for the whole app) is unusable for production; Standard is roomy.

### Gaps
- X async analytics job limits were not on the page read.
- Reddit write-endpoint (`adsedit`) rate limits were not found.

---

## 7. Fallbacks if direct access is hard: aggregators, partner routes, bulk files, and ToS limits on automation

### Takeaway
The realistic fallbacks are (a) unified ads API/MCP vendors that already hold approved apps (Zernio, Unified.to, AdKit, Pipeboard, InsightfulPipe, Composio), (b) read-only data connectors for reporting while write approval is pending, and (c) platform bulk tools (Pinterest bulk editor and bulk upsert endpoints). Browser automation or credential/session-cookie collection is explicitly prohibited by Pinterest and X and is itself a listed reason for Pinterest app denial.

### Cited Findings
- [Secondary] Zernio offers one Ads API and hosted MCP across Google, TikTok, Meta, X, OpenAI, Pinterest and LinkedIn with create/update/pause/resume and video uploads; pricing from free (2 accounts, 500 ads) to $6/month per account plus $0.01 per ad/month over 500, no ad-spend percentage. Reddit is not in its list — [Zernio blog (vendor source)](https://zernio.com/blog/mcp-for-ads)
- [Secondary] Unified.to publishes integration guides for X Ads, Reddit Ads and Pinterest Ads as part of a unified API product (implying it brokers these connections) — [Unified.to X Ads](https://unified.to/blog/how_to_get_your_x_ads_twitter_ads_api_key); [Unified.to Reddit Ads](https://unified.to/blog/how_to_get_your_reddit_ads_api_key); [Unified.to Pinterest Ads](https://unified.to/blog/how_to_get_your_pinterest_ads_api_key)
- [Secondary] AdKit (X, Reddit; Pinterest beta), Pipeboard (Reddit, Pinterest; read and write) and InsightfulPipe (X, Pinterest; create/update/pause/resume) are hosted write-capable MCP services from about $29–30/month — [Zernio blog](https://zernio.com/blog/mcp-for-ads); [AdKit ads-mcp on Glama](https://glama.ai/mcp/servers/adkit/ads-mcp)
- [Secondary] Read-only reporting connectors exist for Reddit Ads without any described allowlist step: Airbyte, Databricks Lakeflow Connect (Beta), Supermetrics — [Airbyte docs](https://docs.airbyte.com/integrations/sources/reddit-ads); [Databricks docs](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/reddit-ads-source-setup); [Supermetrics](https://docs.supermetrics.com/docs/about-reddit-ads-rate-limits.md)
- [Snippet] Pinterest has a native Ads Manager bulk editor (file-based) and API bulk download/upsert endpoints — [Pinterest Help: use the bulk editor](https://help.pinterest.com/en/business/article/use-the-bulk-editor); [Pinterest batch modification docs](https://developers.pinterest.com/docs/api-features/modify-items-in-batch/)
- [Primary] X: apps with limited legacy permissions get Standard Access, and any app gets higher token limits, only by contacting "your X representative" — i.e. a managed/partner relationship is the escalation route — [X increasing access](https://docs.x.com/x-ads-api/getting-started/increasing-access)
- [Secondary] Reddit: the partner route is `adsapi-partner-support@reddit.com`, or the advertiser's Reddit account representative for managed advertisers — [Unified.to](https://unified.to/blog/how_to_get_your_reddit_ads_api_key)
- [Primary] Pinterest lists using "a non-approved authorization method, such as collecting login credentials or session cookies, instead of OAuth" as a Standard-access denial reason — [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Snippet] Pinterest Developer Guidelines list "using any automated means or form of scraping or data extraction to access information from Pinterest" as unacceptable unless expressly permitted, bar soliciting login credentials or session cookies, and name advertising tools as an acceptable use — [Pinterest Developer Guidelines](https://policy.pinterest.com/en/node/31)
- [Snippet] X developer guidelines say automation must use only the official X API, with no scraping, browser automation or unofficial methods, and that developers may not exceed or circumvent rate limits; X updated its terms in September 2023 to ban crawling and scraping without written consent — [X developer guidelines](https://docs.x.com/developer-guidelines); [X Developer Agreement](https://docs.x.com/developer-terms/agreement); [TechCrunch, 2023-09-08](https://techcrunch.com/2023/09/08/x-updates-its-terms-to-ban-crawling-and-scraping) (2023 source; older than the 2026 target date)

### Inferences
- Browser automation of ads.x.com, ads.reddit.com or ads.pinterest.com is not a viable fallback for a commercial SaaS: it is prohibited on X and Pinterest and would jeopardize the API approvals the product depends on.
- The pragmatic sequencing is: apply for all three direct accesses immediately (X form/Ads Project, Reddit Business Manager app plus partner-support email, Pinterest Trial then Standard), ship reporting first where read access is self-serve, and bridge write gaps with a unified vendor if launch timing requires it.
- Aggregators add per-account cost and a dependency, and their Reddit write coverage is thinner (Zernio omits Reddit; AdKit and Pipeboard list it).

### Gaps
- Reddit's Ads API terms and any explicit scraping/automation clause were not found in a primary source.
- Badged partner programs (X Ads partner, Reddit partner program, Pinterest partner directory) and their entry criteria, spend minimums, or benefits (rate limits, support) were not confirmed from primary sources.
- Bulk upload file formats for X Ads Manager and Reddit Ads Manager (if any) were not researched.
- Aggregator claims come from vendor marketing; actual write depth per platform (creative types, targeting options) was not tested or independently verified.
