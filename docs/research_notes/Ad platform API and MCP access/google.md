# Google advertising APIs and MCP options for third-party software (Google Ads, YouTube, DV360, CM360) — state as of 12 December 2026

Method note for the report writer: every finding below was pulled from a live page on 2026-12-12 unless marked otherwise. Items marked **[snippet]** come from a search-result summary of the cited page rather than a full read of it, so treat exact numbers there as less certain. Items marked **[old source]** are from pages whose own date stamp predates 2025. Page contents were extracted through an automated summarizer, so short quotes are reliable but should be re-checked before being reproduced verbatim in anything contractual.

## 1. What the Google Ads API can do end to end, and which campaign types are not creatable or are restricted

### Takeaway
The Google Ads API supports full create/edit/report for Search, Display, Shopping, Performance Max, Demand Gen, App and Local Services campaigns, but classic **Video campaigns (advertising channel type VIDEO) still cannot be created or mutated through the API in late 2026**, apart from a few narrow exceptions added in v24. Google's documented route for programmatic YouTube advertising is Demand Gen or Performance Max; Smart campaigns and call-only ads can no longer be created at all.

### Cited Findings
- Campaign types listed as supported for creation and management: Search, Display, Display expansion on Search, Shopping, Performance Max (including the Travel Goals subtype), Demand Gen, App, Local Services — [Campaigns overview](https://developers.google.com/google-ads/api/docs/campaigns/overview)
- Video is the exception: "For some specific video campaign types, you cannot write changes with the Google Ads API." and "You can't use the API to make changes like pausing, enabling, changing targeting, or adding new ads." Reporting works for all video campaigns — [Campaigns overview](https://developers.google.com/google-ads/api/docs/campaigns/overview)
- The Video guide states the rule more bluntly: "Video campaigns cannot be created or mutated using the Google Ads API, with the following version-specific exceptions"; the API "primarily supports fetching and reporting on existing Video" campaigns — [Video campaigns overview](https://developers.google.com/google-ads/api/docs/video/overview)
- The exceptions (all from v24, April 2026): `VideoResponsiveAdInfo` became mutable (requires `videos`, `business_name`, `logo_images`); `experiment.video_experiment` can configure `YOUTUBE_CUSTOM` experiments made of Video campaigns; campaign-level `video_brand_safety_suitability` was removed in favour of the account-level field. None of the listed exceptions covers creating a new Video campaign — [Video campaigns overview](https://developers.google.com/google-ads/api/docs/video/overview); [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Google's stated alternatives for Video campaigns: "You can manage Video campaigns using Google Ads scripts." and "Demand Gen campaigns are fully supported in the Google Ads API for both creation and management." — [Video campaigns overview](https://developers.google.com/google-ads/api/docs/video/overview)
- Google's best-practice guidance is to use Performance Max or Demand Gen to fully manage YouTube video ads via the API, as both are "fully supported for both reporting and management" — [Campaigns overview](https://developers.google.com/google-ads/api/docs/campaigns/overview)
- Demand Gen creation flow: create budget, campaign, ad group, assets and ad atomically in one `GoogleAdsService.Mutate` call using temporary resource IDs; campaign uses `advertising_channel_type = DEMAND_GEN` with maximize_conversions, maximize_conversion_value, target_cpa, target_roas, target_spend or target_cpc bidding; video creatives use `ad.demand_gen_video_responsive_ad` **[snippet]** — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- Demand Gen channels now cover YouTube, Display, Gmail, Discover and (since v24.2) Google Maps — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Demand Gen has an enforced minimum daily budget of 5 USD (or local equivalent) since April 1, 2026; lower budgets fail with `BUDGET_BELOW_PER_DAY_MINIMUM` — [Deprecations and unversioned changes](https://developers.google.com/google-ads/api/docs/deprecations)
- Video Action campaigns: a 2025 Google Ads API forum thread reports video conversion campaigns being upgraded to Demand Gen, so new Video Action campaigns are not created for Sales, Leads and Website traffic objectives **[snippet]** — [adwords-api forum thread](https://groups.google.com/g/adwords-api/c/0IqmsaXbWjo). v26.1 added a `CANNOT_ACTIVATE_MIGRATED_CAMPAIGN` error for migrated Demand Gen campaigns — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Smart campaigns: "New Smart Campaigns cannot be created" as of September 23, 2026; existing ones still serve and can be updated. v25.2 added `SmartCampaignSettingService.GeneratePMaxDraftCampaign` to convert Smart campaigns to Performance Max drafts — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations); [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Call-only ads: creating new `CallAdInfo` ads is unsupported since January 2026 (removed in v23); existing ads stop serving February 2027. Use responsive search ads with call assets — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- Manual language targeting on Search, AI Max for Search and Performance Max (on Google Search) stops being supported in January 2027; adding or updating it fails with `OPERATION_NOT_PERMITTED_FOR_CONTEXT` — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- Performance Max specifics exposed via API in 2026: asset-group URL options (`tracking_url_template`, `url_custom_parameters`, `final_url_suffix`), `AUTOMATED_VIDEO_CRAWL` asset automation, `Campaign.text_guidelines` to control AI-generated text, gender exclusions, household income exclusions, Local Services Performance Max creation. With brand guidelines enabled, business name and logo must be attached at campaign level via `CampaignAsset` — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes); [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- Permissible-use definitions confirm the API surface: "Ad creation / management" covers all services for creating and managing campaigns, ad groups, ads and keywords; "Reporting" covers `GoogleAdsService.Search` / `SearchStream` and other read-only calls; "Researching keywords and recommendations" covers `RecommendationService`, `KeywordPlanIdeaService`, `KeywordPlanService` — [Access levels and permissible use](https://developers.google.com/google-ads/api/docs/access-levels)
- Other services confirmed to exist via the Explorer-restriction list: account creation and linking (`CustomerService.CreateCustomerClient`, `CustomerClientLinkService`, `CustomerManagerLinkService`), user access management, keyword planning, `AudienceInsightsService`, `ReachPlanService`, billing (`BillingSetupService`, `AccountBudgetProposalService`, `InvoiceService`) — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Reporting retention: since June 1, 2026 granular data (daily, hourly, weekly) is retained 37 months; monthly, quarterly and yearly data remains available for 11 years — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- Ads can no longer be shared across ad groups (v23); campaign `start_date` / `end_date` replaced by `start_date_time` / `end_date_time` (v23) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- App campaigns: `Campaign.view_through_conversion_optimization_enabled` added for Demand Gen and App campaigns (v24); new `AppTopCombinationView` report (v23.2) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Shopping: `Campaign.listing_type` support and `final_url_expansion_asset_view` for Shopping campaigns (v26); `PMAX_REPLACEMENT_SHOPPING` experiment type (v24.1) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)

### Inferences
- For a portal that promises "create every campaign type", the honest Google feature matrix is: Search, Display, Shopping, Performance Max, Demand Gen, App = full create/edit/report; classic YouTube Video campaigns (reach, views, in-stream, bumper, non-skippable formats bought as VIDEO campaigns) = report only, with ad-level edits on video responsive ads from v24. YouTube inventory must be offered through Demand Gen or Performance Max, or through DV360 for programmatic buyers.
- The v24 change making `VideoResponsiveAdInfo` mutable suggests Google is slowly opening Video campaigns, but nothing found says campaign creation is coming.

### Gaps
- No page read this session enumerates, per video subtype (reach, views, bumper, non-skippable), exactly which mutate operations succeed; the docs only say "some specific video campaign types" are not writable. Needs a hands-on test against a test account.
- Did not directly read the dedicated guides for Search ads (RSA), keyword criteria, audience/user-list creation, conversion-action creation, bidding strategies or image/text asset upload; their existence is implied by the permissible-use and RMF text but details (limits, field requirements) are uncited here.
- No 2026 primary source found that formally declares Video Action campaigns fully sunset in the Google Ads API; evidence is a 2025 forum thread plus the 2026 migration error code.

## 2. How YouTube ads are created programmatically; role of the YouTube Data API and YouTube Analytics/Reporting APIs

### Takeaway
Since v23.1 (February 2026) the Google Ads API can upload video files straight to YouTube through `YouTubeVideoUploadService`, so the YouTube Data API is no longer a hard dependency; the video still ends up as a YouTube video that is then wrapped in a `YoutubeVideoAsset` and attached to a Demand Gen ad or Performance Max asset group. The YouTube Analytics and Reporting APIs serve channel and content owners, not advertisers.

### Cited Findings
- `YouTubeVideoUploadService` "lets you upload videos directly to YouTube through the Google Ads API" using `CreateYouTubeVideoUpload` — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- The upload service and resource were added in v23.1 (2026-02-25), initially "only supported for REST and the Python client library"; the current guide says Java, C#, PHP, Python and Ruby client libraries handle the upload — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes); [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Destination channel: supply `channel_id` (24 characters, starts with "UC") for an advertiser-owned brand channel, which "is only supported with the user authentication flow; it cannot be used with service accounts"; omit it and the video goes to a Google-managed channel tied to the Google Ads account — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Privacy: `UNLISTED` is the default and the only option on Google-managed channels; `PUBLIC` is available on brand channels only — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Upload states are PENDING, UPLOADED, PROCESSED, FAILED, REJECTED, UNAVAILABLE; poll `you_tube_video_upload` with GAQL until PROCESSED, at which point the 11-character `video_id` is populated — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Then call `AssetService.MutateAssets` with `youtubeVideoAsset.youtubeVideoId`, and link the asset: Performance Max via `AssetGroupAssetService` with `field_type = YOUTUBE_VIDEO`; Demand Gen by adding it to `videos` in a `DemandGenVideoResponsiveAdInfo` through `AdGroupAdService.MutateAdGroupAds` — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Metadata: title required (up to 100 characters), description optional (up to 5,000); both immutable. Only `video_privacy` can be updated. `RemoveYouTubeVideoUpload` removes the video "from both the Google Ads asset library and YouTube" — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- From v26, uploads can carry a generative-content disclosure (`GENERATIVE_CONTENT` / `NON_GENERATIVE_CONTENT`); `synthetic_content_info` on assets and ads is mutable in v23 to v25 — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos); [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- REST upload uses a two-step resumable protocol at `/upload/v26/customers/{customer_id}/youTubeVideoUploads:create` — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- YouTube Data API alternative (`videos.insert`): default project quota is 10,000 units per day; uploads from unverified API projects are forced to private until the project passes a compliance audit; quota increases also require an audit **[snippet]** — [Quota and compliance audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits); [Videos: insert](https://developers.google.com/youtube/v3/docs/videos/insert)
- `videos.insert` quota cost is reported inconsistently across cached copies of Google's docs: 1,600 units in the quota calculator, 100 units in another copy, and "1 unit in a separate Video Uploads bucket" in a localized copy **[snippet, conflicting]** — [Quota calculator](https://developers.google.com/youtube/v3/determine_quota_cost); [Videos: insert](https://developers.google.com/youtube/v3/docs/videos/insert)
- YouTube Analytics API supports "real-time targeted queries to generate custom YouTube Analytics reports"; YouTube Reporting API "retrieves bulk reports containing YouTube Analytics data for a channel or content owner"; requests "must be authorized by the channel or content owner that owns the requested data" — [YouTube Analytics and Reporting APIs](https://developers.google.com/youtube/reporting)
- Ad-related data in those APIs is publisher-side: content-owner ad performance reports "provide impression-based metrics for ads that ran during video playbacks", plus estimated and actual revenue reports — [YouTube Analytics and Reporting APIs](https://developers.google.com/youtube/reporting)
- Advertiser-side YouTube ad metrics live in the Google Ads API, e.g. `youtube_comments`, `youtube_likes`, `youtube_shares` for Shorts ads and the `ad_sub_format_type` segment for non-skippable in-stream (v25), and unique reach metrics (v26.2) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Shareable previews: `ShareablePreviewService` supports `YOUTUBE_LIVE_PREVIEW` for some ad types (v23.2) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)

### Inferences
- The simplest build is: upload through the Google Ads API to the Google-managed channel (works with any auth, unlisted) and offer "publish to your own channel" as an option that needs the end user's own OAuth grant. This avoids the YouTube Data API's private-until-audited restriction and its quota entirely.
- An existing public YouTube video can be used by passing its video ID to `YoutubeVideoAsset`, since the asset is keyed on the YouTube video ID; no upload is needed in that case.
- The YouTube Analytics/Reporting APIs are only useful to the portal if it wants organic channel analytics next to paid results; they do not report on Google Ads campaign performance.

### Gaps
- File size, duration and format limits for `CreateYouTubeVideoUpload` are not stated on the guide.
- Whether a brand-channel upload requires the channel to be linked to the Google Ads account (YouTube data link) is not stated on the upload guide.
- The current authoritative `videos.insert` quota cost could not be settled; check the Quotas page in Google Cloud Console.

## 3. Current Google Ads API version, release and sunset cadence, notable 2025–2026 changes

### Takeaway
The latest version is **v26.3 (released 2026-12-09)**; v26 shipped 2026-10-14. Since 2026 Google ships a major version roughly every quarter with monthly minor releases, and each major version lives about 12 months. The biggest 2026 changes are structural: developer tokens were sunset on September 9, 2026, and conversion and audience uploads are being moved to the Data Manager API.

### Cited Findings
- 2026 releases: v23 (Jan 28), v23.1 (Feb 25), v23.2 (Mar 25), v24 (Apr 22), v24.1 (May 13), v24.2 and v23.3 (Jun 24), v25 (Jul 22), v25.1 (Aug 19), v25.2 (Sep 23), v26 (Oct 14), v26.1 (Oct 28), v26.2 (Nov 11), v26.3 (Dec 9, latest) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Sunset dates (tentative, month-level): v23.x February 2027; v24.x May 2027; v25.x August 2027; v26.x November 2027 — [Sunset dates](https://developers.google.com/google-ads/api/docs/sunset-dates)
- Policy: "Major versions have a lifespan of around 12 months."; minor versions "share the same sunset date as their corresponding major version"; "The Google Ads API aims to keep at most five major versions available at any one time."; "All API calls to a specific major version always go to the latest corresponding minor version."; minor versions "don't contain breaking changes" — [Sunset dates](https://developers.google.com/google-ads/api/docs/sunset-dates); [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- The cadence change was announced September 4, 2025: more frequent releases, each major version available for one year **[snippet]** — [More frequent releases coming for the Google Ads API](https://ads-developers.googleblog.com/2025/09/more-frequent-releases-coming-for.html)
- From v26, release blog posts and live events move to twice a quarter, each covering several releases **[snippet]** — [Announcing v26 of the Google Ads API](https://developers.google.com/ads/blog/posts/2026/10/announcing-v26-of-google-ads-api)
- Developer tokens: "Developer tokens were sunset on September 9, 2026." Sending one is "optional and ignored by the API servers"; Google "will start rejecting developer tokens in API calls in a future major version" — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index); [New onboarding experience blog, 2026-09-10](https://developers.google.com/ads/blog/posts/2026/09/new-onboarding-experience-for-google-ads-api)
- v25 breaking changes: lifecycle goal resources removed in favour of `Goal.new_customer_acquisition_goal_settings`; new `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` error when a Test-level Cloud project calls a production account — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- v26 breaking changes: `enhanced_conversions_for_leads_enabled` removed in favour of a unified `enablement_setting`; hotel-specific bid modifier and criterion fields renamed to vertical-agnostic ones; Local Services Performance Max requires `country_code` and `listing_id` — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- AI-related additions: `ADOPT_AI_MAX` experiment type and `OPTIMIZE_ASSETS` experiments (v24.1); asset automation types `GENERATE_ANIMATED_IMAGES_FROM_OTHER_ASSETS` (v25, Demand Gen multi-asset ads opted in by default), `GENERATE_LANDING_PAGE_TEXT` (v24.2, default on for Demand Gen video responsive ads), `OVERLAY_TEXT_ON_VIDEOS` (v26.2, default on for new v26 ads) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Multi-Party Authorization (approval workflow for sensitive account changes) is in beta from v24.2 and backported to v23.3, v22.2 and v21.2 — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- v26.1 added waterfall channel prioritization and budget caps on campaign budgets across Google owned-and-operated, Search partners and Display Network — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- v26.3 added lift outcome metrics (Brand Lift, Conversion Lift, Search Lift; limited availability) and a read-only `PartnerMatchUserListView` — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)

### Inferences
- A SaaS integrator should plan for two forced upgrades a year at minimum (the sunset page itself says "at most two upgrades per year" are needed) and should watch for asset-automation flags that default to opted-in with each new version, because they change what gets served without the tool asking for it.

### Gaps
- v25.1 change details and the tail of the v23 notes were not read.
- The exact future version in which sending a developer token becomes an error is not announced.

## 4. MCP servers: official Google Ads MCP, Google Analytics MCP, community servers

### Takeaway
Google's official Google Ads MCP server (`googleads/google-ads-mcp`, announced 2025-10-07 as read-only) is now "read and partial mutate": it can run GAQL reporting and create assets, upload videos and manage labels (and, per the repo README, negative keywords/shared sets), but it **cannot create, edit, pause or enable campaigns, ad groups, ads, budgets or bids**. Google does not host it; you run it locally or self-host on Cloud Run. Community servers exist that claim full campaign write access, but those claims were only seen in package listings.

### Cited Findings
**Official Google Ads MCP server**
- Announced Tuesday, October 7, 2025 by Dean Lukies, Google Ads API Team, as an open-source release; "This initial release is read-only, meaning it can be used for reporting and diagnostics." — [Open Source Google Ads API MCP Server](https://developers.google.com/ads/blog/posts/2025/10/open-source-google-ads-api-mcp-server)
- Repo: `github.com/googleads/google-ads-mcp`, Apache-2.0, about 1.3k stars, 410 forks, 197 commits; described as "An MCP (Model Context Protocol) server that enables LLMs and AI agents to query and manage Google Ads accounts." — [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)
- Current mode per Google's docs is "Read and partial mutate". Tools at v0.0.6: `list_accessible_customers`, `search` (builds GAQL from structured parameters), `get_resource_metadata` (read); `create_asset`, `upload_video_asset` (local stdio only), `manage_labels`, `manage_label_associations` (mutate) — [Google Ads MCP server: developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)
- The repo README lists 9 tools: 3 read-only plus 6 mutate tools covering assets, labels and negative keywords/shared sets — [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp). (Docs page shows 7; the README appears to be ahead of the documented v0.0.6.)
- Hard limits: "The server cannot link assets to campaigns, ad groups, or asset groups." and "It also cannot create, modify, pause, or enable campaigns, ad groups, ads, budgets, or bids." — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)
- Mutations use a "Propose & Confirm" workflow: a `validate_only` dry run returns a checksum and the change commits only when the same parameters and checksum are resent. A strictly read-only deployment is possible by disabling mutate categories in `tools_config.yaml` — [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp); [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)
- Auth: local stdio mode uses Application Default Credentials (OAuth user credentials or a service account); remote mode is Streamable HTTP with an OAuth 2.0 Web application client ID and secret (FastMCP OAuth proxy). No developer token is needed in the latest version — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server); [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)
- Hosting: no Google-hosted endpoint is described; local via `pipx run --spec google-ads-mcp==0.0.6 google-ads-mcp`, or self-hosted with Docker/Podman or `gcloud run deploy` on Cloud Run. Stateful remote sessions need `--max-instances=1` unless shared storage is configured — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server); [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)
- Supported clients named: Gemini CLI, Google Antigravity, Cursor, Claude Code, and web platforms such as Claude and ChatGPT via custom connectors for remote deployments — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)
- It also exposes read-only MCP resources (discovery document, metrics, segments, release notes) and sends an MCP telemetry header that Google uses "to collect usage statistics" — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server); [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)
- Support is via GitHub issues and the Google Advertising Community Discord; no SLA or official-support statement appears — [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)

**Official Google Analytics MCP server**
- Repo `github.com/googleanalytics/google-analytics-mcp`, published on PyPI as `analytics-mcp`; run locally with `pipx run analytics-mcp` — [Google Analytics MCP docs](https://developers.google.com/analytics/devguides/MCP)
- Read-only: the server "is available for read requests only" and "can't create, modify, or delete your Google Analytics configuration or settings" — [Google Analytics MCP docs](https://developers.google.com/analytics/devguides/MCP)
- Tools: `get_account_summaries`, `get_property_details`, `list_google_ads_links`, `list_property_annotations` (Admin API); `get_custom_dimensions_and_metrics`, `run_report`, `run_realtime_report`, `run_funnel_report`, `run_conversions_report` (Data API v1). Auth is ADC with the `analytics.readonly` scope — [Google Analytics MCP docs](https://developers.google.com/analytics/devguides/MCP)

**Community (not Google) servers**
- `cohnen/mcp-google-ads` (MIT, about 730 stars, 19 commits, maintainer Ernesto Cohnen): tools are `list_accounts`, `execute_gaql_query`, `get_campaign_performance`, `get_ad_performance`, `run_gaql`. All are reporting tools; no campaign write tool is listed — [cohnen/mcp-google-ads](https://github.com/cohnen/mcp-google-ads)
- `google-ads-mcp-rw` on PyPI is titled "MCP server for Google Ads with read AND write capabilities", with `create_campaign` creating campaigns paused by default **[snippet; page itself could not be loaded]** — [google-ads-mcp-rw on PyPI](https://pypi.org/project/google-ads-mcp-rw/)
- An npm package named `mcp-google-ads` advertises 44 tools for campaign management, reporting and optimization, with writes disabled until `GOOGLE_ADS_MCP_WRITE` is set and new entities created paused **[snippet]** — [mcp-google-ads on Socket](https://socket.dev/npm/package/mcp-google-ads)
- Other listings seen but not examined: `locomotive-agency/google-ads-mcp`, an Apify-hosted "Google Ads MCP Server (Read & Write)", Toffu and PaidSync servers **[snippet]** — [locomotive-agency/google-ads-mcp](https://github.com/locomotive-agency/google-ads-mcp); [Apify listing](https://apify.com/ankitsharma_29/google-ads-mcp); [PaidSync listing](https://mcpservers.org/servers/paidsync-ai-google-ads-mcp)

### Inferences
- MCP is not a route around the API: every server, official or community, calls the Google Ads API with the operator's Cloud project and is bound by the same access level, quotas and policies. For a multi-tenant portal that must create and edit campaigns, direct API integration is required; the official MCP server is useful mainly as an AI reporting/diagnostics layer or as a reference design for confirm-before-write.
- The brief's premise that cohnen/mcp-google-ads has write capability is not supported by its README; it is read/reporting only.
- The official server has moved from read-only (Oct 2025) to limited writes within about a year, so broader mutate tools may follow, but Google has published no roadmap.

### Gaps
- The official repo's latest commit date and whether a version newer than 0.0.6 is tagged were not visible.
- Community write-capable servers were not code-reviewed; their maintainers, security posture and maintenance status are unverified. None should be treated as production dependencies without an audit.
- No evidence found of a Google-hosted (managed remote) Google Ads MCP endpoint; absence was inferred from the docs describing only self-hosting.
- No official MCP server for DV360 or CM360 was searched for or found.

## 5. Access requirements for a multi-tenant SaaS

### Takeaway
The access model changed on September 9, 2026: there is no developer token any more, and a manager account is no longer required to sign up. **Access levels (Test, Explorer, Basic, Standard) now belong to the Google Cloud project that owns your OAuth client**, and you apply from the Google Ads API Overview page in Cloud Console. A multi-tenant SaaS realistically needs Standard access (unlimited operations, manual compliance review, RMF applies), plus OAuth app verification for the Ads scope.

### Cited Findings
**Access model**
- "Your API access levels are determined by the Google Cloud project you used to generate your OAuth credentials." For user auth it is the project owning the OAuth client ID and secret; for service accounts, the project owning the service account — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)
- Sign-up moved to the Google Ads API Overview page in Google Cloud Console "without requiring a Google Ads manager account"; the API Center in manager accounts remains for viewing old details and "will completely sunset in the future" — [New onboarding experience blog, 2026-09-10](https://developers.google.com/ads/blog/posts/2026/09/new-onboarding-experience-for-google-ads-api)
- "You no longer need a Google Ads manager account to use the Google Ads API." "You need a manager account only if you need to link to and manage multiple accounts using the API." — [Developer token FAQ](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- Existing token access levels were transferred automatically to the Cloud projects that made calls with that token in the 90 days before the sunset; unused tokens did not transfer and those projects default to Test. Re-associating a token with a new project "is no longer supported as of September 9, 2026." — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)
- Multiple Cloud projects with different access levels are allowed — [Developer token FAQ](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- Inactivity: "Google will revoke the API access for the unused project after 90 days of inactivity." — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)
- Compliance and mandatory service announcements go to the Cloud project's Owner and Editor users — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)

**Access levels**
- Test: granted automatically on enabling the API; test accounts only; 15,000 operations/day — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Explorer: test and production accounts; 2,880 operations/day on production, 15,000/day on test; "automated review and approval in most cases" — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Explorer cannot use account creation/linking, user access management, keyword planning, audience insights, reach planning, billing/invoice services, or multi-party approval review; Basic or Standard is needed — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Basic: test and production; 15,000 operations/day; requires brand verification first; "Google automatically reviews your Basic access application, typically within minutes." — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels); [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)
- Standard: unlimited operations/day; applied for from Basic via "Start application"; manual audit by the Google Ads API Compliance team; stated review time 10 business days. Applicants must explain the tool and its audience and, if external users access it, provide demo sign-in access — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Daily limits use a sliding 24-hour window — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)
- Pending Basic applications were closed in the September 9 transition and had to be resubmitted; pending Standard applications continued under review — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)
- Known issue: some projects upgraded to Basic or Explorer after September 9 can get `AUTHORIZATION_ERROR` on production accounts while test accounts still work **[snippet]** — [API policy](https://developers.google.com/google-ads/api/docs/api-policy)
- Pilot/beta allowlists moved from developer tokens to Cloud projects — [API policy](https://developers.google.com/google-ads/api/docs/api-policy/index)

**Brand verification and OAuth verification**
- "Completing brand verification for your Google Cloud project is a prerequisite for applying for the Basic access level"; existing access holders are not required to do it, "though it is encouraged" — [Brand verification](https://developers.google.com/google-ads/api/docs/api-policy/brand-verification); [New onboarding experience blog](https://developers.google.com/ads/blog/posts/2026/09/new-onboarding-experience-for-google-ads-api)
- Requirements: OAuth consent screen "User type to External and its Publishing status to In production", fill in all required branding information, click "Verify Branding", then "Publish branding". "The verification process takes a few minutes to complete." "Brand verification is part of the OAuth App verification process." — [Brand verification](https://developers.google.com/google-ads/api/docs/api-policy/brand-verification)
- OAuth scope classification conflict: the current productionizing guide says the Google Ads API scope is "classified as a restricted scope" and you "should complete the OAuth app verification process before productionizing your application" — [Secure your credentials](https://developers.google.com/google-ads/api/docs/productionize/secure-credentials); contradicted by Google's October 2020 announcement, which calls it a sensitive scope and says the verification "is independent and in addition to any reviews conducted as part of the developer token approval process" **[old source, snippet]** — [Google Ads and AdWords APIs: upgrading OAuth verification (2020)](https://ads-developers.googleblog.com/2020/10/google-ads-and-adwords-apis-upgrading.html)
- Sensitive-scope verification "typically takes 3-5 business days" per the Google Identity guide, while a Google Cloud FAQ lists 10 business days; a 2026 developer forum post describes an adwords-scope verification stuck under review for months **[snippet]** — [Sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification); [Cloud OAuth FAQ](https://support.google.com/cloud/answer/13463817); [discuss.google.dev thread](https://discuss.google.dev/t/oauth-data-access-verification-stuck-under-review-since-april-no-trust-safety-email-ever-received-sensitive-scope-adwords/371776)
- Multi-user token handling: "If your app authorizes multiple users, you should take additional steps to protect the users' refresh and access tokens."; store them encrypted, handle revoked or expired refresh tokens by re-authorizing, and stop retrying dead tokens because Google may throttle apps with sustained high error rates — [Secure your credentials](https://developers.google.com/google-ads/api/docs/productionize/secure-credentials)

**Required Minimum Functionality (RMF)**
- "RMF only applies to Google Cloud projects with Standard access level." Tool categories: Full-Service Tool (creation, management and reporting RMF all apply), Reporting Only (only reporting RMF), Internal Use Only (RMF does not apply) — [RMF](https://developers.google.com/google-ads/api/docs/rmf)
- The RMF document is stamped "v. 2022-10-06" **[old source, still the live policy page; wording updated to "Google Cloud projects"]**. "Any RMFs with no specified due date are past due." — [RMF](https://developers.google.com/google-ads/api/docs/rmf)
- Full-service item IDs: creation C.10, C.20, C.30, C.65, C.75, C.96, C.97, C.98, C.120, C.190, C.260, C.270, C.300; management M.10, M.96, M.97, M.98, M.110, M.130, M.140; reporting R.10, R.20, R.40, R.50, R.70, R.100 (only with Dynamic Search Ads), R.130 — [RMF](https://developers.google.com/google-ads/api/docs/rmf)
- Tools limited to Shopping, App promotion, Hotel, Performance Max or Smart campaigns only need the features for that campaign type; separate item lists exist for App, Hotel, Performance Max, Smart and Standard Shopping — [RMF](https://developers.google.com/google-ads/api/docs/rmf)
- Material tool changes require screenshots or mockups via the Tool Change form at least two weeks before they take effect; a one-time 6-month extension is available to tools compliant for 2 consecutive years, signed by a CEO/CTO/SVP, at most once every four years — [RMF](https://developers.google.com/google-ads/api/docs/rmf)
- Permissible use (Standard only) is declared per project: Ad creation/management, Reporting, or Researching keywords and recommendations; changing it or granting clients access to your tool goes through the tool-change form — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)

**Terms and Conditions [old source: "Last updated February 21, 2019"]**
- Google "may inspect your Google Ads API Client user interfaces and monitor" usage, and "You must not try to interfere with such inspection" (Sec. 3.3) — [Google Ads API Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)
- "You will not misrepresent or mask your identity when using the Google Ads API." and you must "require your end users to comply with (and not knowingly enable them to violate) applicable laws" (Sec. 1.4) — [Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)
- Personal information may be used "only for purposes which are consistent with the consent obtained"; a written contract with the Google Ads customer is required for GDPR-covered data; "appropriate organizational and technical measures" are required (Sec. 7) — [Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)
- "You must not attempt to exceed automated use-quota restrictions." Quotas may reflect "the Google Ads spend history of the accounts under your management" (Sec. 5) — [Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)
- Google may suspend access "for any or no reason" (Sec. 15) — [Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)

### Inferences
- Practical path for the portal: (1) create one production Cloud project, enable the Google Ads API (Test); (2) apply for Explorer to hit real accounts during development; (3) set the OAuth consent screen to External/In production, complete brand verification, apply for Basic (minutes); (4) submit OAuth data-access verification for the Ads scope so customers do not see the unverified-app screen; (5) build to RMF, then apply for Standard with a demo login (stated 10 business days, plan for longer). Basic's 15,000 operations/day is shared across all tenants, so it will not carry a multi-tenant product past early pilots.
- A manager account is still worth having: agencies typically grant access by linking client accounts under an MCC, and the `login-customer-id` pattern depends on it. But each end customer can also simply OAuth in with their own Google Ads login, which needs no MCC on the portal's side.
- Because access now attaches to the OAuth client's project, staging and production should use separate Cloud projects only if both are kept active; a project idle for 90 days loses access.
- A portal covering every campaign type is a "Full-Service Tool" under RMF, which means the listed creation/management/reporting features become obligations once Standard access is granted, not optional scope.

### Gaps
- The meaning of each RMF item ID (for example what C.75 or M.140 requires) was not captured; the RMF page must be read in full during product scoping.
- The separate Google Ads API policy pages on data handling for third-party tools (for example cost-data disclosure to clients, restrictions on sharing API data) were not located this session; the T&C extract did not address co-mingling or cost-disclosure rules.
- Whether the Ads scope is today treated as "sensitive" or "restricted" in the OAuth verification console is unresolved; restricted would imply a heavier review (possibly a security assessment). Check the Cloud Console Data Access page for the project.
- No authoritative statistic on real-world Standard access approval times in late 2026; only the stated 10 business days.
- The brief mentions a `no-developer-token` "Cloud-managed access levels" page; it now returns 404, consistent with the pilot having been "discontinued" and folded into the general model.

## 6. Rate limits and quotas

### Takeaway
The binding constraint is the daily operation count tied to access level (2,880 / 15,000 / unlimited), with per-request size caps and a handful of per-service rate limits; Standard removes the daily cap but system rate limiting still applies.

### Cited Findings
- Daily operations: Test 15,000 (test accounts); Explorer 2,880 on production and 15,000 on test; Basic 15,000; Standard unlimited. Exceeding returns `RESOURCE_EXHAUSTED` — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- What counts: each `Search` request is one operation; each `SearchStream` request is one operation regardless of batches; each individual mutate operation counts; follow-up pages with a valid `next_page_token` do not count; requests rejected with a `GoogleAdsFailure` do count — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Maximum 10,000 mutate operations per request (`TOO_MANY_MUTATE_OPERATIONS`) — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- gRPC message size: default 4 MB, raised to 64 MB by the client libraries — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- GAQL `IN` clause: maximum 20,000 items (`FILTER_HAS_TOO_MANY_VALUES`) — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Planning services: 1 QPS; keyword idea/historical/forecast methods 1 request/second per customer ID (60 per 60 seconds); `GenerateAdGroupThemes` 2/second per customer ID; `GenerateTargetingSuggestionMetrics` 2/second per Cloud project; audience composition and suggested-targeting insights about 200 requests/day per customer ID — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Conversion uploads: 2,000 conversions per `UploadClickConversions` / `UploadCallConversions` request; 2,000 adjustments per `UploadConversionAdjustments` request — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Customer data: 20 identifiers per `UserData`; 100,000 identifiers per `AddOfflineUserDataJobOperationsRequest`; recommended maximum 1,000,000 operations per offline user data job; `UploadUserData` 10 operations and 100 identifiers per request — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Account budgets: mutates only on monthly-invoicing accounts, 1 operation per request, wait at least 12 hours between changes to the same account — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- User invitations: 70 pending invitations per client account — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- All access levels are subject to system rate limits, and individual services can have their own limits even at Standard — [Access levels](https://developers.google.com/google-ads/api/docs/access-levels)

### Inferences
- Reporting sync is cheap in quota terms if done with `SearchStream` (one operation per query, any result size); the daily budget is consumed mainly by mutates and by per-account polling. At Basic, 15,000 operations/day across, say, 300 connected accounts is 50 operations per account per day, which is too tight for frequent syncing plus editing.

### Gaps
- Google does not publish the numeric system rate limit (queries per second) per project or per customer ID; the quotas page describes no token-bucket figures.
- No account-creation limits are documented on the quotas page.

## 7. Display & Video 360 API and Campaign Manager 360 API

### Takeaway
DV360 API v5 went GA on December 11, 2026, and since mid-2026 the API can create and manage Demand Gen line items, ad groups and ads, plus "video performance ads" in v5. Access is not a self-serve developer programme: the customer (agency/advertiser) must already hold a DV360 or CM360 seat, and the portal acts on behalf of users who have roles in those accounts.

### Cited Findings
**Display & Video 360**
- v5 was released in public beta October 22, 2026 and "Moved v5 out of public beta and into general availability" on December 11, 2026, with a v4-to-v5 migration guide — [DV360 API release notes](https://developers.google.com/display-video/api/release-notes)
- v5 includes Digital Out of Home insertion orders and removes Customer Match audience management methods in favour of the Data Manager API (Oct 22, 2026); "Added support for managing video performance ads in v5" (Nov 12, 2026); lookalike audience targeting added Dec 11, 2026 — [DV360 API release notes](https://developers.google.com/display-video/api/release-notes)
- Demand Gen: beta for allowlisted partners from April 14, 2026 ("retrieving and managing Demand Gen line items, ad groups, and ads"); rollout to all partners began June 10, 2026 and was scheduled to complete "by June 24, 2026", making these resources "fully manageable" — [DV360 API release notes](https://developers.google.com/display-video/api/release-notes); [DV360 Demand Gen blog, 2026-05-27](https://developers.google.com/ads/blog/posts/2026/05/display-video-360-api-will-start)
- Video action line items in DV360 were paused and archived starting February 28, 2026, with Demand Gen as the replacement **[snippet]** — [DV360 deprecations](https://developers.google.com/display-video/api/deprecations)
- Reach forecast generation launched in beta July 23, 2026, "only available to Display & Video 360 partners on the allowlist" — [DV360 API release notes](https://developers.google.com/display-video/api/release-notes)
- Prerequisites: a Google account and Cloud project; "You need access to Display & Video 360 to use the API."; user profiles "need Admin, Standard, or Read only permissions for the necessary partners or advertisers"; "If your organization doesn't have access to Display & Video 360, contact our sales team." — [DV360 API getting started](https://developers.google.com/display-video/api/guides/getting-started/overview)
- Quotas: 1,500 total requests/minute and 700 write requests/minute per project; 300 total and 150 write requests/minute per advertiser per project; quota increases cannot be requested **[snippet]** — [DV360 API usage limits](https://developers.google.com/display-video/api/limits)

**Campaign Manager 360**
- CM360 API v5 was announced September 2, 2025; v4 was scheduled to sunset February 26, 2026. v5 requires the `euPoliticalAdsDeclaration` field on new campaigns and on existing campaigns when adding placements, ads or creatives **[snippet]** — [CM360 v5 announcement](https://developers.google.com/ads/blog/posts/2025/09/announcing-v5-release-and-changes-for); [CM360 release notes](https://developers.google.com/doubleclick-advertisers/rel_notes)
- Quotas: 50,000 requests per project per day (can be increased on request); default 1 query/second per project (shown in the console as 60 queries per minute per user), raisable to a maximum of 600 per minute **[snippet]** — [CM360 API quotas](https://developers.google.com/doubleclick-advertisers/quotas)

### Inferences
- DV360 and CM360 have no access tiers or tool review like the Google Ads API; the gate is commercial (the client must have a DV360 partner/advertiser seat, usually via a contract with Google or a reseller) plus per-user roles. A SaaS portal therefore integrates by having each agency user OAuth in, and it can only act where that user (or a service account the agency adds as a user) has a role.
- DV360's non-increasable per-advertiser limit (150 writes/minute) is a design constraint for bulk campaign builders.
- For agencies that buy YouTube programmatically, DV360 is the alternative route to YouTube inventory given the Google Ads API's Video campaign restriction; note that DV360's own video action line items were also folded into Demand Gen.

### Gaps
- Did not confirm the v4 sunset date for the DV360 API, the OAuth scope names, or whether classic "YouTube & Partners" line items (non-Demand Gen reach/views formats) can be created via the DV360 API in v5; what "video performance ads" covers exactly was not read.
- DV360 reporting goes through a separate reporting API (Bid Manager API) per prior knowledge; this was not verified against a current page this session.
- CM360 access prerequisites (user profile, account permissions) and any 2026 release-note entries were not read directly.
- OAuth verification requirements for the DV360/CM360 scopes were not researched.

## 8. Conversion tracking via API: offline conversion import, enhanced conversions, Data Manager API

### Takeaway
For a new integration in late 2026, conversion and audience uploads must be built on the **Data Manager API**, not the Google Ads API: Google blocked new adopters of Customer Match uploads (April 1, 2026) and offline click conversion uploads (June 15, 2026) in the Google Ads API. The Data Manager API needs no access-level approval and serves Google Ads, DV360, CM360, Search Ads 360, Google Analytics and Ad Manager from one data model, but it does not support conversion retractions.

### Cited Findings
- June 15, 2026: developer tokens (now Cloud projects) with no `UploadClickConversions` requests between December 17, 2025 and June 15, 2026 are restricted; "Migrate your offline conversion workflows to the Data Manager API instead." New adopters get `CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations); [Changes to offline click conversion import support, 2026-05-15](https://developers.google.com/ads/blog/posts/2026/05/changes-to-offline-click-conversion)
- The restriction covers enhanced conversions for leads as well; existing adopters "can continue importing using the Google Ads API while they integrate with the Data Manager API" **[snippet]** — [Changes to offline click conversion import support](https://developers.google.com/ads/blog/posts/2026/05/changes-to-offline-click-conversion)
- April 1, 2026: projects with no Customer Match requests between October 1, 2025 and March 31, 2026 are restricted from `OfflineUserDataJobService` and `UserDataService`; use the Data Manager API — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- February 2, 2026: new adopters sending session attributes or IP addresses in conversion imports without allowlisting get an error; the Data Manager API makes these "Available to all API users" — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations); [Upgrade from the Google Ads API](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade)
- These historical restrictions carried over when access moved from tokens to Cloud projects — [Deprecations](https://developers.google.com/google-ads/api/docs/deprecations)
- The Data Manager API "connects your first-party data across all of Google's advertising products": Google Ads, Google Analytics, Display & Video 360, Campaign Manager 360, Search Ads 360 and Google Ad Manager; covers conversion events and audience data — [Data Manager API](https://developers.google.com/data-manager/api)
- It supports Google Ads offline conversions and enhanced conversions for leads — [Data Manager API: Google Ads offline conversions](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline)
- Differences from the Google Ads API: a "Unified data model across all Google Ads conversion use cases and all Google advertising products"; access-level approval "Not required."; "Project-based quotas and per-request limits"; uploads and adjustments both go through `IngestEvents`; supports encryption and sending tag conversions as an additional data source; "Uses a fast-fail model" rather than partial failure — [Upgrade from the Google Ads API](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade)
- Limitation: retractions are not supported; "You can restate the value of a conversion, but the conversion count will remain the same." — [Upgrade from the Google Ads API](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade)
- Account addressing differs: the Data Manager `operating_account` must be the Google Ads conversion customer that owns the conversion action; sending via a parent or descendant account's ID is not supported — [Upgrade from the Google Ads API](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/upgrade)
- Google Ads API side, still current: v26 added a unified Enhanced Conversions configuration (`enablement_setting`), `MESSAGE_LEAD` conversion category and `CLICK` attribution event type; enhanced conversions for web and for leads are being merged into a single on/off setting — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes); [Google Ads Help](https://support.google.com/google-ads/answer/16884284) **[snippet for the Help article]**
- Other 2026 conversion additions: Firebase ad-impression conversion action types and `IN_APP_AD_REVENUE` category (v25.2); YouTube third-party conversion attribution partners at customer and campaign level (v25); `YOUTUBE_FOLLOW_ON_VIEWS` category (v23.1) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- DV360 API v5 likewise removed its Customer Match audience methods in favour of the Data Manager API — [DV360 API release notes](https://developers.google.com/display-video/api/release-notes)

### Inferences
- Split of responsibilities for the portal: conversion actions and conversion settings are still configured through the Google Ads API (conversion action resources, enhanced conversions enablement), while the data itself (offline conversions, enhanced conversions for leads, Customer Match members) is sent through the Data Manager API. A new Cloud project created in late 2026 has no grandfathered usage, so it should assume the Google Ads API upload paths are closed to it.
- The single Data Manager integration also covers DV360/CM360/SA360 destinations, which is efficient for a cross-product portal.

### Gaps
- Data Manager API OAuth scope, per-request event limits and quota numbers were not captured (the overview page read gave none).
- Whether `UploadCallConversions` and `ConversionAdjustmentUploadService` in the Google Ads API are also closed to new adopters was not confirmed; only `UploadClickConversions` is named.
- How a tool needing true retractions (count removal) should proceed after migration is not documented in what was read.
- Did not read the Data Manager API guide for Customer Match audience ingestion or enhanced conversions for web.

## 9. Cost: is the API free?

### Takeaway
Yes. Google charges nothing for Google Ads API access or calls at any access level; the only money-related exposures are possible fees for policy/RMF non-compliance and ordinary Google Cloud costs for hosting your own app.

### Cited Findings
- "The Google Ads API is free to use; there are no charges for using the Google Ads API at Explorer Access, Basic Access, or Standard Access levels." **[snippet]** — [Access levels and RMF](https://developers.google.com/google-ads/api/docs/productionize/access-levels)
- Creating a Cloud project, enabling the Google Ads API and generating OAuth credentials is free, and "Google does not charge any fees for calling or using the Google Ads API itself"; billable Google Cloud services used to host an app or store data can incur costs **[snippet]** — [Google Ads API onboarding guide](https://developers.google.com/google-ads/api/docs/get-started/onboarding)
- The Terms and Conditions provide that "Fees assessed for non-compliance with Policies are set forth at" a published rate sheet (Sec. 3.1) **[old source, 2019]** — [Terms and Conditions](https://developers.google.com/google-ads/api/docs/api-policy/terms)
- A localized copy of the access-levels page says RMF non-compliance by Standard access users may result in fees **[snippet]** — [Access levels and RMF (localized)](https://developers.google.cn/google-ads/api/docs/productionize/access-levels)
- The developer-token FAQ and the access-levels policy page mention no access fees — [Developer token FAQ](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- The official MCP servers are open source (Apache-2.0); self-hosting the Ads MCP server remotely uses Cloud Run, which is a billable Google Cloud service — [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp)

### Inferences
- The real cost of Google access is engineering and compliance effort (RMF build-out, OAuth verification, twice-yearly version upgrades), not licence fees.

### Gaps
- The non-compliance fee rate sheet referenced in the Terms was not located or read, so the current amounts, and whether Google still levies them in practice, are unknown.
- No pricing information was gathered for the Data Manager API, DV360 API or CM360 API; none of the pages read mention a charge, but none state explicitly that they are free.
