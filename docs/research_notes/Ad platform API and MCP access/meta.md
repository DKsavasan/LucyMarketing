# Meta (Facebook, Instagram, Messenger, Threads, WhatsApp) advertising APIs and MCP options for third-party software — state as of December 2026

Research date: 2026-12-12. Reading notes for the report writer:

- "Fetched" = I opened the page this session (content was extracted by a summarising fetch tool, so treat quoted strings as close paraphrase unless they are field names or numbers). "Snippet" = the fact came from a search-result summary and the page itself was not opened; these are weaker and are labelled.
- Meta's developer docs moved to `developers.facebook.com/documentation/...` paths; many older `/docs/...` URLs still resolve but can be stale. Where two Meta pages disagree, both are cited.
- Naming trap that recurs throughout: Meta has **two separate access concepts**. (1) Per-permission **Standard vs Advanced Access** (App Review). (2) The **Marketing API Access Tier** feature, formerly "Ads Management Standard Access", whose tiers were renamed on May 4, 2026 from Standard/Advanced to **Limited/Full**. Older blog posts and even some current Meta pages still use the old names.

## 1. What can the Marketing API do end to end (create campaigns / ad sets / ads / creatives, media, audiences, edits, reporting)? What is UI-only?

### Takeaway
The Marketing API covers the full campaign lifecycle for a third-party app: campaign → ad set → creative → ad creation, edits, status and budget changes, custom and lookalike audiences, catalogs, lead forms, and reporting through the Insights API (sync and async), across Facebook, Instagram, Messenger, Threads and (since 2026) WhatsApp surfaces. I found no official list of "Ads Manager only" features; the confirmed UI dependencies are narrow (certain Insights breakdowns must be enabled in Ads Manager first; Pages cannot be created by API; bulk legacy-campaign migration goes through a Meta contact).

### Cited Findings

**Object model and creation**
- Ads are created by POSTing to `/act_{ad_account_id}/ads` with either a `creative_id` or an inline creative spec; ad sets by POSTing to `/act_{ad_account_id}/adsets` (snippet from Meta Advantage+ and catalog-ads docs) — [Advantage+ Campaign Experience doc](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- Creative formats are image, video or carousel; creatives are created by POSTing to the ad account's `adcreatives` edge with `object_story_spec` (page ID plus `link_data` / `photo_data` with `image_hash` / `video_data` with `video_id` and thumbnail). Carousels use `link_data.child_attachments`; Dynamic Creative uses `asset_feed_spec`; catalog carousels use `template_data` with a `product_set_id` (snippet) — [Create an ad creative](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/basic-ad-creation/create-an-ad-creative); [Ad Creative reference](https://developers.facebook.com/docs/marketing-api/reference/adcreative)
- `object_story_spec` requires a `page_id`, and the acting user needs the Admin or Editor role on that Page (snippet) — [Advantage+ Campaign Experience doc](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- Only `ACTIVE` and `PAUSED` are valid statuses at creation; Meta recommends creating in `PAUSED` while testing to avoid accidental spend (snippet) — [Manage your ad object's status](https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status)
- "Calls on ANY access level are against production data" — i.e. there is no free sandbox tier implied by the access tier itself (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)

**Advantage+ campaigns (current structure)**
- From v25.0 the legacy flags `smart_promotion_type=AUTOMATED_SHOPPING_ADS` (ASC) and `SMART_APP_PROMOTION` (AAC) no longer create campaigns. An Advantage+ campaign is now an ordinary campaign that satisfies three automation criteria: Advantage+ campaign budget (budget at campaign level with a supported bid strategy), Advantage+ audience (`targeting_automation.advantage_audience: 1` on at least one ad set), and Advantage+ placements (no placement targeting or exclusions on any ad set) (snippet) — [Advantage+ Campaign Experience doc](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- The result is exposed in the read-only `advantage_state_info` field (introduced v23.0): `OUTCOME_SALES` → `ADVANTAGE_PLUS_SALES`, `APP_PROMOTION` → `ADVANTAGE_PLUS_APP`, `OUTCOME_LEADS` → `ADVANTAGE_PLUS_LEADS`; if any of `advantage_budget_state`, `advantage_audience_state`, `advantage_placement_state` is `DISABLED`, the overall state is `DISABLED` (snippet) — [Advantage+ Campaign Experience doc](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- Advantage+ creative enhancements are opt-in/opt-out per creative through `degrees_of_freedom_spec.creative_features_spec` (e.g. `image_animation`, `video_filtering`, `video_uncrop`, `product_extensions`) (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md); [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)

**Audiences**
- Custom audiences (Customer File, Website, Mobile App) are created with `POST /{ad-account-id}/customaudiences`; `audience_labels` was added on Apr 30, 2026 (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)
- Lookalike audiences are created on the same endpoint with `lookalike_spec`; from v27.0 `lookalike_spec.country` and `lookalike_spec.location_spec` are rejected and lookalikes deliver to the locations set on the ad set (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)

**Surfaces beyond Facebook/Instagram feeds**
- Threads: app ads (Feb 17, 2026), reply moderation on Threads ads (Mar 25, 2026), Page-backed Threads accounts and promoting existing posts as Threads ads (Apr 21, 2026); video ads and image carousels were added in 2025 (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md); [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- WhatsApp: "WhatsApp marketing messages" became available in the Marketing API on Aug 13, 2026; v26.0 added ads in WhatsApp Status (creative field `wamo_whatsapp_identity_spec`, carousels up to 10 cards) (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md); [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)
- Instagram: video ads in Instagram search results via the `ig_search` placement (Oct 6, 2026, gradual rollout); profile-visit optimisation goals (Jul 20, 2026) (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)
- Messaging-destination ads have their own doc section (a "Click to Instagram" guide sits under `ad-creative/messaging-ads`) (snippet) — [Ads that Click to Instagram](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/messaging-ads/click-to-instagram)
- Lead ads: forms are created with `POST /{page-id}/leadgen_forms`; v27.0 added `phone_otp_verification_type` (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)

**Reporting (Insights API)**
- Levels are `ad`, `adset`, `campaign`, `account` (snippet) — [Ad Insights reference](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- Async flow: POST to `<AD_OBJECT>/insights` returns an Ad Report Run ID that is polled until complete; the `report_run_id` expires after 30 days; async jobs can still time out, so Meta advises narrowing `time_range` and filtering (snippet) — [Insights limits and best practices](https://developers.facebook.com/docs/marketing-api/insights/best-practices/)
- From v25.0 the async report run object returns `error_code`, `error_message`, `error_subcode`, `error_user_title`, `error_user_msg` when a run fails (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)
- Attribution windows still returned: `1d_click`, `7d_click`, `28d_click`, 1-day engaged view, `1d_view`. `7d_view` and `28d_view` return no data since Jan 12, 2026 (fetched OCC page + snippet of Meta blog) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025); [Ads Insights API metric availability updates](https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/)
- History limits since Jan 12, 2026: unique-count and hourly breakdowns limited to 13 months, frequency breakdowns to 6 months, MMM breakdowns only through async jobs; totals remain available for up to 37 months (fetched OCC page + snippet of Meta blog) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025); [Ads Insights API metric availability updates](https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/)
- An `incrementality` value is accepted in `action_attribution_windows` (docs example: `1d_click,7d_click,1d_view,incrementality`); `actions` must be requested whenever `action_breakdowns` is used (snippet) — [Insights breakdowns](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns)
- Since Jun 10, 2025 `use_unified_attribution_setting` and `action_report_time` are ignored so API output matches Ads Manager (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)

**Confirmed things that need the UI or a Meta contact**
- Since Aug 6, 2026 the breakdowns `impression_device`, `hourly_stats_aggregated_by_audience_time_zone` and `frequency_value` must be enabled in Ads Manager, otherwise API requests may return no results (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)
- Pages cannot be created through the API on either access tier (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- Bulk account-level migration of legacy ASC/AAC campaigns is requested through a Meta contact; the self-serve paths are duplicating in Ads Manager or recreating via API (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)
- Existing Customer Budget Caps (ECBC) are not available in the new Advantage+ structure at all (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)

### Inferences
- A third-party portal can deliver the whole "create from scratch → publish → edit → report" loop through the API alone; the practical dependency on Meta's UI is in account setup (business portfolio, Page, payment method, enabling certain breakdowns), not in campaign operations.
- Because Advantage+ is now a derived state rather than a campaign type, a campaign builder should read back `advantage_state_info` after creation and show the user whether their choices (manual placements, non-Advantage audience, ad-set budgets) switched Advantage+ off.
- Reporting UIs must not offer 7-day or 28-day view-through windows, and any "all-time" unique/hourly/frequency views need the 13-month and 6-month caps built in.

### Gaps
- I did not open the endpoint reference pages for media upload (`/act_{id}/adimages`, `/act_{id}/advideos`), campaign creation (`/act_{id}/campaigns`), or the edit/pause/budget update calls, so those endpoint names are not cited above. The `advideos` edge is mentioned only in the Jun 1, 2026 Reels audio-swap change. From pre-2025 knowledge these are standard and long-standing, but they are unverified this session.
- No official Meta list of features that exist only in Ads Manager was found. Third-party claims about UI-only features (e.g. some AI creative generation tools) were not verified and are omitted.
- Click-to-WhatsApp and click-to-Messenger ad creation specifics (required WhatsApp Business Account linkage, creative fields) were not opened; only the existence of a messaging-ads doc section is confirmed.
- The docs disagree on the default attribution window: the current reference says the default means `["7d_click","1d_view"]`, while a v25.0 reference page lists `["7d_view","1d_click"]` (snippet) — [Ad Insights reference](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights). The first is consistent with `7d_view` being retired; treat the second as a doc error but confirm by testing.

## 2. Current API version, versioning/deprecation cadence, and significant 2025–2026 changes

### Takeaway
The current version is Marketing API **v27.0 (released November 4, 2026)**; 2026 saw three releases (v25 Feb, v26 Jul, v27 Nov) and each version lives roughly a year, with many breaking changes back-ported to all versions about 90 days after release. The biggest 2025–2026 changes for an ad-management tool are the retirement of the legacy Advantage+ Shopping/App campaign APIs in favour of the unified Advantage+ structure, the January 2026 Insights attribution/history cuts, and a steady stream of placement and targeting removals.

### Cited Findings

**Versions and lifetimes**
- Version table (fetched): v27.0 released Nov 4, 2026 (end TBD); v26.0 released Jul 29, 2026 (end TBD); v25.0 released Feb 18, 2026, available until Feb 23, 2027; v24.0 released Oct 8, 2025, available until Nov 10, 2026 — [Marketing API changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog.md)
- Versioned changes arrive with a new API version; out-of-cycle changes apply to all versions and are published roughly every two weeks (fetched) — [Marketing API changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog.md)
- Breaking changes are commonly introduced on the newest version and then applied to all versions after about 90 days (examples: ASC/AAC restriction applied to all versions "after 90 days (by May 19th 2026)"; v27 lookalike and device-expansion changes apply to all versions after a 90-day window) (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25); [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- Graph API (non-ads) versions follow a 2-year lifecycle: v19 removed May 21, 2026; v20 removed Sep 24, 2026; v21 removed Jan 21, 2027 (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25); [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)

**Advantage+ restructuring (2025–2026)**
- "From V25.0 (18th February 2026) ASC and AAC campaigns can no longer be created or updated using the Marketing API"; extended to all versions by May 19, 2026; affected endpoints `POST /{campaign-id}` and `POST /{campaign-id}/copies` (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)
- Meta stated "In V26.0 (estimated September 2026) all remaining ASC and AAC campaigns will be paused"; ECBC campaigns stayed editable until v26.0 (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)
- The unified "Advantage+ campaign experience" for Sales and App was announced in June 2025 and later extended to Leads (snippet; blog title and doc title) — [Meta blog, Jun 3, 2025](https://developers.facebook.com/blog/post/2025/06/03/advantage-plus-campaign-experience-for-sales-and-app); [Advantage+ Campaign Experience doc](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- v26.0: ad sets with relaxable (non-broad) targeting must set `advantage_audience` explicitly to `1` or `0`, otherwise creation fails with `ADS_TARGETING__REQUIRE_EXPLICIT_ADVANTAGE_AUDIENCE_FLAG`; applies to all versions once v25.0 is retired (fetched) — [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)
- Oct 22, 2026: new immutable campaign field `is_pca_unified`, which requires `OUTCOME_SALES` (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)

**Defaults that now turn on unless the API caller opts out**
- v27.0: "Reach more people across other mobile devices" is on by default for eligible Sales ad sets that target by `user_device`/`user_os`; set `targeting.targeting_automation.individual_setting.device` to `0` to keep delivery restricted (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- v27.0: Meta may auto-enable catalog `product_extensions` on creatives for high-confidence product-set matches; opt out with `enroll_status: OPT_OUT` (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- v26.0: eligible creatives default to `destination_type = WEBSITE_AND_SHOP` when the advertiser has a shop; opt out with `WEBSITE_AND_SHOP_OPT_OUT` (fetched) — [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)

**Removals and deprecations**
- v26.0 (all versions by Oct 27, 2026 unless noted): Instagram Explore as an explicit placement (errors on v26+), Messenger Stories placement, poll ads (`poll_spec`), `applink_treatment=web_only` for Web+App campaigns, and delivery-estimate fields `daily_outcomes_curve`, `budget_guardrail`, `estimate_dau` (fetched) — [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)
- v27.0: Catalog Batch API (`POST /{catalog-id}/batch`) deprecated in favour of the Catalog Items Batch API; `meta_moment_maker_spec` removed (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- 2025: Messenger Inbox placement (`messenger_home`) removed (all versions Nov 11, 2025) (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- Jun 22, 2026: `breakdowns=dma` no longer supported; use `breakdowns=comscore_market` (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)
- Legacy objectives such as `CONVERSIONS` and `LINK_CLICKS` return a 400 error on new campaigns; `OUTCOME_*` objectives are required (source is a third-party README, not Meta) — [pipeboard-co/meta-ads-mcp README](https://github.com/pipeboard-co/meta-ads-mcp)

**Attribution and measurement**
- Jan 12, 2026: `7d_view` and `28d_view` stopped returning data, plus the 13-month / 6-month history caps described in section 1 (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- June 2026 (Page/organic insights, not ads Insights): a "Viewers" metric replaces legacy reach, and post/page/story/video reach and impression metrics are deprecated in favour of Media Views / Media Viewers (fetched) — [v25 announcement](https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25)

**Other 2025–2026 changes worth knowing**
- Aug 18, 2025: `is_adset_budget_sharing` on campaigns lets ad sets share up to 20% of budget (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- Oct 19, 2026: creative audience pairing — age and gender can be set on the creative, opt-in per ad set via `creative_audience_pairing` (fetched) — [2026 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026.md)
- Graph protocol changes from v26.0 (all versions Oct 27, 2026): `date_format` parameter errors; `pretty`, `debug`, `If-None-Match` ignored; root `GET /?ids=...` requests error (fetched) — [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)

### Inferences
- With three releases in 2026 and roughly 12-month lifetimes, a SaaS should budget for a version upgrade about every four months and should monitor the out-of-cycle page (fortnightly) because those changes hit every version without a version bump.
- The trend across v26 and v27 is Meta defaulting automation on (device expansion, product extensions, shop destinations, explicit Advantage+ audience flag). A portal that wants predictable behaviour has to send explicit opt-in/opt-out values rather than omit fields.

### Gaps
- Conflict on dates: a search snippet of the changelog index showed v24.0 ending Oct 6, 2026 and v23.0 ending Jun 9, 2026, whereas the fetched changelog page shows v24.0 ending Nov 10, 2026. I used the fetched page; the snippet may reflect an older cached copy.
- The v25 post predicted v26.0 for "estimated September 2026" with all remaining ASC/AAC campaigns paused at that release; v26.0 actually shipped Jul 29, 2026, and the v26.0 changelog content I retrieved did not mention the pause. Whether and when legacy ASC/AAC campaigns were force-paused is unconfirmed.
- I did not open the v23.0 and v24.0 changelogs, so 2025 versioned changes (as opposed to out-of-cycle ones) are under-covered here.
- End-of-availability dates for v26.0 and v27.0 are "TBD" on Meta's page.

## 3. Official Meta MCP server and community MCP servers

### Takeaway
Yes — Meta runs an official, Meta-hosted **Ads MCP server at `https://mcp.facebook.com/ads`** with both read and write tools; it launched in open beta on April 29, 2026 and was opened to "any developer with their own Meta app" on July 16, 2026, with a dedicated `ads_mcp_management` permission that needs Advanced Access (App Review) when managing other businesses' data. The best-known community server is Pipeboard's `meta-ads-mcp` (about 1.4k GitHub stars, Business Source License 1.1 — not open source for hosted-competitor use).

### Cited Findings

**Official: Meta ads MCP server (part of "Meta Ads AI Connectors")**
- It is "a Meta-hosted Model Context Protocol server", remote-hosted at `https://mcp.facebook.com/ads`, and "works with any MCP-compatible AI agent" (fetched) — [Ads MCP Server overview](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview)
- Tool categories: reporting; ad/ad set/campaign creation and management; catalog creation and management; signals and datasets (signal health/quality); help and troubleshooting (Business Help Center search); A/B tests and conversion lift studies; activity logs (fetched) — [Ads MCP Server overview](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview)
- Write scope per Meta's blog: create, edit and delete campaigns, ad sets and ads; create, update and delete custom audiences; create catalogs, add products, set up product sets; create and manage A/B tests and conversion lift studies. Read scope: performance reporting (spend, impressions, CTR, ROAS) with date ranges and breakdowns by age, gender, platform; signal health; help articles (fetched) — [Meta developer blog, Jul 16, 2026 (updated Sep 22, 2026)](https://developers.facebook.com/blog/post/2026/07/16/meta-ads-mcp-server/)
- Initial launch: announced April 29, 2026 as "Meta Ads AI Connectors" — the ads MCP server plus a companion Ads CLI — in open beta, positioned for Claude and ChatGPT, with a Meta-authenticated connection needing no developer credentials (third-party report of a Meta for Business post) — [PPC Land](https://ppc.land/meta-opens-its-ad-system-to-claude-and-chatgpt-with-new-ai-connectors/)
- July 16, 2026: Meta opened the server to "any developer with their own Meta app"; "Any app can now connect to the ads MCP server", but access to individual tools rolls out gradually (fetched) — [Meta developer blog](https://developers.facebook.com/blog/post/2026/07/16/meta-ads-mcp-server/)
- Setup with your own app: add the use case "Create & manage ads with ads MCP server" (under "Ads and monetization") in the App Dashboard. Owning an app is optional for an advertiser using the connector directly (fetched) — [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)
- Authentication options: (a) OAuth via the Facebook Login for Business dialog (Facebook account or Meta Managed Account; redirect URL must match the MCP client); (b) a user access token sent as a Bearer token; (c) a system user access token for server-to-server use — but "Admin-role system user access tokens can't access the ads MCP server", only Employee-role system users (fetched) — [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)
- Permissions: minimum `ads_mcp_management` plus `ads_read` or `ads_management`; optional for more tools: `ads_management`, `catalog_management`, `business_management`, `pages_show_list`, `instagram_basic` (fetched) — [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)
- App Review: parties managing data for other businesses (agencies, partners) must request Advanced Access on `ads_mcp_management` (fetched) — [Meta developer blog](https://developers.facebook.com/blog/post/2026/07/16/meta-ads-mcp-server/)
- Agent controls: rules define what an agent may do on an ad account or catalog (e.g. read-only performance access); rules can be set in bulk through a Marketing API endpoint; developers can surface these agent-permission settings to their own customers (fetched) — [Meta developer blog](https://developers.facebook.com/blog/post/2026/07/16/meta-ads-mcp-server/)
- Named clients in Meta's setup docs: Claude Code (`claude mcp add` with `--client-id` = app ID) and ChatGPT developer mode (fetched) — [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)
- Early integrators named by trade press: Snowflake, Salesforce, Triple Whale (third-party) — [PPC Land](https://ppc.land/meta-opens-ads-mcp-to-any-app-cutting-integration-code-to-zero/)
- Meta also has a separate read-only "Developer Tools" MCP server, distinct from the ads server (third-party) — [PPC Land](https://ppc.land/meta-opens-ads-mcp-to-any-app-cutting-integration-code-to-zero/)
- Third-party write-ups say the April beta exposed 29 tools, that entities are created paused by default, and that the server is free during open beta (snippets from vendor blogs; not confirmed in Meta's pages I fetched) — [mcp.directory](https://mcp.directory/blog/meta-ads-cli-mcp); [DEV Community post](https://dev.to/mattkundo/meta-ads-mcp-launch-ai-agents-can-now-run-your-campaigns-mkdm-4gnl)

**Community / third-party**
- `pipeboard-co/meta-ads-mcp`: about 1.4k stars, 291 forks, 551 commits, 12 open issues; describes itself as an "independent open-source project" and "not Meta's official server"; its hosted service Pipeboard is described by the vendor as a "badged Meta Business Partner" (fetched; vendor's own claims) — [GitHub](https://github.com/pipeboard-co/meta-ads-mcp)
- Licence: Business Source License 1.1 (licensor Artell Soluções Tecnológicas Ltda), converting to Apache 2.0 on January 1, 2029; free to use and modify but may not be offered as a competing hosted service. Earlier releases were MIT (before 0.4.1) and Apache-2.0 (0.4.1 to before 0.10.0) (fetched README + snippets) — [GitHub](https://github.com/pipeboard-co/meta-ads-mcp); [PyPI](https://pypi.org/project/meta-ads-mcp); [Snyk](https://security.snyk.io/package/pip/meta-ads-mcp)
- Local tool list (28 tools): 9 write tools (`create_campaign`, `create_adset`, `create_ad`, `create_ad_creative`, `update_ad_creative`, `upload_ad_image`, `update_ad`, `update_adset`, `create_budget_schedule`) and 19 read tools (accounts, campaigns, ad sets, ads, creatives, `get_insights`, targeting search). The vendor claims 130+ tools on its hosted version. New campaigns default to `PAUSED` (fetched) — [GitHub](https://github.com/pipeboard-co/meta-ads-mcp)
- Auth: recommended path is Pipeboard's remote MCP (OAuth through Pipeboard, or a Pipeboard API token); self-hosting requires creating your own Meta developer app. Pipeboard has a free plan and paid tiers (prices not on the README) (fetched) — [GitHub](https://github.com/pipeboard-co/meta-ads-mcp)
- GoMarble's `facebook-ads-mcp-server` is repeatedly cited in comparison posts as a free, self-hosted, read-only open-source option (snippet; vendor comparison blogs) — [Coupler.io comparison](https://blog.coupler.io/best-meta-ads-mcp-servers/amp/)
- Other commercial hosted Meta-ads MCP products exist (comparison lists name roughly eight); these are vendor round-ups with commercial interests (snippet) — [Superscale comparison](https://superscale.ai/compare/best-meta-ads-mcp-servers)

### Inferences
- For a multi-tenant portal the official MCP server is a second integration surface on top of the same Meta app and OAuth flow, not a way around App Review: serving clients still needs Advanced Access, now on one additional permission (`ads_mcp_management`).
- The official server is better suited to an in-product AI assistant than to the portal's core CRUD and reporting pipeline: tool availability is rolling out per ad account, Meta publishes no rate limits for it, and its coverage of creative/media upload is not documented in the pages I retrieved. The Marketing API remains the dependable path for deterministic workflows.
- Pipeboard's BSL licence specifically blocks offering it as a competing hosted service, which is close to what a SaaS portal would be doing if it embedded that code; it is usable as a reference, not as a dependency, without legal review.
- The restriction to Employee-role system users suggests Meta deliberately limits the blast radius of autonomous agents; combined with agent rules, a portal can offer customers read-only versus read-write agent modes.

### Gaps
- Meta's pages do not label the server "GA" or "beta" after July 2026; the "open beta" label comes from the April launch coverage. Current formal status is unconfirmed.
- No Meta-published rate limits, pricing, SLA, or full per-tool inventory were found (the tool lists live on category sub-pages I did not open). The "29 tools", "paused by default" and "free during beta" claims are third-party only.
- I did not locate or open Meta's original April 29, 2026 Meta for Business announcement or the Ads CLI documentation; CLI details (install, licence, capabilities) are unverified.
- GoMarble and other community servers were not opened directly; stars, licence and maintenance status are unverified.
- Whether the September 22, 2026 update to Meta's blog changed anything substantive beyond bulk agent rules is not clear from the page.

## 4. Access requirements for a multi-tenant SaaS (app, verification, App Review, permissions, tiers, tokens, timelines, rejections)

### Takeaway
A SaaS that manages other businesses' ad accounts needs a Meta app with a Marketing API use case, a verified business, Tech Provider access verification, App Review for **Advanced Access** on each permission it uses (`ads_management`, `ads_read`, `business_management`, Page permissions), and the separately gated **Marketing API Access Tier: Full Access** (500 calls in 15 days at under 15% errors) to get production rate limits. Third-party practitioners report roughly 10–20 days for review; Meta publishes no timeline that I found.

### Cited Findings

**App setup and use cases**
- App creation is use-case based. Marketing API use cases: "Create & manage ads with Marketing API", "Measure ad performance data with Marketing API", "Capture & manage ad leads with Marketing API" (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md)
- All three use cases include `ads_management`, `ads_read`, `business_management`, `pages_read_engagement`, `pages_show_list`, `public_profile` and the access-tier feature. "Create & manage ads" optionally adds `page_manage_ads`, `catalog_management`, `threads_business_basic`; the leads use case adds `leads_retrieval` (required), `page_manage_ads` (required) and `page_manage_metadata` (optional) (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md)
- `instagram_basic` is not listed in the Marketing API use cases, but is listed as an optional permission for the ads MCP server (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md); [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)

**Per-permission access levels (App Review)**
- Business apps are automatically approved for Standard Access on all permissions and features; Advanced Access must be "approved through the App Review process on an individual permission and feature basis" (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- Standard Access to `ads_read`/`ads_management` is sufficient only if the app manages your own ad account; managing other people's ad accounts requires Advanced Access to `ads_read` and/or `ads_management` (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- App Review applies when "your app will access data your don't own or manage"; submission requires app icon, category, privacy policy URL and user data deletion settings, plus a usage description and a screen recording for each Advanced Access permission (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md)
- Clients grant access through OAuth with the `scope` parameter (e.g. `scope=ads_management`); app roles are Admin, Developer, Tester (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)

**Business verification and Tech Provider**
- "Become a Tech Provider if this app will be for clients or other business portfolios." Requirements: verify your business; "Verify that your business is allowed to access another business portfolio's data" (access verification); complete App Review. All must be complete before the app can be published (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md)
- An unverified business portfolio can be attached to the app, "however it must be verified before you can run ads" (fetched) — [Marketing API use cases](https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md)
- Platform Terms define a Tech Provider as a developer whose "primary purpose is to enable Users thereof to access and use Platform or Platform Data", with client-data segregation duties (see section 7) (fetched) — [Meta Platform Terms](https://developers.facebook.com/terms/)

**Marketing API Access Tier (formerly Ads Management Standard Access)**
- Renamed effective May 4, 2026: feature "Ads Management Standard Access" → "Marketing API Access Tier"; lower tier "Standard Access" → "Limited Access"; upper tier "Advanced Access" → "Full Access". Not a breaking change; the permission identifier is unchanged (fetched) — [Meta developer blog](https://developers.meta.com/blog/updates-to-ads-management-standard-access-feature/)
- Limited Access is granted automatically when the Marketing API product is added. It is "For development only" and "Not for production apps running for live advertisers": heavy per-ad-account rate limits, 1 system user + 1 admin system user, no Business Manager API access to manage ad accounts, user permissions or Pages (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- Full Access: light rate limiting, 10 system users + 1 admin system user, full Business Manager and Catalog API access. Requested via "+Upgrade" in the App Dashboard (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- Qualification for Full Access: at least 500 Marketing API calls in the past 15 days (cut from 1,500) and an error rate below 15% measured over the last 500 calls. Requirements and progress are now shown in the App Dashboard, and a screen recording is no longer required for this feature (fetched) — [Meta developer blog](https://developers.meta.com/blog/updates-to-ads-management-standard-access-feature/)

**Tokens and login**
- Facebook Login for Business is the OAuth dialog used by the official MCP flow, and system user tokens are supported for server-to-server use (fetched) — [Ads MCP Server get started](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started)
- System-user quotas are tied to the access tier (1 vs 10 system users) (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)

**Timelines and rejection reasons (third-party, consultancy with a commercial interest — treat as anecdotal)**
- Reported Meta review time for `ads_read`/`ads_management` Advanced Access: 10–20 days, "less or more"; preparation about 3 days for a new app — [Aman Deep Singh consultancy blog, 2026](https://singhamandeep.com/facebook-ads-api-permission-app-review/)
- Reported sequence: Business Verification first → reach the 500-call threshold → submit Advanced Access with per-permission justification → demonstrate a working client-account onboarding flow → annual Data Use Checkup afterwards (60-day notice; app deactivated if missed) — [Aman Deep Singh consultancy blog](https://singhamandeep.com/facebook-ads-api-permission-app-review/)
- Reported common rejections: generic use-case descriptions; an integration that only touches the developer's own ad accounts; submitting before Business Verification completes; confusing the access-tier feature with the `ads_management` permission; missing dependency permissions (`business_management`, `pages_read_engagement`); requesting `ads_management` when the product only reads data; demo not matching the stated use case — [Aman Deep Singh consultancy blog](https://singhamandeep.com/facebook-ads-api-permission-app-review/)
- Reported screencast content: full Facebook login flow, then ad data shown in the app; for `ads_management`, also creating or changing a campaign/ad (author's practice, not a written Meta rule) — [Aman Deep Singh consultancy blog](https://singhamandeep.com/facebook-ads-api-permission-app-review/)

### Inferences
- There is a chicken-and-egg step: Full Access needs 500 successful calls in 15 days, but before Advanced Access the app can only touch ad accounts owned by people with a role on the app. The team will need to generate that traffic against its own or test ad accounts (Limited tier allows a score of only 60 per 5 minutes per account, so this must be spread out — see section 5).
- Order of operations for a new SaaS is roughly: create app with the "Create & manage ads" and "Measure ad performance" use cases → business verification → build a real OAuth onboarding flow → accumulate 500 clean calls → App Review for Advanced Access on each permission plus the access-tier upgrade → Tech Provider access verification → publish. Budget several weeks end to end.
- Request only the permissions the product demonstrably uses; each one needs its own justification and screencast, and over-requesting is a commonly reported rejection cause.
- "Meta Business Partner" badging is a separate commercial programme, not a prerequisite for API access — nothing in the official access docs I fetched requires it.

### Gaps
- Meta's own published App Review and business-verification timelines were not found; the 10–20 day figure is one consultancy's claim.
- Whether Business Verification is formally required for every Advanced Access ads permission is asserted by third parties; Meta's authorization page says only that verification is required "if your app will access sensitive data", and the use-case page lists it as a Tech Provider step.
- Token lifetimes (long-lived user tokens vs non-expiring system user tokens), the Facebook Login for Business "configuration" model, and the practical choice between per-client user tokens and client-side system users were not covered by any page fetched this session. From pre-2025 knowledge: long-lived user tokens last about 60 days and system user tokens can be non-expiring — unverified for late 2026.
- Meta Business Partner programme requirements and benefits (badge, support access) were not researched; Pipeboard's "badged Meta Business Partner" self-description is the only mention.
- The use-case page still uses the old feature name "Ads Management Standard Access", so some dashboard labels may lag the May 2026 rename.

## 5. Rate limits (Business Use Case limits, tiers, development-tier limits)

### Takeaway
Limits are per ad account and scale steeply with the Marketing API Access Tier: the Limited (development) tier allows a rolling score of only 60 points per 5 minutes and 300 management calls per hour, versus 9,000 points and 100,000+ calls per hour on Full Access. Several hard caps apply regardless of tier — notably 4 budget changes per hour per ad set and 100 create/edit requests per second per app-and-account pair.

### Cited Findings
All from Meta's rate-limiting page (fetched) — [Marketing API rate limiting](https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting)

- **Ad-account scoring limit:** reads cost 1 point, writes 3 points, summed over a 300-second decay window. Limited/Development tier: max score 60, blocked 300 s when hit. Full Access: max score 9,000, blocked 60 s. Errors: code `17` (subcode `2446079`) and `613` (subcode `1487742`).
- **Business Use Case (BUC) quotas, per ad account per hour:**
  - `ads_management`: 100,000 (Full) or 300 (Dev) + 40 × active ads.
  - `ads_insights`: 190,000 (Full) or 600 (Dev) + 400 × active ads − 0.001 × user errors.
  - `custom_audience`: lower bound 190,000 (Full) or 5,000 (Dev) + 40 × active custom audiences, capped at 700,000.
  - Catalog Management: 20,000 + 20,000 × log2(unique users); Catalog Batch: 200 + 200 × log2(unique users).
  - Quota can also depend on total CPU time and wall time; errors `80000`, `80003`, `80004`, `80014`.
- **QPS cap:** 100 requests per second per app + ad account combination for create/edit calls on campaigns, ad sets and ads (error `613`, subcode `5044001`).
- **Concurrent edits:** by default one edit per object every 30 seconds per endpoint (error `613`, subcode `4841018`).
- **Ad set budget changes:** `daily_budget` / `lifetime_budget` can change 4 times per hour per ad set; exceeding blocks budget changes for an hour (error `613`, subcode `1487632`).
- **Account spend-limit changes:** `spend_cap` / `spend_cap_action` limited to 10 changes per day per ad account (error `17`, subcode `1885172`).
- **Ads per account:** ad creation volume is limited per ad account based on its daily spend limit (error `613`, subcode `1487225`).
- **Insights platform limit:** app-level, capacity-based; when hit, all Insights calls for the app are throttled (error `4`, subcodes `1504022` / `1504039`). **App-level limit:** based on the app's total users (error `4`).
- **Abuse prevention:** quota can be temporarily reduced for abnormal traffic (error `613` with no subcode).
- **Headers:** `X-Ad-Account-Usage` (`acc_id_util_pct`, `reset_time_duration`, `ads_api_access_tier`), the BUC usage header (`call_count`, `total_cputime`, `total_time`, `estimated_time_to_regain_access`), and `X-FB-Ads-Insights-Throttle` (`app_id_util_pct`, `acc_id_util_pct`, `ads_api_access_tier`).
- Insights sync and async calls count against the same limit, by application and by ad account; queries that apply breakdowns to reach older than 13 months are limited to 10 async requests per ad account per day (snippet) — [Insights limits and best practices](https://developers.facebook.com/docs/marketing-api/insights/best-practices/)

### Inferences
- On the Limited tier a single campaign build (campaign + ad set + creative + ad = 4 writes = 12 points) uses a fifth of the 5-minute budget, so about five full builds per ad account per 5 minutes; this tier is workable for development and for reaching the 500-call threshold, not for customers.
- The 4-per-hour ad set budget cap and the 30-second per-object edit spacing directly constrain automated budget pacing or rules features; the portal should queue and coalesce edits rather than fire them as users click.
- Because limits are per ad account, a multi-tenant app scales horizontally across clients, but the app-level Insights limit is shared — heavy reporting syncs for all tenants should use async jobs, backoff on the throttle header, and staggered schedules.

### Gaps
- The fetched page names the BUC header `X-Business-Use-Case`; Meta's Graph API docs have historically called it `X-Business-Use-Case-Usage`. Verify the exact header name against live responses.
- No numeric "spend-based tier" table was found beyond the statement that ad volume limits depend on the account's daily spend limit; older per-account ad-count limits by Page size were not re-verified.
- Rate limits for the official ads MCP server are not published.

## 6. Conversions API and pixel/dataset management through API

### Takeaway
Server-side events are sent by POSTing to `/{DATASET_ID}/events` with a dataset-scoped token, and a "Conversions API as a Platform" path exists for SaaS products acting for many advertisers. Programmatic dataset creation is documented for messaging assets (WhatsApp Business Account, Page); I could not confirm this session the general endpoint for creating a web pixel/dataset under a client's ad account or business.

### Cited Findings
- Events are sent with `POST https://graph.facebook.com/{version}/{DATASET_ID}/events?access_token={TOKEN}` (Meta's example still shows v16.0; tokens created since v12.0 work with all available versions) (snippet) — [Conversions API get started](https://developers.facebook.com/documentation/ads-commerce/conversions-api/get-started)
- Two token routes: (a) Events Manager — recommended; clicking Manage next to Conversions API auto-creates a Conversions API app and system user; with this route "your app does not need to go through App Review" and no permissions need to be requested; (b) Business Settings — assign the pixel to a system user and generate a token (snippet) — [Conversions API get started](https://developers.facebook.com/documentation/ads-commerce/conversions-api/get-started)
- Meta publishes a dedicated guide for SaaS/platform integrators, plus a Facebook Login for Business "Conversions API integration template" and a "Meta Business Extension for Conversions API" option (snippet; titles only) — [Set up Conversions API as a Platform](https://developers.facebook.com/documentation/ads-commerce/conversions-api/set-up-conversions-api-as-a-platform); [FLfB Conversions API integration template](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business/conversions-api-integration-template/)
- For business messaging, a dataset can be created by API from a `whatsapp_business_account_id` (or Page ID) and access token via the Dataset API; if one already exists its ID is returned (snippet) — [Conversions API for Business Messaging](https://developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging)
- The acting user or system user needs at minimum the "Partial access → Use events dataset" permission on the dataset; Meta recommends a long-lived system user token for the Dataset Quality API, which exposes event-match/quality data programmatically (snippet) — [Dataset Quality API](https://developers.facebook.com/documentation/ads-commerce/conversions-api/dataset-quality-api)
- Other variants: Conversions API for App Events, offline events, and CRM ("Integrate as a Platform") (snippet; titles only) — [App events](https://developers.facebook.com/documentation/ads-commerce/conversions-api/app-events); [Offline events](https://developers.facebook.com/documentation/ads-commerce/conversions-api/offline-events); [CRM for platforms](https://developers.facebook.com/documentation/ads-commerce/conversions-api/guides/conversions-api-crm-for-platforms)
- Business SDK v26 added Conversions API Parameter Builder integration (fetched) — [v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)
- The official ads MCP server exposes dataset signal health and quality diagnostics (fetched) — [Ads MCP Server overview](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview)

### Inferences
- A portal has two viable patterns: have each client generate a dataset token in Events Manager and paste it in (no App Review impact), or implement the platform/partner flow so tokens and dataset access are granted during OAuth onboarding. The second is smoother but adds review scope.
- Showing clients their event-match quality inside the portal is feasible through the Dataset Quality API.

### Gaps
- I did not open the "Set up Conversions API as a Platform" page, so its exact requirements (permissions, `partner_agent` attribution, client system user tokens) are not captured.
- The general endpoint for creating a pixel/dataset under an ad account (historically `POST /act_{id}/adspixels`), limits on pixels per account, and dataset sharing between ad accounts by API were not verified this session; that endpoint name is from pre-2025 knowledge only.
- Event deduplication rules, required customer-information parameters, and data-processing options (Limited Data Use) were not researched.

## 7. Policy restrictions (special ad categories, ad review after API creation, Platform Terms)

### Takeaway
Every campaign created by API must declare `special_ad_categories`, every ad still passes Meta's ad review after creation (status `PENDING_REVIEW` until cleared), and a SaaS serving clients is a "Tech Provider" under the Platform Terms: it may process each client's data only for that client, must keep clients' data separate, must not sell or repurpose Platform Data, and is subject to audits and annual Data Use Checkup.

### Cited Findings

**Special ad categories**
- `special_ad_categories` is mandatory on campaign creation; campaigns with nothing to declare pass `NONE` or an empty array. Values include `HOUSING`, `EMPLOYMENT`, `FINANCIAL_PRODUCTS_SERVICES`, `ISSUES_ELECTIONS_POLITICS`, `NONE` (snippet) — [Special ad categories](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category)
- `FINANCIAL_PRODUCTS_SERVICES` replaced `CREDIT` on Jan 14, 2025; calls using `CREDIT` fail; financial-products advertisers face audience restrictions similar to housing and employment (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- From March 2025 some customer-list custom audiences became ineligible for housing, employment and financial-products ad sets, with an API field for compliance certification (snippet) — [2024 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2024)
- Social issue, election and political ads have not been allowed in the EU since Oct 6, 2025 (TTPA regulation) (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- Regional identity requirements exist at ad-set level: `regional_regulated_categories` accepts `BRAZIL_REGULATION` with `universal_beneficiary` and `universal_payer` (Dec 8, 2025), resolving "No beneficiary/payer provided" errors (fetched) — [2025 out-of-cycle changes](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2025)
- Some automation features are unavailable in Special Ad Categories (e.g. the v27 device-expansion default) (fetched) — [v27.0 changelog](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)

**Ad review after API creation**
- New ads go through post-processing, then `PENDING_REVIEW`, then revert to the selected `ACTIVE` or `PAUSED` status; processing errors produce `WITH_ISSUES` (snippet) — [Post-processing for ad creation and edits](https://developers.facebook.com/documentation/ads-commerce/marketing-api/using-the-api/post-processing)
- `effective_status` (including `PENDING_REVIEW`, `DISAPPROVED`) and `ad_review_feedback` are readable on the Ad object; Meta recommends a webhook or the Ad Rules Engine to catch disapprovals (snippet) — [Ad reference](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- `execution_options` supports `validate_only` and `synchronous_ad_review` to surface some policy errors at creation time, but synchronous results "do not represent the final decision of full review" (snippet) — [Ad reference](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)

**Platform Terms (fetched) — [Meta Platform Terms](https://developers.facebook.com/terms/)**
- §3.a.iv: no "Selling, licensing, or purchasing Platform Data."
- §3.a.v: no processing Platform Data without valid user consent "to build or augment user profiles".
- §3.a.ii: no using Platform Data for eligibility determinations (housing, employment, insurance, credit and similar).
- §3.a.vi: no attempts to "decode, circumvent, re-identify, de-anonymize" Platform Data.
- §3.a.vii–viii: processing limited to the permitted purposes in Meta's developer docs; material changes in scope require re-submission to App Review.
- §5.b.ii.1 (Tech Providers): process data "on behalf of and at the direction of your Client", never "for your own purposes or another Client's or entity's purposes". §5.b.ii.2: keep each Client's Platform Data "separately from that of other Clients".
- §5.a: Service Providers (sub-processors) must process "solely for you and at your direction"; you are liable for them and must list them on request.
- §3.d: delete Platform Data when no longer needed for a legitimate business purpose, when the product stops operating, or when a user requests it or closes their account (aggregated/de-identified data excepted).
- §6: safeguards that "Meet or exceed industry standards"; never request or collect Meta login credentials; "protect and not transfer, share, or solicit Meta user IDs, access tokens, or app secrets" (except to a Service Provider); notify Meta of incidents "as soon as practicable".
- §7: Meta may audit up to once per calendar year with at least 10 business days' notice (more often under a "Necessary Condition"); you reimburse audit costs if non-compliant; Meta "may take enforcement action at any time"; and may remove access to any API or permission the app has not used within a 28-day period (§7.e.iii).
- A Data Use Checkup is required annually, with app deactivation if missed (third-party description citing Meta's FAQ) — [Aman Deep Singh consultancy blog](https://singhamandeep.com/facebook-ads-api-permission-app-review/)

### Inferences
- Cross-client benchmarking, pooled audience modelling, or training models on combined client ad data would collide with §5.b.ii (no use for another client's purposes; data kept separate) unless data is properly aggregated/de-identified — get legal review before building such features.
- The campaign builder must make the special-ad-category declaration an explicit step and must treat "created" and "live" as different states, polling `effective_status` (or subscribing to webhooks) and surfacing `ad_review_feedback` to the user.
- §7.e.iii means rarely used permissions can be revoked for inactivity; do not request permissions for roadmap features that will not see traffic.
- Token handling is a compliance item, not just a security one: tokens must be stored server-side and never shared outside declared service providers.

### Gaps
- The Platform Terms text retrieved has no advertising-specific section; Meta's Business Tools Terms (§2.b.i.2 references them), Advertising Standards, and any Marketing API-specific policy page (historically covering e.g. pricing transparency or restrictions on ad-network use of ad data) were not opened. Older (pre-2024) developer policies contained ads-API-specific rules; whether equivalents exist in late 2026 is unverified.
- The full current list of special ad category values and country applicability was taken from a search snippet, not a fetched page.
- The exact `ad_review_feedback` schema and review turnaround times are not documented in what I retrieved.

## 8. Cost: is the API free?

### Takeaway
Meta charges no fee for Marketing API, Conversions API or (per third-party reports) the ads MCP server; the costs are ad spend, engineering, and compliance. Meta's terms explicitly reserve the right to change this.

### Cited Findings
- Platform Terms §11.f: "We do not guarantee that Platform will always be free." The terms contain no fee schedule or pricing (fetched) — [Meta Platform Terms](https://developers.facebook.com/terms/)
- None of the official access, authorization, rate-limit or access-tier pages fetched mention any fee; access is gated by tier, review and rate limits instead (fetched) — [Marketing API Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization); [Marketing API rate limiting](https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting)
- Meta's official ads connector is described as free by third parties (one says "free during open beta") — [pipeboard-co/meta-ads-mcp README](https://github.com/pipeboard-co/meta-ads-mcp); [mcp.directory](https://mcp.directory/blog/meta-ads-cli-mcp)
- If non-compliance is found in an audit, the developer reimburses Meta's audit costs (§7.c.vi) (fetched) — [Meta Platform Terms](https://developers.facebook.com/terms/)
- Third-party hosted MCP services are commercial: Pipeboard has a free plan plus paid tiers (fetched) — [pipeboard-co/meta-ads-mcp README](https://github.com/pipeboard-co/meta-ads-mcp)

### Inferences
- Budget for the indirect costs: a version migration roughly every four months, App Review and annual Data Use Checkup upkeep, and security controls to the "industry standards" bar in §6.
- "Free during open beta" wording in third-party coverage leaves open that Meta could price the MCP server later; nothing official says it will.

### Gaps
- No explicit Meta statement that the Marketing API is free of charge was found; the conclusion rests on the absence of any pricing in official docs plus §11.f.
- WhatsApp marketing messages sent through the Marketing API (added Aug 13, 2026) are presumably billed per message under WhatsApp Business pricing; this was not researched.
