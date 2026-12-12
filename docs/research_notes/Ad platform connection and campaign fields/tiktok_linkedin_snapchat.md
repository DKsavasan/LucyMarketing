# TikTok Ads, LinkedIn Ads and Snapchat Ads: connection flow and campaign fields for a third-party SaaS (state as of 12 December 2026)

Research method note for the report writer. TikTok: the docs portal is JavaScript-rendered, so every TikTok page below was read as raw text through the portal's own document endpoint (`/gateway/api/doc/client/node/get/v2/`); links use the portal's `?id=<doc_id>` form, which opens the same page for a human. Field markings are TikTok's own: a field tagged "Required" in the docs is written here as REQUIRED, "Conditional" as CONDITIONAL (with the stated condition), and untagged fields as OPTIONAL. LinkedIn was read at the `li-lms-2026-11` view (version 202611) and Snap on developers.snap.com. The file is organised as one block of ten sections per platform (TikTok 1-10, LinkedIn 1-10, Snapchat 1-10), each answering the same ten key questions. Approvals, access tiers, MCP servers and rate limits are in the earlier notes (`Ad platform API and MCP access/tiktok_linkedin_snapchat.md`) and are not repeated.

The canonical reference campaign throughout: drive traffic or conversions to a website with one image or one video, ad text, destination URL, call-to-action, country + age/gender/interest targeting, daily budget, start and end dates.

---

## TikTok — 1. Connection flow: OAuth, scopes, tokens, and what to fetch and store at onboarding

### Takeaway
The advertiser opens the app's "Advertiser authorization URL", approves, and the app exchanges the returned `auth_code` for a non-expiring token that already lists the authorized `advertiser_ids`; onboarding then needs four lookups per chosen ad account: account details (currency, time zone, status), identities (the TikTok account used for Spark Ads), pixels, and optionally the Business Center. The identity is the object most likely to be missing, and without one no ad can run on the TikTok placement.

### Cited Findings
- Flow: copy the "Advertiser authorization URL" from My Apps (Basic Information) and send the advertiser to it; the advertiser sees the permissions selected on the developer app, agrees to the Platform Service Agreement, passes an email verification code, and is redirected to the app's redirect URL with the code appended. Up to 10 redirect URLs can be configured, and a new authorization URL is generated per redirect URL — [Authorization](https://business-api.tiktok.com/portal/docs?id=1738373141733378)
- The documented redirect example is `...?state=your_custom_params&code=3c6d...&auth_code=1234...`; the page tells the developer to read `auth_code`, which "is only valid for one hour and can be used only once". Email verification for a given developer app stays valid for 48 hours — [Authorization](https://business-api.tiktok.com/portal/docs?id=1738373141733378)
- Token exchange: `POST https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/` with JSON body `app_id` (REQUIRED), `secret` (REQUIRED), `auth_code` (REQUIRED), `return_advertiser_ids` (OPTIONAL, default `true`). Response `data.access_token`, `data.advertiser_ids` (string[]), `data.scope` (number[] of scope IDs). An equivalent `POST /open_api/v1.3/oauth/token/` accepts `client_id`, `client_secret`, `code`, `grant_type=authorization_code` (all REQUIRED) and form encoding — [Obtain a long-term access token](https://business-api.tiktok.com/portal/docs?id=1739965703387137)
- "The token does not expire. If you want to revoke a long-term access token, use /oauth2/revoke_token/" — [Obtain a long-term access token](https://business-api.tiktok.com/portal/docs?id=1739965703387137). (From the earlier research round: v2.0 adds an optional 24-hour token with a 365-day refresh token — [Obtain an advertiser access token (v2.0)](https://business-api.tiktok.com/portal/docs/obtain-an-advertiser-access-token/v2.0).)
- Every API call sends the token in the `Access-Token` header (not `Authorization: Bearer`), with `Content-Type: application/json` on POST — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602)
- Scopes are numeric IDs chosen on the developer app, not per-request strings. First-level scopes: 1 Ad Account Management, 2 Ads Management, 3 Audience Management, 4 Reporting, 5 Measurement, 6 Creative Management, 7 App Management, 8 Pixel Management, 9 DPA Catalog Management, 12000000 Lead Management, 15000000 Ad Comments, 17000000 Automated Rules, 18000000 TikTok Accounts — [Permission scope](https://business-api.tiktok.com/portal/docs?id=1753986142651394)
- List authorized ad accounts: `GET /open_api/v1.3/oauth2/advertiser/get/` with `app_id` and `secret` (both REQUIRED) plus the token; returns `list[].advertiser_id` and `advertiser_name` — [Get authorized ad accounts](https://business-api.tiktok.com/portal/docs?id=1738455508553729)
- Ad account details: `GET /open_api/v1.3/advertiser/info/` with `advertiser_ids` (REQUIRED, string[]) and `fields` (OPTIONAL). Fields worth storing: `advertiser_id`, `name`, `status` (e.g. `STATUS_ENABLE`), `role` (e.g. `ROLE_ADVERTISER`), `currency` (ISO 4217), `timezone` and `display_timezone` (TZ database name), `country` (registration), `advertiser_account_type` (`AUCTION` / `RESERVATION`), `owner_bc_id`, `balance`, `industry_id`, plus on request `can_use_custom_identity` and `ads_only_mode` (these two are excluded unless named in `fields`) — [Get ad account details](https://business-api.tiktok.com/portal/docs?id=1739593083610113)
- Ad account `status` values include `STATUS_ENABLE` (approved), `STATUS_DISABLE` (closed), `STATUS_PENDING_CONFIRM`, `STATUS_PENDING_VERIFIED`, `STATUS_CONFIRM_FAIL`, `STATUS_LIMIT` (under punishment), `STATUS_CONTRACT_PENDING` — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)
- Business Center: `GET /open_api/v1.3/bc/get/` (`bc_id`, `page`, `page_size` all OPTIONAL) returns `bc_info.bc_id`, `name`, `currency`, `timezone`, `status`, `type`, `verification_status` (`NOT_SUBMITTED`, `REVIEWING`, `VERIFIED`, `FAILED`, `EXPIRED`) and the caller's `user_role` (`ADMIN` / `STANDARD`) — [Get Business Centers](https://business-api.tiktok.com/portal/docs?id=1737115687501826)
- Identities: `GET /open_api/v1.3/identity/get/` with `advertiser_id` (REQUIRED), `identity_type` (OPTIONAL: `CUSTOMIZED_USER`, `AUTH_CODE`, `TT_USER`, `BC_AUTH_TT`), `identity_authorized_bc_id` (CONDITIONAL: required when `identity_type` is `BC_AUTH_TT`). Returns `identity_id`, `identity_type`, `identity_authorized_bc_id`, `display_name`, `username`, `profile_image`, `can_push_video`, `can_pull_video`, `ads_only_mode`, `is_gpppa` (government/political accounts cannot be used for Spark Ads), `available_status` (`AVAILABLE`, `NO_VALID_BIND_ACCOUNT`, `SCOPE_UNAVAILABLE`, `IS_PRIVATE_ACCOUNT`, `NOT_BUSINESS_ACCOUNT`) — [Get the identity list](https://business-api.tiktok.com/portal/docs?id=1740218420781057)
- Identity types: `CUSTOMIZED_USER` (virtual account for non-Spark in-feed ads), `AUTH_CODE` (authorized post/account via code), `TT_USER` (TikTok Business Account linked to the TikTok for Business account), `BC_AUTH_TT` (TikTok account added to a Business Center), `TTS_TT` (TikTok Shop). "Three types of identity can be used to create spark ads": `AUTH_CODE`, `TT_USER`, `BC_AUTH_TT` — [Identities](https://business-api.tiktok.com/portal/docs?id=1738958351620097)
- For pushing a new post as a Spark Ad the chosen identity must have `can_push_video` = `true` — [Create Spark Ads](https://business-api.tiktok.com/portal/docs?id=1739470744631298)
- Pixels: `GET /open_api/v1.3/pixel/list/` with `advertiser_id` (REQUIRED); optional `pixel_id`, `code`, `name`, `order_by`, `page`, `page_size` (1-20). Returns `pixel_id` (used in the API), `pixel_code` (the ID shown in Events Manager), `pixel_name`, `events[]` (refreshed every 2-4 hours), and ownership info — [Get pixels](https://business-api.tiktok.com/portal/docs?id=1740858697598978)
- Business verification status of an ad account is checked with `/account/verification/status/` (needed before targeting Singapore since 21 November 2026) — [Breaking changes and deprecation timeline](https://business-api.tiktok.com/portal/docs?id=1883396880376834)

### Inferences
- Store per connection: `access_token`, granted `scope` IDs, and per selected ad account `advertiser_id`, name, `currency`, `timezone`, `status`, `country`, `owner_bc_id`, `ads_only_mode`, default `identity_id` + `identity_type` (+ `identity_authorized_bc_id`), default `pixel_id` and its available events.
- Because the token is account-list-scoped, one authorization can return many ad accounts; the onboarding UI needs an account picker.
- Budgets, bids and report dates are all in the ad account's currency and time zone, so both must be stored before the campaign form can validate amounts or schedule times.

### Gaps
- The template of the advertiser authorization URL (host, path, `app_id`, `redirect_uri`, `state` parameters) is not shown in the docs; it is copied ready-made from My Apps. Whether a custom `state` value can be appended per user is implied by the redirect example (`state=your_custom_params`) but not specified.
- The redirect example shows both a `code` and an `auth_code` query parameter and the prose mixes them up; the token endpoint description says to use the `auth_code`.
- I did not read `/identity/info/`, `/advertiser/balance/get/` or `/account/verification/status/` field tables.

---

## TikTok — 2. One-time prerequisites the API cannot do

### Takeaway
The advertiser must already have an approved ad account with a balance or payment method, and a TikTok account linked for Spark Ads; the link itself is made by a human in TikTok Ads Manager, Business Center, or by scanning a QR code.

### Cited Findings
- Custom Identity (non-Spark) ads are closed for the TikTok placement: "New ad accounts created on or after January 15, 2026 cannot create TikTok ad campaigns using Custom Identities (non-Spark Ads) for these placements. Existing ad accounts can no longer create TikTok ad campaigns using Custom Identities". Campaigns delivering only to TikTok Ad Network (Pangle) or Global App Bundle are not affected — [Create Spark Ads](https://business-api.tiktok.com/portal/docs?id=1739470744631298)
- The Upgraded Smart+ ad endpoint repeats the rule: `ad_configuration.identity_type` = `CUSTOMIZED_USER` is only for "non-Spark Ads on non-TikTok placements. Non-Spark Ads on the TikTok placement are no longer supported" — [Create an Upgraded Smart+ Ad](https://business-api.tiktok.com/portal/docs?id=1843317390059522)
- A `TT_USER` identity exists only after the advertiser binds the TikTok for Business account to a TikTok Business Account (a regular account must be upgraded to a Business Account) — [Create Spark Ads](https://business-api.tiktok.com/portal/docs?id=1739470744631298)
- A `BC_AUTH_TT` identity exists only after the TikTok account is added to the Business Center and its owner approves. The API can produce the request link: `/open_api/v1.3/bc/asset/account/authorization/` with `bc_id` (REQUIRED) and `is_ads_only_mode` (OPTIONAL, default `false`) returns `bc_auth_qr_code`, a URL to be turned into a QR code that the account owner scans to grant "Existing posts" (Spark Pull) and "TikTok posts" (Spark Push) permissions — [Obtain a TikTok account ad delivery authorization URL](https://business-api.tiktok.com/portal/docs?id=1846868897541122)
- Ad accounts must be in an approved status to deliver; delivery-blocking secondary statuses include `ADGROUP_STATUS_BALANCE_EXCEED` ("Insufficient account balance"), `ADVERTISER_CONTRACT_PENDING`, `ADVERTISER_ACCOUNT_PUNISH`, `ADGROUP_STATUS_ADVERTISER_AUDIT` — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)
- Business verification is mandatory for ad groups targeting Singapore (from 21 November 2026) — [Breaking changes and deprecation timeline](https://business-api.tiktok.com/portal/docs?id=1883396880376834)
- For conversion optimisation a pixel must exist and report the chosen event: `pixel_id` and `optimization_event` are required when the optimisation goal is `CONVERT` or `VALUE` — [Create an Upgraded Smart+ Ad Group](https://business-api.tiktok.com/portal/docs?id=1843314887930946)
- Instant Forms (lead gen) require signing the `LeadAds` agreement once through `/term/confirm/` before first use — [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)

### Inferences
- The onboarding checklist for TikTok is: ad account status `STATUS_ENABLE`; at least one identity with `identity_type` in `TT_USER` / `BC_AUTH_TT`, `available_status` = `AVAILABLE` and `can_push_video` = `true`; a pixel with events if the user wants conversion campaigns. If no identity qualifies, show linking instructions (or the Business Center QR link) and block publishing.
- Pixels can be created by API (`/pixel/create/` is in the reference tree) but the pixel code still has to be installed on the customer's website.

### Gaps
- Payment method / billing setup has no API mentioned in the pages read; I did not find a statement either way, so treat "payment method must be added in TikTok Ads Manager" as unconfirmed.
- Which regions require business verification beyond Singapore was not researched.

---

## TikTok — 3. Creation call chain with required, conditional and optional fields

### Takeaway
There are now two chains. Traffic, Reach, Video Views and Community Interaction still use the manual endpoints (`/campaign/create/` → `/adgroup/create/` → `/ad/create/`). Website conversions (Sales), App Promotion and Lead Generation must use the Upgraded Smart+ endpoints (`/smart_plus/campaign/create/` → `/smart_plus/adgroup/create/` → `/smart_plus/ad/create/`) from 1 January 2027, and the form differs: a mandatory `request_id`, campaign budget optimisation on by default, targeting inside a `targeting_spec` object, and creatives as lists.

### Cited Findings

**Which chain applies**
- From 1 January 2027 `/campaign/create/`, `/adgroup/create/`, `/ad/create/`, `/ad/aco/create/` and `/campaign/copy/task/create/` "will no longer support creating or copying non-Search Legacy Manual Flow campaigns" for Sales (`PRODUCT_SALES` or `WEB_CONVERSIONS`), App Promotion (`APP_PROMOTION`) and Lead Generation (`LEAD_GENERATION`); requests "will return an error". Replacement: `/smart_plus/campaign/create/`, `/smart_plus/adgroup/create/`, `/smart_plus/ad/create/` — [Breaking changes and deprecation timeline](https://business-api.tiktok.com/portal/docs?id=1883396880376834)
- The Upgraded Smart+ campaign endpoint accepts only three objectives: "Currently, we support `APP_PROMOTION`, `WEB_CONVERSIONS`, and `LEAD_GENERATION`" — [Create an Upgraded Smart+ Campaign](https://business-api.tiktok.com/portal/docs?id=1843312852800706)
- Objective enum for auction ads: `REACH`, `TRAFFIC`, `VIDEO_VIEWS`, `LEAD_GENERATION`, `ENGAGEMENT`, `APP_PROMOTION`, `WEB_CONVERSIONS`, `PRODUCT_SALES`; "You cannot modify an ad objective after it has been set" — [Advertising objective](https://business-api.tiktok.com/portal/docs?id=1737585562434561)

**Manual chain, step 1: `POST /open_api/v1.3/campaign/create/`** — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602)

| Field | Status | Notes |
|---|---|---|
| `advertiser_id` | REQUIRED | |
| `objective_type` | REQUIRED | `TRAFFIC` for the traffic case |
| `campaign_name` | REQUIRED | max 512 characters, no emoji |
| `budget_mode` | CONDITIONAL (required unless objective is `RF_REACH`) | CBO off: `BUDGET_MODE_INFINITE`, `BUDGET_MODE_TOTAL`, `BUDGET_MODE_DAY`. CBO on: `BUDGET_MODE_TOTAL`, `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`, `BUDGET_MODE_DAY` |
| `budget` | CONDITIONAL (required when `budget_mode` is `BUDGET_MODE_DAY`, `BUDGET_MODE_DYNAMIC_DAILY_BUDGET` or `BUDGET_MODE_TOTAL`) | float, account currency |
| `budget_optimize_on` | OPTIONAL | `true` enables Campaign Budget Optimization |
| `operation_status` | OPTIONAL | `ENABLE` (default) or `DISABLE` |
| `request_id` | OPTIONAL | idempotency within 10 seconds; string of a 64-bit integer |
| `special_industries` | OPTIONAL | housing / employment / credit categories; restricts targeting |
| `virtual_objective_type`, `sales_destination` | OPTIONAL / CONDITIONAL | only for the Sales objective |
| `app_promotion_type` | CONDITIONAL (objective `APP_PROMOTION`) | |

- Each ad account can hold up to 999 campaigns — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602)

**Manual chain, step 2: `POST /open_api/v1.3/adgroup/create/`** — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)

| Field | Status | Notes |
|---|---|---|
| `advertiser_id`, `campaign_id`, `adgroup_name` | REQUIRED | name max 512 characters, no emoji |
| `promotion_type` | CONDITIONAL (required when objective is NOT `REACH`, `VIDEO_VIEWS` or `ENGAGEMENT`) | `WEBSITE` for a landing page; `WEBSITE_OR_DISPLAY` is for Reach / Video Views / Engagement where the landing page is optional |
| `placement_type` | OPTIONAL | `PLACEMENT_TYPE_NORMAL` (default) or `PLACEMENT_TYPE_AUTOMATIC`; cannot be updated later |
| `placements` | CONDITIONAL (required when `placement_type` is `PLACEMENT_TYPE_NORMAL`) | `PLACEMENT_TIKTOK`, `PLACEMENT_PANGLE`, `PLACEMENT_GLOBAL_APP_BUNDLE`; cannot be updated later |
| `location_ids` | CONDITIONAL ("You need to set `location_ids` or `zipcode_ids` or both") | max 3,000; no overlapping locations |
| `age_groups` | OPTIONAL | `AGE_13_17`, `AGE_18_24`, `AGE_25_34`, `AGE_35_44`, `AGE_45_54`, `AGE_55_100` |
| `gender` | OPTIONAL | `GENDER_FEMALE`, `GENDER_MALE`, `GENDER_UNLIMITED` |
| `languages` | OPTIONAL | omit for no language limit |
| `interest_category_ids` | OPTIONAL | from `/targeting/search/` or `/tool/interest_category/` |
| `budget_mode` | REQUIRED (ignored when CBO is on) | `BUDGET_MODE_DAY`, `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`, `BUDGET_MODE_TOTAL` |
| `budget` | REQUIRED (ignored when CBO is on) | float |
| `schedule_type` | REQUIRED | `SCHEDULE_START_END` or `SCHEDULE_FROM_NOW`; must be `SCHEDULE_START_END` when `budget_mode` is `BUDGET_MODE_TOTAL` |
| `schedule_start_time` | REQUIRED | `"YYYY-MM-DD HH:MM:SS"` in UTC+0; up to 12 hours in the past, not later than `2028-01-01 00:00:00` |
| `schedule_end_time` | CONDITIONAL (required when `schedule_type` is `SCHEDULE_START_END` or `budget_mode` is `BUDGET_MODE_TOTAL`) | UTC+0; not later than `2038-01-01 00:00:00` |
| `optimization_goal` | REQUIRED | see mapping below |
| `billing_event` | REQUIRED | must match the optimisation goal |
| `pacing` | REQUIRED (forced to `PACING_MODE_SMOOTH` under CBO) | `PACING_MODE_SMOOTH` or `PACING_MODE_FAST` |
| `bid_type` | CONDITIONAL (doc: required when CBO is enabled) | `BID_TYPE_NO_BID` (Maximum Delivery) or `BID_TYPE_CUSTOM` (Cost Cap) |
| `bid_price` | CONDITIONAL (`bid_type` = `BID_TYPE_CUSTOM` and `billing_event` is `CPC`, `CPM` or `CPV`) | must be lower than the budget |
| `conversion_bid_price` | CONDITIONAL (`bid_type` = `BID_TYPE_CUSTOM` and `billing_event` = `OCPM`) | target cost per conversion |
| `pixel_id` | CONDITIONAL (required when `optimization_goal` is `CONVERT` or `VALUE`; not supported otherwise) | |
| `optimization_event` | CONDITIONAL (required when `pixel_id` is specified) | pixel event |
| `frequency`, `frequency_schedule` | CONDITIONAL | only for `REACH` ads |
| `click_attribution_window`, `view_attribution_window`, `engaged_view_attribution_window`, `attribution_event_count` | OPTIONAL | cannot be updated once set; click and view windows must be passed together |
| `operation_status` | OPTIONAL | `ENABLE` (default) / `DISABLE` |
| `comment_disabled`, `video_download_disabled`, `share_disabled`, `dayparting`, `audience_ids`, `excluded_audience_ids` | OPTIONAL | |

- Optimisation goal to billing event mapping that must be sent together: `CLICK` → `CPC`; `TRAFFIC_LANDING_PAGE_VIEW` → `OCPM`; `CONVERT` → `OCPM`; `VALUE` → `OCPM`; `LEAD_GENERATION` → `OCPM`; `SHOW` → `CPM`; `REACH` → `CPM`; `ENGAGED_VIEW` → `CPV`; `ENGAGED_VIEW_FIFTEEN` → `CPV`; `FOLLOWERS` → `OCPM`; `PAGE_VISIT` → `CPC` — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Age rule: ad groups targeting `AGE_13_17` in the US, Latin America, the EEA, the UK, Switzerland or Canada are not allowed in certain scenarios; when unsupported options are used and `age_groups` is empty it defaults to the five adult groups — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)

**Manual chain, step 3: media upload**
- Video: `POST /open_api/v1.3/file/video/ad/upload/` with `advertiser_id` (REQUIRED), `upload_type` (OPTIONAL, default `UPLOAD_BY_FILE`; also `UPLOAD_BY_URL`, `UPLOAD_BY_FILE_ID`, `UPLOAD_BY_VIDEO_ID`), `video_file` + `video_signature` (MD5) (CONDITIONAL: `UPLOAD_BY_FILE`, multipart), `video_url` (CONDITIONAL: `UPLOAD_BY_URL`), `file_id` (CONDITIONAL: `UPLOAD_BY_FILE_ID`), `file_name` (OPTIONAL, 1-100 characters, unique per ad account), `flaw_detect` / `auto_fix_enabled` (OPTIONAL). Returns `video_id`; "it is possible that only `video_id` is returned" and other data appear after 30 seconds to five minutes via `/file/video/ad/search/`. The endpoint has a 10-second request timeout — [Upload a video](https://business-api.tiktok.com/portal/docs?id=1737587322856449)
- Large files go through the file repository in chunks: `/open_api/v1.3/file/start/upload/` (`advertiser_id`, `size` in bytes, `content_type` in `image` / `video` / `music` all REQUIRED; `name` OPTIONAL, max 100 characters), then `/open_api/v1.3/file/transfer/upload/` per chunk, then `/open_api/v1.3/file/finish/upload/`; the resulting `file_id` is passed to the video or image upload endpoint with `upload_type` = `UPLOAD_BY_FILE_ID`. I read only the start endpoint's field table — [Start a file chunk upload task](https://business-api.tiktok.com/portal/docs?id=1737721229896705); [Transfer a file chunk](https://business-api.tiktok.com/portal/docs?id=1737721489945601); [Finish a chunk upload task](https://business-api.tiktok.com/portal/docs?id=1737721642924033)
- Image (video cover or carousel image): `POST /open_api/v1.3/file/image/ad/upload/` with `advertiser_id` (REQUIRED), `upload_type` (REQUIRED per the table, default `UPLOAD_BY_FILE`; also `UPLOAD_BY_URL`, `UPLOAD_BY_FILE_ID`), `image_file` + `image_signature` (CONDITIONAL: by file), `image_url` (CONDITIONAL: by URL), `file_name` (OPTIONAL, unique per ad account). Returns the image ID — [Upload an image](https://business-api.tiktok.com/portal/docs?id=1739067433456642)

**Manual chain, step 4: `POST /open_api/v1.3/ad/create/`** — body is `advertiser_id` (REQUIRED), `adgroup_id` (REQUIRED), `creatives` (REQUIRED, array, max 20 ads per request) — [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)

| Field inside each `creatives[]` item | Status | Notes |
|---|---|---|
| `ad_name` | REQUIRED | `""` auto-generates the name; max 512 |
| `identity_type` | REQUIRED | `CUSTOMIZED_USER`, `AUTH_CODE`, `TT_USER`, `BC_AUTH_TT` |
| `identity_id` | REQUIRED | |
| `identity_authorized_bc_id` | CONDITIONAL (`identity_type` = `BC_AUTH_TT`) | |
| `ad_format` | REQUIRED | `SINGLE_VIDEO`, `SINGLE_IMAGE`, `CAROUSEL_ADS`, `CATALOG_CAROUSEL`, `LIVE_CONTENT` |
| `video_id` | CONDITIONAL | required for `SINGLE_VIDEO` with `CUSTOMIZED_USER`; with `TT_USER` / `BC_AUTH_TT` pass either `video_id` (push) or `tiktok_item_id` (pull) |
| `image_ids` | CONDITIONAL | for `SINGLE_VIDEO` push or non-Spark: required, exactly one, used as cover, same aspect ratio as the video; for `SINGLE_IMAGE`: required, exactly one; for `CAROUSEL_ADS`: 1-35 |
| `music_id` | CONDITIONAL (`CAROUSEL_ADS` push / non-Spark) | |
| `tiktok_item_id` | CONDITIONAL (Spark Ads Pull; required for `AUTH_CODE`) | existing post ID |
| `ad_text` | CONDITIONAL | "For Spark Ads Push, `ad_text` is required"; for non-Spark either `ad_text` or `ad_texts`; max 100 characters, no emoji |
| `call_to_action` | CONDITIONAL | "For TikTok ads, either this field or `call_to_action_id` must be specified" |
| `call_to_action_id` | CONDITIONAL | CTA portfolio (dynamic CTA); wins if both are sent |
| `landing_page_url` | CONDITIONAL (condition not stated in the row) | may carry URL parameters |
| `display_name` | CONDITIONAL ("required when the promotion type is landing page or pure exposure") | 1-40 English characters or 1-20 CJK |
| `avatar_icon_web_uri` | OPTIONAL | 1:1 image ID |
| `dark_post_status` | OPTIONAL | `ON` (default since 27 January 2026) / `OFF` |
| `tracking_pixel_id` | OPTIONAL | must equal the ad group's `pixel_id` if one is set |
| `utm_params`, `impression_tracking_url`, `click_tracking_url` | OPTIONAL | |
| `operation_status` | OPTIONAL | `ENABLE` (default) / `DISABLE` |

- Documented Spark Ads Push example body: `{"advertiser_id":"…","adgroup_id":"…","creatives":[{"ad_name":"…","identity_type":"TT_USER","identity_id":"…","ad_format":"SINGLE_VIDEO","video_id":"…","image_ids":["…"],"ad_text":"…","call_to_action":"LEARN_MORE"}]}`; the response returns `data.ad_ids` and `need_audit` — [Create Spark Ads](https://business-api.tiktok.com/portal/docs?id=1739470744631298)
- `SINGLE_IMAGE` is not a TikTok-feed format: the single image guide covers "single image ads on Pangle or Global App Bundle placement" only. On the TikTok placement an image ad is a Carousel (`CAROUSEL_ADS`): 1-35 images plus a mandatory piece of music (`music_id`, obtained from `/file/music/get/` with `music_scene` = `CAROUSEL_ADS` or uploaded via `/file/music/upload/`); supported objectives for carousel are App promotion, Website conversions, Traffic, Lead Generation, Reach — [Create single image ads](https://business-api.tiktok.com/portal/docs?id=1777633230937090); [Create Carousel Ads](https://business-api.tiktok.com/portal/docs?id=1766217791987713)
- Call-to-action enum (`call_to_action`): `APPLY_NOW`, `BOOK_NOW`, `CALL_NOW`, `CHECK_AVAILABILITY`, `CONTACT_US`, `DOWNLOAD_NOW`, `EXPERIENCE_NOW`, `GET_QUOTE`, `GET_SHOWTIMES`, `GET_TICKETS_NOW`, `INSTALL_NOW`, `INTERESTED`, `LEARN_MORE`, `LISTEN_NOW`, `ORDER_NOW`, `PLAY_GAME`, `PREORDER_NOW`, `READ_MORE`, `SEND_MESSAGE`, `SHOP_NOW`, `SIGN_UP`, `SUBSCRIBE`, `VIEW_NOW`, `VISIT_STORE`, `WATCH_NOW`, plus `VIEW_PROFILE` (Engagement only), `WATCH_LIVE` (LIVE only) — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)

**Upgraded Smart+ chain (website conversions), step 1: `POST /open_api/v1.3/smart_plus/campaign/create/`** — [Create an Upgraded Smart+ Campaign](https://business-api.tiktok.com/portal/docs?id=1843312852800706); [Create a regular Upgraded Smart+ Web Campaign](https://business-api.tiktok.com/portal/docs?id=1847302878676994)

| Field | Status | Notes |
|---|---|---|
| `advertiser_id` | REQUIRED | |
| `request_id` | REQUIRED | idempotency key; string of a 64-bit integer |
| `objective_type` | REQUIRED | `WEB_CONVERSIONS` for website sales |
| `sales_destination` | CONDITIONAL (required when objective is `WEB_CONVERSIONS`) | `WEBSITE` |
| `campaign_name` | REQUIRED | max 512, no emoji |
| `budget_optimize_on` | OPTIONAL | default `true` (campaign budget); `false` = ad group budgets |
| `budget_mode` | OPTIONAL | CBO on: `BUDGET_MODE_DYNAMIC_DAILY_BUDGET` (default), `BUDGET_MODE_DAY`, `BUDGET_MODE_TOTAL`. CBO off: `BUDGET_MODE_INFINITE` (default), `BUDGET_MODE_DAY`, `BUDGET_MODE_TOTAL` as a cap |
| `budget` | CONDITIONAL (required when `budget_mode` is one of the three budgeted modes) | |
| `operation_status` | OPTIONAL | `ENABLE` (default) needs remaining campaign quota (`/smart_plus/campaign/quota/get/`); `DISABLE` does not use quota |
| `catalog_enabled`, `is_search_campaign`, `campaign_type`, `special_industries` | OPTIONAL | leave unset for the regular web case |

**Upgraded Smart+ chain, step 2: `POST /open_api/v1.3/smart_plus/adgroup/create/`** — [Create an Upgraded Smart+ Ad Group](https://business-api.tiktok.com/portal/docs?id=1843314887930946); [Create a regular Upgraded Smart+ Web Campaign](https://business-api.tiktok.com/portal/docs?id=1847302878676994)

| Field | Status | Notes |
|---|---|---|
| `advertiser_id`, `request_id`, `campaign_id`, `adgroup_name` | REQUIRED | |
| `promotion_type` | REQUIRED | `WEBSITE` when `sales_destination` is `WEBSITE` |
| `optimization_goal` | REQUIRED | web case: `CLICK`, `CONVERT`, `TRAFFIC_LANDING_PAGE_VIEW`, `VALUE`; must match across ad groups under CBO |
| `pixel_id` | CONDITIONAL (required when goal is `CONVERT` or `VALUE`; not supported for `CLICK` or `TRAFFIC_LANDING_PAGE_VIEW`) | |
| `optimization_event` | CONDITIONAL (required when `pixel_id` is specified) | `SHOPPING` when goal is `VALUE` |
| `bid_type` | REQUIRED | `BID_TYPE_NO_BID` or `BID_TYPE_CUSTOM`; same across ad groups in the campaign |
| `conversion_bid_price` | CONDITIONAL (`BID_TYPE_CUSTOM` with goal `CONVERT` or `TRAFFIC_LANDING_PAGE_VIEW`) | target CPA; only with daily budgets |
| `bid_price` | CONDITIONAL (`BID_TYPE_CUSTOM` with goal `CLICK`) | |
| `deep_bid_type`, `roas_bid` | CONDITIONAL (goal `VALUE`) | `VO_HIGHEST_VALUE` or `VO_MIN_ROAS` (+ `roas_bid`) |
| `billing_event` | REQUIRED | `CPC` when goal is `CLICK`, otherwise `OCPM` |
| `targeting_spec` | REQUIRED (object) | |
| `targeting_spec.location_ids` | CONDITIONAL (required for all non-travel-catalog campaigns) | "If you add the US as your targeting location, then you can not remove the US after campaign creation" |
| `targeting_optimization_mode` | OPTIONAL | `AUTOMATIC` or `MANUAL` |
| `targeting_spec.spc_audience_age` | OPTIONAL | automatic targeting minimum age: `OVER_EIGHTEEN` (default) or `OVER_TWENTY_FIVE` |
| `targeting_spec.age_groups`, `gender`, `interest_category_ids`, `languages`, `audience_ids` | OPTIONAL | `AGE_13_17` only for app install / retargeting; under automatic targeting age and gender are "suggestions only, and delivery to those audiences is not guaranteed" |
| `budget_mode`, `budget` | CONDITIONAL (required when campaign CBO is off; ignored / not supported when CBO is on) | `BUDGET_MODE_TOTAL`, `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`, `BUDGET_MODE_DAY` |
| `schedule_type` | REQUIRED | `SCHEDULE_FROM_NOW` only when campaign or ad group budget mode is `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`; otherwise `SCHEDULE_START_END` |
| `schedule_start_time` | REQUIRED | UTC+0 `YYYY-MM-DD HH:MM:SS` |
| `schedule_end_time` | CONDITIONAL (`SCHEDULE_START_END`) | |
| `placement_type`, `placements` | OPTIONAL / CONDITIONAL | omit both for Automatic Placement; `placements` required with `PLACEMENT_TYPE_NORMAL` and immutable afterwards |
| `click_attribution_window`, `view_attribution_window`, `engaged_view_attribution_window`, `attribution_event_count` | OPTIONAL | immutable once set |
| `operation_status` | OPTIONAL | `ENABLE` (default) / `DISABLE` |

- Delivery type is always Standard in Upgraded Smart+ (there is no `pacing` field) — [Create a regular Upgraded Smart+ Web Campaign](https://business-api.tiktok.com/portal/docs?id=1847302878676994)

**Upgraded Smart+ chain, step 3: `POST /open_api/v1.3/smart_plus/ad/create/`** — [Create an Upgraded Smart+ Ad](https://business-api.tiktok.com/portal/docs?id=1843317390059522)

| Field | Status | Notes |
|---|---|---|
| `advertiser_id`, `adgroup_id` | REQUIRED | |
| `ad_name` | OPTIONAL | `""` auto-generates |
| `creative_list` | CONDITIONAL (required for Single Video and Standard Carousel formats) | 1-50 items, each with `creative_info` |
| `creative_info.ad_format` | CONDITIONAL (required when `creative_info` is given) | `SINGLE_VIDEO`, `CAROUSEL_ADS`, `CATALOG_CAROUSEL` |
| `creative_info.video_info.video_id` | CONDITIONAL (Single Video push or non-Spark) | |
| `creative_info.image_info[].web_uri` | CONDITIONAL (video cover for push / non-Spark; 1-35 images for carousel) | value is the image ID |
| `creative_info.music_info.music_id` | CONDITIONAL (Standard Carousel) | |
| `creative_info.tiktok_item_id` | CONDITIONAL (Spark Ads Pull) | then omit `image_info`, `video_info` |
| `creative_info.identity_type`, `creative_info.identity_id` | CONDITIONAL (required for Spark Ads) | `AUTH_CODE`, `TT_USER`, `BC_AUTH_TT`; `identity_authorized_bc_id` for `BC_AUTH_TT` |
| `ad_text_list[].ad_text` | CONDITIONAL (required when `tiktok_item_id` is not specified) | max 5 texts |
| `call_to_action_list[].call_to_action` | CONDITIONAL (varies by ad type; web case: standard CTA, non-Spark identities only) | max 3 |
| `ad_configuration.call_to_action_id` | CONDITIONAL (web case: required when the creative identity is `TT_USER`, `BC_AUTH_TT` or `AUTH_CODE`) | dynamic CTA portfolio; see rule below |
| `landing_page_url_list[].landing_page_url` | OPTIONAL in the reference (size 0-1); the web guide says "Provide one URL" | must match the pixel's site |
| `ad_configuration.identity_type` / `identity_id` | CONDITIONAL (non-Spark on non-TikTok placements only) | `CUSTOMIZED_USER` |
| `ad_configuration.dark_post_status` | OPTIONAL | `ON` (default) / `OFF`; push only |
| `ad_configuration.utm_params`, `tracking_info.*` | OPTIONAL | |
| `operation_status` | OPTIONAL | `ENABLE` (default) / `DISABLE` |

- Dynamic CTA rule: when the creative identity is `TT_USER`, `BC_AUTH_TT` or `AUTH_CODE`, the objective is `APP_PROMOTION` or `WEB_CONVERSIONS`, and the ad group uses Automatic Placement or includes `PLACEMENT_TIKTOK`, "you need to specify a dynamic CTA via `call_to_action_id`" — [Create an Upgraded Smart+ Ad](https://business-api.tiktok.com/portal/docs?id=1843317390059522). The web guide states it flatly: "When you use a Spark Ads identity, you can only use dynamic call to action"; standard CTAs (`call_to_action_list`) are only for non-Spark identities — [Create a regular Upgraded Smart+ Web Campaign](https://business-api.tiktok.com/portal/docs?id=1847302878676994)
- Getting a `call_to_action_id` takes two extra calls: (1) `/creative/cta/recommend/` with `new_version` = `true`, `advertiser_id`, `objective_type`, `promotion_type` (optionally `language`, `placements`, `region_codes`, `optimization_goal`, `ad_texts`, `landing_page_url`) returns `asset_content` and `asset_ids`; (2) `/creative/portfolio/create/` with `creative_portfolio_type` = `CTA` and those values returns `creative_portfolio_id`, which is the `call_to_action_id`. With a dynamic CTA TikTok picks the button text per viewer — [CTA recommendations](https://business-api.tiktok.com/portal/docs?id=1740307296329730)
- Allowed creative combinations for a Spark push ad (`TT_USER` / `BC_AUTH_TT`): 1-50 videos each with a cover image, 1-5 ad texts, no `music_info` or `tiktok_item_id`; for pull: 1-50 `tiktok_item_id` posts and no `video_info`, `image_info`, `music_info` or `ad_text_list` — [Upgraded Smart+ ad creative combinations by identity and ad type](https://business-api.tiktok.com/portal/docs?id=1847839781968897)

**How required fields change for other objectives**
- Awareness / video views (manual chain remains): `objective_type` `REACH` or `VIDEO_VIEWS`; `promotion_type` is not required; goals `REACH` or `SHOW` bill `CPM`, `ENGAGED_VIEW` (6-second) and `ENGAGED_VIEW_FIFTEEN` bill `CPV`; `frequency` + `frequency_schedule` apply only to `REACH`; `tiktok_subplacements` becomes available; for non-CBO campaigns `BUDGET_MODE_DAY` at campaign level is deprecated for these objectives and `BUDGET_MODE_DYNAMIC_DAILY_BUDGET` is allowlist-only for them — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114); [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602)
- Lead generation (Upgraded Smart+ from 2027): `objective_type` `LEAD_GENERATION`; `promotion_type` `LEAD_GENERATION` with `promotion_target_type` `INSTANT_PAGE` (Instant Form) or `EXTERNAL_WEBSITE` (website form); an Instant Form is referenced by `page_id` / `page_list` at ad level, and the `LeadAds` agreement must be signed via `/term/confirm/` first — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138); [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)

### Inferences
- A single TikTok form can cover both chains if it treats "objective" as the switch: Traffic / Awareness / Video views → manual endpoints with `pacing` and ad-group budget; Conversions / Leads → Upgraded Smart+ with `request_id`, optional campaign budget, `targeting_spec`, list-shaped creatives and a CTA portfolio.
- For the canonical "one video + text + URL + CTA" Spark push ad the minimum upload set is one video and one cover image of the same aspect ratio; the cover image is easy to forget.
- A "one image" creative cannot be sent to the TikTok feed as `SINGLE_IMAGE`; the product must either build a one-image carousel with music or restrict image creatives to Pangle / Global App Bundle.
- Under Upgraded Smart+ automatic targeting, age, gender and interest inputs are hints, so a unified form that promises strict demographic targeting needs `targeting_optimization_mode` = `MANUAL`.
- On the conversions path the user's single chosen CTA (for example "Shop now") cannot be sent as-is with a Spark identity: the app must build a CTA portfolio from TikTok's recommendations and accept that TikTok rotates the button text. On the manual Traffic path a fixed `call_to_action` value is still accepted.

### Gaps
- The exact condition under which `landing_page_url` is required in `/ad/create/` is not written in its row (it is only tagged Conditional).
- The CTA rule above is confirmed for the regular web (website conversions) case only; I did not check the equivalent rows in the lead generation and app guides.
- I did not read the field tables of `/creative/cta/recommend/`, `/creative/portfolio/create/`, or the chunk transfer and finish endpoints; the steps come from the CTA guide.
- Whether `bid_type` is required for non-CBO manual ad groups is unclear: the row says "Required when Campaign Budget Optimization (CBO) is enabled".
- Whether Traffic will later be folded into Upgraded Smart+ is not stated; as of this date the Smart+ endpoint does not accept `TRAFFIC`.

---

## TikTok — 4. Creative constraints the form must validate

### Takeaway
Ad text is capped at 100 characters with no emoji; video should be 9:16, 1:1 or 16:9, at most 500 MB, in mp4/mov/mpeg/avi; a video needs a cover image of the same aspect ratio; images are JPG/JPEG/PNG up to 50 MB.

### Cited Findings
- Ad text: "Length limit for the ad text: 100 characters long and cannot contain emoji"; each Chinese or Japanese word counts as two characters — [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354). The upload endpoint's pre-review field restates "Ad text must be 1-100 characters long and cannot contain emoji" — [Upload a video](https://business-api.tiktok.com/portal/docs?id=1737587322856449)
- Display name (non-Spark): 1-40 English characters or 1-20 Chinese/Japanese/Korean characters — [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)
- Campaign, ad group and ad names: max 512 characters, no emoji — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602); [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Video file (API upload "recommended settings"): file size 500 MB limit; ratio 9:16, 16:9 and 1:1; format .mp4, .mov, .mpeg, .avi; upload by URL is "better within 10MB" — [Upload a video](https://business-api.tiktok.com/portal/docs?id=1737587322856449)
- Smart Fix flaw types show the hard floor: `LOW_RESOLUTION` = "lower than 540x960 px"; `ILLEGAL_VIDEO_SIZE` = not 1:1, 9:16 or 16:9 — [Upload a video](https://business-api.tiktok.com/portal/docs?id=1737587322856449)
- Help-center specs for non-Spark in-feed video: 9:16 ≥ 540x960 px, 16:9 ≥ 960x540 px, 1:1 ≥ 640x640 px; formats .mp4, .mov, .mpeg, .3gp, .avi; duration "up to 10 minutes"; file size ≤ 500 MB; bitrate ≥ 516 kbps. For Spark Ads: .mp4 or .mov, duration "No restrictions". Account name shows at most 20 characters (10 for CJK). Profile image 98x98 px, 1:1, .jpg/.jpeg/.png, under 50 KB (as summarised by a fetch tool, not read raw) — [TikTok Auction In-Feed Ads](https://ads.tiktok.com/help/article/tiktok-auction-in-feed-ads)
- Image upload: file size within 50 MB; total pixels must not exceed 3,686,400 (1440 x 2560); JPG, JPEG or PNG — [Upload an image](https://business-api.tiktok.com/portal/docs?id=1739067433456642)
- Video cover: exactly one image, and "the aspect ratio of the image should be the same as the video" — [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)
- Carousel images (TikTok placement): JPG/JPEG/PNG, maximum 1242 x 2340 or 2340 x 1242 pixels, aspect ratio up to 9:20 or 20:9, below 50 MB, and `is_carousel_usable` = `true` from `/file/image/ad/search/`; 1-35 images plus one piece of music — [Create Carousel Ads](https://business-api.tiktok.com/portal/docs?id=1766217791987713)
- Single image (Pangle only): JPG/JPEG/PNG; resolutions 720x1280, 1200x628, 640x640 (640x100, 600x500, 640x200 allowlist-only); within 100 MB — [Create single image ads](https://business-api.tiktok.com/portal/docs?id=1777633230937090)
- File names must be unique per ad account for both videos and images (`/file/name/check/` checks) — [Upload an image](https://business-api.tiktok.com/portal/docs?id=1739067433456642)

### Inferences
- Practical validation set for the unified form: text ≤ 100 characters without emoji; video 9:16 preferred, ≥ 540x960, ≤ 500 MB, mp4 or mov (the intersection of the Spark and non-Spark lists); auto-generate or require a cover frame with the video's aspect ratio; append a timestamp to file names.

### Gaps
- A minimum video duration is not stated in the pages read (a deprecated Smart Fix flaw type mentions "longer than 60s or shorter than 5s" but is marked deprecated).
- Headline: TikTok in-feed ads have no separate headline field in the pages read; only `ad_text`.
- The help-center page was read through a summarising fetch tool; numbers should be re-checked there before being hard-coded.

---

## TikTok — 5. Targeting lookup and audience size estimation

### Takeaway
Locations come from `/tool/region/` (list) or `/tool/targeting/search/` (keyword search), interests from the consolidated `/targeting/search/`, and reach from `/ad/audience_size/estimate/`, which takes almost the same fields as ad group creation.

### Cited Findings
- `GET /open_api/v1.3/tool/region/`: `advertiser_id`, `placements`, `objective_type` all REQUIRED; `app_promotion_type` CONDITIONAL; returns location codes/IDs deliverable for that objective and placement — [Get available locations by different settings](https://business-api.tiktok.com/portal/docs?id=1737189539571713)
- `POST /open_api/v1.3/tool/targeting/search/`: `advertiser_id`, `objective_type`, `placements`, `search_type` (`FUZZY_SEARCH`, `BATCH_REGION_SEARCH`, `BATCH_ZIPCODE_SEARCH`), `keywords` all REQUIRED; `promotion_type` CONDITIONAL (when objective is not `REACH`, `VIDEO_VIEWS`, `ENGAGEMENT`); `region_codes` CONDITIONAL (batch searches). Fuzzy search takes one keyword and returns up to 100 results — [Search for location targeting tags](https://business-api.tiktok.com/portal/docs?id=1761236883355649)
- A static table of location IDs exists in the appendix — [Location IDs](https://business-api.tiktok.com/portal/docs?id=1739311040498689)
- Interests: `GET /open_api/v1.3/targeting/search/` with `advertiser_id` and `targeting_type` = `INTEREST_AND_BEHAVIOR` (both REQUIRED), `sub_targeting_types` (CONDITIONAL; `GENERAL_INTEREST`, `ADDITIONAL_INTEREST`, `PURCHASE_INTENTION`, `VIDEO_INTERACTION`, …); without keywords it lists all categories — [Search for or list targeting categories and hashtags for interests and behaviors](https://business-api.tiktok.com/portal/docs?id=1796638342793218)
- Older `GET /open_api/v1.3/tool/interest_category/` (`advertiser_id` REQUIRED) still works but TikTok recommends the consolidated endpoint — [Get general interest categories](https://business-api.tiktok.com/portal/docs?id=1737174348712961)
- Languages via `/tool/language/`; recommended interest categories via `/tool/targeting_category/recommend/` — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Audience size: `POST /open_api/v1.3/ad/audience_size/estimate/` with `advertiser_id`, `objective_type`, `optimization_goal` REQUIRED; `placements` CONDITIONAL (required with `PLACEMENT_TYPE_NORMAL`); other targeting fields as in ad group creation. "An estimated audience size does not include audiences under 18 years of age" — [Estimate audience size](https://business-api.tiktok.com/portal/docs?id=1740302379236353)
- Supported attribution windows and defaults for a given objective setup are looked up with `/tool/attribution_window/` — [Attribution window and event count](https://business-api.tiktok.com/portal/docs?id=1777694366654465)

### Inferences
- A country picker can be populated once per ad account and objective from `/tool/region/` and cached; interests need a searchable tree from `/targeting/search/`.

### Gaps
- Response shapes of the lookup endpoints (ID field names, hierarchy levels) were not read.
- Whether a minimum audience size blocks ad group creation was not found.

---

## TikTok — 6. Budget rules, minimums and currency units

### Takeaway
Budgets are plain decimals in the ad account's currency (not micros or cents); the base minimum is 20 USD per day at ad group level, scaled per currency by a published ratio, and a lifetime budget forces a start and end date.

### Cited Findings
- "For ad groups ... daily budgets must exceed 20 USD. Lifetime budgets will be calculated as the minimum daily budget (20 USD) × scheduled days"; "For campaigns ... both daily budgets and lifetime budgets must be at least 20 USD" (10 USD variants apply to TikTok Shop sources) — [Budget](https://business-api.tiktok.com/portal/docs?id=1739381246298114)
- Budget validation is threefold: currency precision (USD two decimals, JPY integers), a value range of base range × the currency's Budget Verification Ratio (base ad group range [20, 10,000,000)), and on update "the new budget should be at least 105% of the current spend" — [Budget](https://business-api.tiktok.com/portal/docs?id=1739381246298114)
- Per-currency table (ratio, precision): USD 1 / 0.01; EUR 1 / 0.01; GBP 1 / 0.01; TRY 10 / 0.01; JPY 100 / 1. Ad group minimum daily budget (non-shop): USD 20, EUR 20, GBP 20, TRY 200, JPY 2,000; maximum 10,000,000 (USD/EUR/GBP) — [Budget verification ratio and value range for each currency](https://business-api.tiktok.com/portal/docs?id=1737585839634433)
- Conflict: the same currency table lists the campaign-level minimum daily budget for non-shop campaigns as 50 (USD/EUR/GBP), 500 TRY, 5,000 JPY, while the Budget guide says campaign budgets "must be at least 20 USD" — [Budget verification ratio and value range for each currency](https://business-api.tiktok.com/portal/docs?id=1737585839634433); contradicted by [Budget](https://business-api.tiktok.com/portal/docs?id=1739381246298114)
- Allowed combinations: a campaign daily budget (`BUDGET_MODE_DAY`) does not allow an ad group lifetime budget; `SCHEDULE_FROM_NOW` requires a daily or dynamic daily ad group budget; `BUDGET_MODE_TOTAL` requires `SCHEDULE_START_END` with `schedule_end_time` — [Budget](https://business-api.tiktok.com/portal/docs?id=1739381246298114); [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Dynamic daily budget is "the average daily budget over a week. Daily costs will not exceed 125% of the average daily budget" — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602)
- Bids must be lower than the budget, and maximum bid prices per currency and billing event are tabulated — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114); [Bidding limits](https://business-api.tiktok.com/portal/docs?id=1750444779586561)
- A suggested bid is available from `/open_api/v1.3/tool/bid/recommend/` (parameters not read) — [Get a suggested bid](https://business-api.tiktok.com/portal/docs?id=1737107845597186)

### Inferences
- With a daily budget and start/end dates (the canonical case) use ad-group `BUDGET_MODE_DAY` + `SCHEDULE_START_END` on the manual chain; on Upgraded Smart+ either a campaign dynamic daily budget or ad-group daily budget with CBO off.
- Validate the minimum as 20 × ratio at ad group level and treat 50 × ratio as the safe campaign-level floor until the conflict is resolved by a test call.

### Gaps
- Which of the two campaign minimums (20 or 50 USD) the API enforces was not tested.
- Minimum budget rules specific to Upgraded Smart+ were not found on the pages read.

---

## TikTok — 7. Validation, dry-run and error format

### Takeaway
There is no dry-run flag on the creation endpoints; the closest tools are creating everything with `operation_status` = `DISABLE`, the creative pre-review task, and audience estimation. Errors come back as HTTP 200 with a non-zero `code` in the body.

### Cited Findings
- Response envelope: `code`, `message`, `request_id`, `data`. "These return codes take precedence over HTTP status codes ... a response with an HTTP status code of `200` along with the return code `40002` indicates an unsuccessful call". `0` = success, `20001` = partially successful — [Return codes](https://business-api.tiktok.com/portal/docs?id=1737172488964097)
- Common codes: `40000` invalid parameters; `40001` no permission; `40002` parameter error (missing required fields, wrong format, incompatible fields; details in `message`); `40100` app-level rate limit; `40133` advertiser-level rate limit; `40101` invalid auth values; `40102` token expired; `40104` token empty; `40105` invalid token; `40700` internal validation error; `50000` system error; `50002` processing error; `60001` maintenance — [Return codes](https://business-api.tiktok.com/portal/docs?id=1737172488964097)
- Creative pre-review: `POST /open_api/v1.3/creative/pre_review/task/create/` with `advertiser_id`, `material_list` (1-5 items, each `material_type` in `VIDEO`, `IMAGE`, `AD_TEXT`, `LANDING_PAGE_URL` and `material_id`) and `location_codes` (max 1), all REQUIRED; result from `/creative/pre_review/task/get/`. The upload endpoints can start the same task with `pre_review_enabled` = `true` — [Create a creative pre-review task](https://business-api.tiktok.com/portal/docs?id=1874110632584577); [Upload a video](https://business-api.tiktok.com/portal/docs?id=1737587322856449)
- Idempotency: `request_id` on campaign and ad group creation prevents duplicate creation on retry (10-second window on the manual endpoint; required on Upgraded Smart+) — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602); [Create an Upgraded Smart+ Campaign](https://business-api.tiktok.com/portal/docs?id=1843312852800706)

### Inferences
- "Validate before publish" on TikTok means: run local validation, optionally pre-review the creative, create campaign / ad group / ad disabled, and enable on success; clean up or leave disabled on failure because there is no transaction across the three calls.
- Error handling must branch on body `code`, never on HTTP status alone.

### Gaps
- Whether `message` is structured per field (for mapping errors back to form fields) is not documented on the pages read; it appears to be free text.

---

## TikTok — 8. Publishing and status: paused versus active, review, polling

### Takeaway
Every level accepts `operation_status` `ENABLE` (default) or `DISABLE` at creation, so a campaign can be created paused. Ads are reviewed after creation; approval is read from `/ad/review_info/` (or the Smart+ variant) and from the secondary status values.

### Cited Findings
- `operation_status` at creation: `ENABLE` (default) or `DISABLE`, on campaign, ad group and ad; later changes use `/campaign/status/update/`, `/adgroup/status/update/`, `/ad/status/update/` — [Create a Manual Campaign](https://business-api.tiktok.com/portal/docs?id=1739318962329602); [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114); [Create Manual Ads](https://business-api.tiktok.com/portal/docs?id=1739953377508354)
- Primary statuses: `STATUS_DELIVERY_OK`, `STATUS_DISABLE`, `STATUS_NOT_DELIVERY`, `STATUS_TIME_DONE`, `STATUS_DELETE` — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)
- Ad secondary statuses relevant to review: `AD_STATUS_AUDIT` (under review), `AD_STATUS_REAUDIT` (modifications under review), `AD_STATUS_AUDIT_DENY` (review failed), `AD_STATUS_DELIVERY_OK` (in delivery), `AD_STATUS_NOT_START` (schedule not started), `AD_STATUS_DISABLE`, `AD_STATUS_BALANCE_EXCEED`, `AD_STATUS_BUDGET_EXCEED`, `AD_STATUS_PROCESS_AUDIO`, `AD_STATUS_TRANSCODING_FAIL`, `AD_STATUS_ASSET_AUTHORIZATION_LOST` — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)
- Review detail: `/open_api/v1.3/ad/review_info/` with `advertiser_id` and `ad_ids` (1-100) REQUIRED returns per ad `is_approved`, `review_status` (`ALL_AVAILABLE`, `PART_AVAILABLE`, `UNAVAILABLE`), `forbidden_placements`, `forbidden_ages`, `forbidden_locations`, and `reject_info[]` with `reasons` and `suggestion` — [Get review info of ads](https://business-api.tiktok.com/portal/docs?id=1740559669226498)
- Upgraded Smart+ ads have their own endpoint `/open_api/v1.3/smart_plus/ad/review_info/`, plus creative-level review info and an appeal endpoint — [Get the review info of Upgraded Smart+ Ads](https://business-api.tiktok.com/portal/docs?id=1843317465695233)
- The ad creation response includes `need_audit` — [Create Spark Ads](https://business-api.tiktok.com/portal/docs?id=1739470744631298)
- Polling: `GET /open_api/v1.3/ad/get/` returns per ad `operation_status` (`ENABLE`, `DISABLE`, `FROZEN`) and `secondary_status` (the ad secondary status enum above) — [Get ads](https://business-api.tiktok.com/portal/docs?id=1735735588640770)
- TikTok offers webhooks for ad review status (from the earlier research round) — [TikTok Marketing API overview](https://business-api.tiktok.com/portal/docs/marketing-api-overview/v1.3)

### Inferences
- Publish flow: create all three levels (optionally disabled), enable, then poll `/ad/get/` secondary status and `/ad/review_info/` until the ad leaves `AD_STATUS_AUDIT`; surface `reject_info.reasons` to the user on `AD_STATUS_AUDIT_DENY`.

### Gaps
- Typical review duration is not stated in the API docs read.
- The request filters of `/ad/get/` and the campaign / ad group equivalents (`/campaign/get/`, `/adgroup/get/`) were not read field by field.

---

## TikTok — 9. Editing and immutable fields

### Takeaway
Objective, placements, attribution settings and (on Smart+) sales destination are locked at creation; ad group and ad updates are full replacements, so the app must resend every required field.

### Cited Findings
- "You cannot modify an ad objective after it has been set" — [Advertising objective](https://business-api.tiktok.com/portal/docs?id=1737585562434561)
- Manual ad group fields marked as not updatable after creation: `placement_type`, `placements`, `tiktok_subplacements`, `click_attribution_window`, `engaged_view_attribution_window`, `view_attribution_window`, `attribution_event_count`, `vbo_window`, plus messaging / phone settings — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Ad group update "is full replacement, not incremental update. Even if you only want to update one data field, you need to specify all required data fields"; "Not all information of an ad group can be modified (For example, placement)" — [Update an ad group](https://business-api.tiktok.com/portal/docs?id=1739586761631745)
- Ad update: incremental updates only for a limited field list when `patch_update` = `true`; otherwise full update "and pass in all the necessary parameters ... Otherwise, some parameters may be overwritten as null value" — [Update ads](https://business-api.tiktok.com/portal/docs?id=1739953405142018)
- Location rule: after targeting the US you can change to other US locations "but you cannot remove all US locations to target only non-US countries" — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- Upgraded Smart+ fields flagged as fixed after creation include campaign `sales_destination` and `is_search_campaign`, and ad group `placement_type`, `placements`, `tiktok_subplacements`, attribution windows and event count — [Create an Upgraded Smart+ Campaign](https://business-api.tiktok.com/portal/docs?id=1843312852800706); [Create an Upgraded Smart+ Ad Group](https://business-api.tiktok.com/portal/docs?id=1843314887930946)
- Budget edits must be at least 105% of current spend — [Budget](https://business-api.tiktok.com/portal/docs?id=1739381246298114). A dedicated endpoint `/open_api/v1.3/adgroup/budget/update/` changes ad group budgets without a full ad group update — [Update the budgets of ad groups](https://business-api.tiktok.com/portal/docs?id=1739591133130817)
- Status changes and deletion: `/open_api/v1.3/ad/status/update/` takes `operation_status` (REQUIRED: `DELETE`, `DISABLE`, `ENABLE`) and `ad_ids` (1-20); deleted ads cannot be modified. Campaign and ad group equivalents are `/campaign/status/update/` and `/adgroup/status/update/` — [Update the statuses of ads](https://business-api.tiktok.com/portal/docs?id=1739953422970882)
- Editing an ad's creative puts it back into review (`AD_STATUS_REAUDIT` "Modifications under review") — [Enumerations](https://business-api.tiktok.com/portal/docs?id=1737174886619138)

### Inferences
- The app should keep its own copy of the full ad group and ad payloads to replay on update, and grey out objective, placement and attribution fields in edit mode.

### Gaps
- The immutable list above comes from notes inside the create pages (fields whose description says they cannot be updated); I did not read the update pages field by field, so other fields may also be locked.
- Which ad fields support `patch_update` was not extracted.

---

## TikTok — 10. Tracking: reporting endpoint, metrics, levels, attribution, freshness

### Takeaway
One endpoint, `GET /report/integrated/get/`, covers account, campaign, ad group and ad levels with day or hour grouping; real-time metrics lag about 30 minutes and are corrected the next day. The asynchronous variant has no date-range limit but is allowlist-only.

### Cited Findings
- Synchronous: `GET /open_api/v1.3/report/integrated/get/` with `report_type` (REQUIRED: `BASIC`, `AUDIENCE`, `PLAYABLE_MATERIAL`, `CATALOG`, `BC`), `advertiser_id` or `advertiser_ids` (CONDITIONAL), `data_level` (CONDITIONAL, required for `BASIC`: `AUCTION_ADVERTISER`, `AUCTION_CAMPAIGN`, `AUCTION_ADGROUP`, `AUCTION_AD`), `dimensions` (REQUIRED), `metrics` (OPTIONAL, default `["spend","impressions"]`), `start_date` / `end_date` (CONDITIONAL, `YYYY-MM-DD`, in the ad account time zone; required unless `query_lifetime` is `true`), `filtering`, `page`, `page_size` (1-1,000, default 10) — [Run a synchronous report](https://business-api.tiktok.com/portal/docs?id=1740302848100353)
- Date range limits (synchronous): 365 days without `stat_time_day`, 30 days with `stat_time_day` — [Run a synchronous report](https://business-api.tiktok.com/portal/docs?id=1740302848100353)
- Dimensions: one ID dimension (`advertiser_id`, `campaign_id`, `adgroup_id`, `ad_id`) and/or one time dimension (`stat_time_day`, `stat_time_hour`); `country_code` is also available. Deleted entities are excluded by default in synchronous basic reports (`STATUS_NOT_DELETE` filter) — [Supported dimensions](https://business-api.tiktok.com/portal/docs?id=1751443956638721)
- Core metric names: `spend`, `impressions`, `clicks` (destination clicks), `ctr`, `cpc`, `cpm`, `reach`, `frequency`, `conversion`, `cost_per_conversion`, `conversion_rate_v2`, `real_time_conversion` (by conversion time), `result`, `cost_per_result`, `currency`; video: `video_play_actions` (video views), `video_watched_2s`, `video_watched_6s`, `video_views_p25` … `video_views_p100`, `average_video_play`; website: `complete_payment` (purchases), `complete_payment_roas`, `total_landing_page_view`; lead: `onsite_form`. All metric values are returned as strings — [Supported metrics](https://business-api.tiktok.com/portal/docs?id=1751443967255553)
- Synchronous reports truncate at 20,000 ads; TikTok Ads Manager downloads match the asynchronous report, not the synchronous one — [Run a synchronous report](https://business-api.tiktok.com/portal/docs?id=1740302848100353)
- Asynchronous: `/report/task/create/` → `/report/task/check/` → `/report/task/download/`; "Asynchronous reports have no time range limitations"; output `CSV_STRING`, `CSV_DOWNLOAD` or `XLSX_DOWNLOAD`; filters limited to `campaign_ids`, `adgroup_ids`, `ad_ids`; "Asynchronous report is currently an allowlist-only feature" requested through Allowlist Management — [Run an asynchronous report](https://business-api.tiktok.com/portal/docs?id=1738864800380930)
- Freshness: real-time data "usually has a latency of 30 minutes" (can exceed two hours) and "will be adjusted the following day to align with Offline Data"; unique-visitor metrics (`reach`, `frequency`, …) and `cash_spend` / `voucher_spend` usually lag 16 hours; `reach` is estimated — [Data latency for reports](https://business-api.tiktok.com/portal/docs?id=1738864894606337)
- Attribution windows are set per ad group at creation (`click_attribution_window`: `OFF`, `ONE_DAY`, `SEVEN_DAYS`, `FOURTEEN_DAYS`, `TWENTY_EIGHT_DAYS`; `view_attribution_window`: `OFF`, `ONE_DAY`, `SEVEN_DAYS`; `engaged_view_attribution_window`: `ONE_DAY`, `SEVEN_DAYS`) and cannot be changed afterwards — [Create a Manual Ad Group](https://business-api.tiktok.com/portal/docs?id=1739499616346114)
- For Upgraded Smart+ ads the `ad_id` dimension returns creative-level data and `ad_id_v2` returns ad (asset group) level data — [Supported dimensions](https://business-api.tiktok.com/portal/docs?id=1751443956638721)
- From the earlier round: Reporting API v2.0 (launched 23 October 2026) merges Basic, Audience and DSA reports, raises advertisers per request from 5 to 20 and adds `stat_time_week` / `stat_time_month` — [TikTok v2.0 changelog](https://business-api.tiktok.com/portal/docs/changelog/v2.0)

### Inferences
- A daily sync job per ad account can pull `AUCTION_AD` + `stat_time_day` in 30-day windows with the synchronous endpoint and re-pull the last two days to absorb the next-day correction.
- CTR, CPC and CPM are provided, so no client-side derivation is needed, but values arrive as strings and must be parsed.
- Report dates are in the ad account time zone while schedule times are UTC+0; the app must convert in both directions.

### Gaps
- Data retention (how far back reports can be queried) is not stated on the pages read.
- Reporting-side attribution options (selecting a window at query time) were not found in the v1.3 pages read; attribution appears fixed by the ad group setting.
- v2.0 reporting parameters were not re-read in this round.


---

## LinkedIn — 1. Connection flow

### Takeaway
One 3-legged OAuth consent per LinkedIn member, then two "who am I" calls (`adAccountUsers?q=authenticatedUser` and `organizationAcls?q=roleAssignee`) give every ad account and Company Page the member can use together with the role on each; the portal should let the user pick one ad account + one Page (organization URN), then cache account currency/status/type/test flag, the member's roles, the account's Insight Tag and its conversion rules. All budgets and reporting days are UTC; the ad-account schema exposes no time zone.

### Cited Findings

**OAuth**
- Authorization request: `GET https://www.linkedin.com/oauth/v2/authorization` with `response_type` (Yes, always `code`), `client_id` (Yes), `redirect_uri` (Yes, must match a registered absolute HTTPS redirect URL), `state` (No; CSRF value), `scope` (Yes; URL-encoded, space-delimited) — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- Sample: `GET https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id={your_client_id}&redirect_uri={your_callback_url}&state=foobar&scope=liteprofile%20emailaddress%20w_member_social` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- "If multiple scopes are requested, the user must consent to all of them and may not select the individual scopes"; if the app's scopes change, users must re-authenticate; with an existing grant the consent screen is bypassed and the member is redirected immediately — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- Callback carries `code` and `state`; the code has a 30-minute lifespan; on refusal the redirect carries `error` (`user_cancelled_login` or `user_cancelled_authorize`), `error_description`, `state` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- Token exchange: `POST https://www.linkedin.com/oauth/v2/accessToken`, `Content-Type: x-www-form-urlencoded`, with `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri` (all Required = Yes) — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- Optional `enable_extended_login=true` on `/oauth/v2/authorization` enables Google/Apple/passkey login on platforms other than desktop and Android web — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow?view=li-lms-2026-11)
- Known (not re-verified): 3-legged OAuth only; scopes r_ads, rw_ads, r_ads_reporting, r_organization_admin, rw_organization_admin, r_organization_social, w_organization_social, w_member_social, r_basicprofile — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access)
- Known (not re-verified): access tokens 60 days, refresh tokens 365 days non-sliding, refresh via `POST https://www.linkedin.com/oauth/v2/accessToken` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens)
- Known (not re-verified): header `Linkedin-Version: 202611`, base `https://api.linkedin.com/rest/` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/versioning)

**Which scope each step of this use case needs (as stated on each API page)**
- `rw_ads` / `r_ads`: ad accounts, account users, campaign groups, campaigns, creatives; the member must also hold an ad-account role; `VIEWER` is "read-only, even with rw_ads scope" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `rw_ads` / `r_ads` also cover Ad Budget Pricing and Insight Tag / conversions endpoints — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- `r_ads_reporting`: "Retrieve reporting for advertising accounts" (adAnalytics) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- `w_organization_social`: "Post, comment, and like posts on behalf of an organization. Restricted to organizations where the authenticated member has one of the following company page roles: ADMINISTRATOR, DIRECT_SPONSORED_CONTENT_POSTER, CONTENT_ADMIN"; `r_organization_social` reads organization posts with the same role restriction — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- `rw_organization_admin` ("Manage organizations pages and retrieve reporting data. Restricted to organizations in which the authenticated member has the role type ADMINISTRATOR") and `r_organization_admin` ("Retrieve your organization's pages and their reporting data") are the permissions listed for `organizationAcls` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11)
- Targeting discovery (`adTargetingFacets`, `adTargetingEntities`) and `audienceCounts`: "Any application approved for the LinkedIn Marketing API Program can make these API calls using any 3-legged access token. No additional permissions" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/audience-counts?view=li-lms-2026-11)
- Images API accepts `rw_ads`, `w_member_social`, `w_organization_social`, `w_power_creators` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- Lead gen forms: `rw_ads` can "manage and read ad forms"; retrieving leads needs `r_marketing_leadgen_automation` (separate Lead Sync API program) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)

**Objects to fetch after consent**
- The two bootstrap calls LinkedIn names for "Who am I and what can I do on LinkedIn Ads (and pages) and in what capacity?": `GET https://api.linkedin.com/rest/adAccountUsers?q=authenticatedUser` and `GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/usecases/foundations/bootstrap?view=li-lms-2026-11)
- `adAccountUsers?q=authenticatedUser`: "The only required parameter is q=authenticatedUser. This returns all ad accounts associated with the member whose access token is being used"; each element has `account` (`urn:li:sponsoredAccount:{id}`), `role`, `user` (`urn:li:person:{id}`), `changeAuditStamps`; response has `paging{start,count,total}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11)
- Ad-account role enum and meaning: `VIEWER` (view only), `CREATIVE_MANAGER` (create/edit ads), `CAMPAIGN_MANAGER` (create/edit campaigns and ads), `ACCOUNT_MANAGER` (+ edit account data, manage users), `ACCOUNT_BILLING_ADMIN` (+ billing; exactly one per account) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11)
- Single lookup of the member's role on one account: `GET https://api.linkedin.com/rest/adAccountUsers/(account=urn:li:sponsoredAccount:516986977,user=urn:li:person:_mVMF2Kp8p)` ("requires both the account and user keys") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11)
- Person URN: `user` is `urn:li:person:{PersonID}`; "Retrieve PersonID by sending a GET /me request for the authenticated member" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11)
- Account details: `GET https://api.linkedin.com/rest/adAccounts/{adAccountID}`, or search `GET https://api.linkedin.com/rest/adAccounts?q=search&search=(type:(values:List(BUSINESS)),status:(values:List(ACTIVE,CANCELED)))&sortOrder=DESCENDING`; "If a search query is omitted, all accounts the caller has access to are returned"; cursor pagination `pageSize` (max 1,000) + `pageToken`, next token in `metadata.nextPageToken`; filters `status`, `reference`, `name`, `id`, `type`, `test` (scalar: `test:true`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Account fields worth storing — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)

| Field | Type / values |
|---|---|
| `id` | long; URN form `urn:li:sponsoredAccount:{id}` |
| `name` | string |
| `currency` | 3-char code, default "USD" (BRL accounts are billed in USD) |
| `status` | `ACTIVE`, `CANCELED`, `DRAFT`, `PENDING_DELETION`, `REMOVED` |
| `type` | `BUSINESS`, `ENTERPRISE` (API can only create `BUSINESS`) |
| `reference` | optional URN, `urn:li:person:{id}` or `urn:li:organization:{id}` — "The entity on whose behalf the account is advertised" |
| `test` | boolean, immutable, set only at creation |
| `servingStatuses` | `RUNNABLE` or one/more of `STOPPED`, `BILLING_HOLD`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `RESTRICTED_HOLD`, `INTERNAL_HOLD` |
| `referenceInfo` | read-only additional-info field: an OrganizationInfo object (`id`, `name`, `vanityName`, `localizedName`, `logo`, as defined on the campaigns page) or a PersonInfo object |

- Additional-info fields must be requested explicitly: `GET https://api.linkedin.com/rest/adAccounts/{adAccountID}?fields=id,name,reference,referenceInfo` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/additional-info-field?view=li-lms-2026-11)
- "To create and manage ad campaigns, you must have an Enterprise or Business Ad Account with one authenticated user assigned as the account administrator" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Development-tier only: the ad account ID must be mapped to the app in the Developer Portal (Products tab -> "View Ad Accounts" -> "Add Ad Account") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/getting-started?view=li-lms-2026-11)
- Pages the member administers: `GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee` with optional `role` and `state` filters, e.g. `...?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=10&start=0`; elements carry `role`, `organization` (some samples name it `organizationTarget`), `roleAssignee`, `state`; start/count paging with `links[rel=next]`; header `X-Restli-Protocol-Version: 2.0.0` required — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11)
- Organization role enum: `ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, `RECRUITING_POSTER`, `LEAD_CAPTURE_ADMINISTRATOR`, `LEAD_GEN_FORMS_MANAGER`, `ANALYST`, `CURATOR`, `CONTENT_ADMINISTRATOR`; role states `APPROVED`, `REJECTED`, `REQUESTED`, `REVOKED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11)
- Who can create Direct Sponsored Content: "Ad Account Users with permission scope r_ads or rw_ads with a role higher than VIEWER" and "Organization users with DIRECT_SPONSORED_CONTENT_POSTER or ADMINISTRATOR roles" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Media upload with an organization owner: caller "must have ADMIN or DSC permissions for the company page" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Pre-flight check that this member may create a dark post for a Page via an ad account (needs `rw_ads`): `GET https://api.linkedin.com/rest/organizationalEntityCreateShareAuthorizations/owner=urn:li:company:5590506&loggedInMember=urn:li:person:LBSWch4wcA&agent=urn:li:sponsoredAccount:517753843` -> `{"status":{"com.linkedin.sharingauth.Approved":{}}}` or `...Denied` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/account-access-controls?view=li-lms-2026-11)
- A member can self-request the DSC poster role: `PUT https://api.linkedin.com/rest/organizationAcls/(organization:{encoded organization URN},role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:{person URN})` with body `{"state":"REQUESTED","role":"DIRECT_SPONSORED_CONTENT_POSTER","roleAssignee":"urn:li:person:abCdEf","organization":"urn:li:organization:2414183"}`; "works only when the user is requesting the DIRECT_SPONSORED_CONTENT_POSTER role ... for themselves"; only state `REQUESTED` is supported — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11)
- Page name/logo: `GET https://api.linkedin.com/rest/organizations/{organization ID}` (admin) or batch `GET https://api.linkedin.com/rest/organizations?ids=List(79988552,27056405)`; non-admin lookup `GET https://api.linkedin.com/rest/organizationsLookup?ids=List(...)` returns only `id`, `name`, `localizedName`, `localizedWebsite`, `vanityName`, `logoV2`, `locations`, `primaryOrganizationType`; organization URN format `urn:li:organization:{organization id}` "represent[s] a LinkedIn Company Page"; permission listed: `rw_organization_admin` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api?view=li-lms-2026-11)
- Insight Tag: `GET https://api.linkedin.com/rest/insightTags?q=account&account={encoded sponsoredAccountUrn}` ("An account can have only one Insight Tag"); fields `id`, `tag` (HTML/JS snippet, read-only), `sponsoredAccounts`, `firstPartyTrackingEnabled`; installation check `GET https://api.linkedin.com/rest/insightTagDomains?q=account&account=urn%3Ali%3AsponsoredAccount%3A123456` (domains appear 5-10 minutes after the tag fires; `lastCallbackAt`, `blocked`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Conversion rules of the account: `GET https://api.linkedin.com/rest/conversions?q=account&account=urn%3Ali%3AsponsoredAccount%3A519072844`; each has `id` (URN `urn:lla:llaPartnerConversion:{id}`), `name`, `type`, `enabled`, `attributionType`, `postClickAttributionWindowSize`, `viewThroughAttributionWindowSize`, `urlMatchRuleExpression`, `associatedCampaigns` (read-only), `lastCallbackAt` (read-only; "may take 20 min to update") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Time handling: campaign `dailyBudget` is "Maximum amount to spend per day UTC" and "At midnight UTC, the daily budget resets"; `runSchedule.start/end` are epoch-millisecond longs — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Reporting `dateRange`: "Date is specified in UTC. Start and end date are inclusive" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)
- Technical sign-off expects: OAuth with right scopes, periodic token validity check ("heartbeat /me"), detecting access/refresh token expiry, refresh-token use, and retrieving "all Sponsored Accounts with status for the logged in user" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/integration-requirements?view=li-lms-2026-11)

### Inferences
- Minimal scope set for this portal: `rw_ads`, `r_ads_reporting`, `w_organization_social`, `r_organization_social`, `rw_organization_admin` (or `r_organization_admin`), plus `r_basicprofile` for `/me`. `r_ads` is redundant when `rw_ads` is granted; `w_member_social` is only needed if posts are authored as the member.
- Onboarding sequence: (1) `/me` -> person URN; (2) `adAccountUsers?q=authenticatedUser` -> account URNs + roles; (3) `adAccounts` batch/search with `fields=...,referenceInfo` -> name, currency, status, type, test, reference; (4) `organizationAcls?q=roleAssignee&state=APPROVED` -> Pages + roles; (5) `organizations?ids=List(...)` -> Page names; (6) user picks account + Page (pre-select the account's `reference` organization); (7) `insightTags?q=account` + `conversions?q=account`; (8) optional `organizationalEntityCreateShareAuthorizations` check.
- Gate the "publish" capability on ad-account role in {`ACCOUNT_BILLING_ADMIN`, `ACCOUNT_MANAGER`, `CAMPAIGN_MANAGER`} (campaign creation) — `CREATIVE_MANAGER` can only create/edit ads, `VIEWER` nothing — and on account `status == ACTIVE` with `servingStatuses == ["RUNNABLE"]` (a `BILLING_HOLD` means no payment method).
- Store per connection: person URN, token expiry timestamps, ad account ID/URN, name, currency, status, type, test, reference URN, member's account role, chosen organization URN + name + member's Page role, Insight Tag ID, list of conversion IDs/names. Refresh roles/status periodically because they change outside the app.
- Treat all dates as UTC in the form (convert the user's local start/end to epoch ms; day buckets in reports are UTC days).

### Gaps
- The adAccounts schema has no time-zone field and no page states an account time zone; UTC handling is taken from the budget and reporting pages only.
- CONFLICT: Page role naming — Posts/Image/Article pages say `CONTENT_ADMIN`; the Organization Access Control role table says `CONTENT_ADMINISTRATOR`. The ACL finder returns the latter spelling per that table; unverified against a live response.
- CONFLICT: `organizationAcls` samples use both `organization` and `organizationTarget` as the key for the Page URN; parse both.
- The `/me` endpoint itself (path, version, fields, scope `r_basicprofile`) was not read from a primary page in this research; it is only referenced by the account-users and integration-requirements pages.
- Whether a Page must be formally "associated" with the ad account (beyond the member holding a Page role or the `organizationalEntityCreateShareAuthorizations` check returning Approved) is not spelled out in the API docs.
- Exact scope needed for `organizations` batch GET when the member is only `DIRECT_SPONSORED_CONTENT_POSTER` (not ADMINISTRATOR) is not stated; `organizationsLookup` is the documented non-admin fallback.
- `adAccountUsers?q=authenticatedUser` pagination limits are not documented (sample shows `paging.total` only).

## LinkedIn — 2. One-time prerequisites the API cannot do

### Takeaway
Before the first API publish the customer must already have, outside the portal: a LinkedIn Company Page with the connecting member in an ADMINISTRATOR or DIRECT_SPONSORED_CONTENT_POSTER role, an ad account on which the member holds CAMPAIGN_MANAGER or higher, a valid payment method on that ad account (no billing endpoint exists in the Advertising API pages read; missing billing shows up as `BILLING_HOLD`), and — for conversions — the Insight Tag snippet installed on their website. Ad account creation, Insight Tag creation, conversion rules and lead gen forms can be done by API.

### Cited Findings

**Cannot be done (or only partly) through the API**
- Company Page: Sponsored Content needs an organization author — a dark post is created "using an author as an organization urn:li:organization:{id}" — and the caller must hold a Page role (`ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, `CONTENT_ADMIN`) for `w_organization_social` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- Page role assignment: the API only lets a member request `DIRECT_SPONSORED_CONTENT_POSTER` for themselves (`PUT /rest/organizationAcls/...` with `state: REQUESTED`); approving the request / granting roles is not offered by this endpoint — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11)
- Billing: account serving status `BILLING_HOLD` = "The account is on hold with respect to serving, pending completion or correction of billing-related metadata. This usually means supplying current credit-card details"; the adAccounts schema has no payment-method field (only `billingReference` for ENTERPRISE accounts, 202611) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/usecases/foundations/statuses?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- A LinkedIn-hosted billing setup URL (`billingUrl`) is returned only by the separate Boost API's Init call (202611) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11)
- Insight Tag installation: the tag can be created by API, but the advertiser must "Deploy the Insight Tag JavaScript snippet in a common header or footer on the advertiser's site" ("paste at global footer, right above the closing of HTML <body> tag") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Development-tier apps: the ad account ID must be added to the app in the Developer Portal (Products -> "View Ad Accounts" -> "Add Ad Account") before API calls on it work — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/getting-started?view=li-lms-2026-11)
- The developer app itself must be associated with (and verified by) a LinkedIn Company Page — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11)
- Creative review is done by LinkedIn: "The review status can't be set/updated via the API" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Legal/UI duties the portal must implement itself: the targeting discrimination notice and (EU targeting) the political-advertising confirmation text shown "checked by default" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

**Can be done through the API (so not a manual prerequisite)**
- Ad account: `POST https://api.linkedin.com/rest/adAccounts` with `{"currency":"USD","name":"Company A","notifiedOnCampaignOptimization":true,"notifiedOnCreativeApproval":true,"notifiedOnCreativeRejection":true,"notifiedOnEndOfCampaign":true,"reference":"urn:li:organization:2414183","type":"BUSINESS"}`; `name` and `type` Required = True, `type` "must be set to BUSINESS"; `currency` optional (default USD); ID returned in `x-restli-id` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Ad account users: `PUT https://api.linkedin.com/rest/adAccountUsers/(account=urn:li:sponsoredAccount:{id},user=urn:li:person:{id})` with `{"account":"...","role":"VIEWER","user":"..."}` -> 204 (role definitions give user management to `ACCOUNT_MANAGER` and above) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11)
- A default campaign group is created automatically with every ad account — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- Insight Tag creation (`POST /rest/insightTags`), conversion rules (`POST /rest/conversions`) and campaign associations (`PUT /rest/campaignConversions/...`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Lead gen forms (`POST /rest/leadForms`) with `rw_ads` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)
- Test ad account (`"test": true`) needs no billing details and is API-only ("You can't create a test Ad Account in Campaign Manager") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)

**Role prerequisites (who must connect)**
- `rw_ads` works only for ad-account roles `ACCOUNT_BILLING_ADMIN`, `ACCOUNT_MANAGER`, `CAMPAIGN_MANAGER`, `CREATIVE_MANAGER`; `VIEWER` is read-only — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Campaign Manager help states the same from the UI side: to create single image / video ads "you must have super admin, content admin, or Sponsored Content poster access on your ad account's Page and creative manager access or higher on your ad account" (help-center source) — [Source](https://www.linkedin.com/help/lms/answer/a426534)
- Each account has exactly one `ACCOUNT_BILLING_ADMIN`; "Only the billing admin can delete the Ad Accounts" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-account-users?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)

### Inferences
- Onboarding checklist to show the customer: (1) Company Page exists and you are Page super admin or Sponsored Content poster; (2) ad account exists (or let the portal create a BUSINESS account in the right currency — currency cannot be assumed changeable later); (3) you are Campaign Manager or higher on it; (4) a payment method is added in Campaign Manager (verify by reading `servingStatuses` — no `BILLING_HOLD`); (5) Insight Tag installed if conversions are wanted (verify with `insightTagDomains`).
- An account created by API still needs a payment method added in Campaign Manager before anything serves, so API account creation does not remove the manual billing step.
- The portal can deep-link the user to Campaign Manager for billing; no API-documented URL for that was found (the `billingUrl` belongs to the Boost API flow).

### Gaps
- No Advertising API page read says explicitly "payment methods cannot be added via API"; this is concluded from the absence of any billing/payment endpoint or writable field and from the `BILLING_HOLD` description.
- Company Page creation via API: no endpoint for creating an organization/Page was found in the pages read (Organization Lookup is read-only); not explicitly stated as impossible.
- Whether the ad account must be linked to the Page (`reference`) for the Page's dark posts to be sponsored is not stated; `reference` is optional in the schema.
- Whether account `currency` can be changed after creation is not stated in the schema row.
- Business Manager / agency access prerequisites (if the customer's account is managed through LinkedIn Business Manager) are not covered by the pages read.

## LinkedIn — 3. Creation call chain

### Takeaway
Publishing one Sponsored Content ad is a fixed five-to-seven call chain: (optional but effectively required) campaign group -> campaign -> media upload (Images or Videos API) -> dark post (Posts API, `feedDistribution: NONE` + `adContext`) -> creative (`content.reference` = post URN), plus conversion association for WEBSITE_CONVERSION; steps 3-5 can be collapsed with `creatives?action=createInline`. The campaign schema table is the only place with an explicit Required column, and it contradicts its own samples in several places (`politicalIntent`, `associatedEntity`, `runSchedule.start`, `objectiveType` spellings), so those fields should be always sent.

### Cited Findings

**Common headers and conventions**
- Every versioned call uses `Authorization: Bearer {token}`, `Linkedin-Version: {YYYYMM}`, `X-Restli-Protocol-Version: 2.0.0`, and `Content-Type: application/json` on writes (all curl samples on the accounts page) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- "All APIs require the request headers Linkedin-Version: {Version in YYYYMM format} and X-Restli-Protocol-Version: 2.0.0" (stated on the Creatives, Posts, Images and Videos pages) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Batch create needs `X-RestLi-Method: BATCH_CREATE`; partial update needs `X-RestLi-Method: PARTIAL_UPDATE` (campaign page); batch partial update `BATCH_PARTIAL_UPDATE` (campaign-group page) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- URNs placed in URL path/query must be URL-encoded (e.g. `urn%3Ali%3AsponsoredCreative%3A120491345`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Hierarchy limits: account max 5,000 campaigns (any status), max 1,000 concurrent ACTIVE campaigns; campaign max 15 active + 85 inactive creatives (100 total); account max 15,000 creatives; 2,000 campaigns per non-default campaign group — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)

**Step 0 — Campaign group: `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/adCampaignGroups`**
- The campaign-group schema table has NO Required column; requiredness below is only what the field descriptions say — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)

| Field | Type / allowed values | Requiredness as documented |
|---|---|---|
| `account` | `urn:li:sponsoredAccount:{id}`; immutable once set | not stated (present in every sample) |
| `name` | string, max 200 bytes UTF-8 | not stated (present in every sample) |
| `runSchedule.start` | long epoch ms, inclusive | "This field is required." |
| `runSchedule.end` | long epoch ms, exclusive; unset = open-ended | "required if totalBudget is set" |
| `status` | `ACTIVE`, `ARCHIVED`, `CANCELLED` (not settable), `DRAFT`, `PAUSED`, `PENDING_DELETION`, `REMOVED` | not stated; "Campaign groups can be created in ACTIVE or DRAFT state" |
| `totalBudget.amount` / `.currencyCode` | BigDecimal string / must match account currency | not stated (optional by implication) |
| `objectiveType` | `BRAND_AWARENESS`, `ENGAGEMENT`, `JOB_APPLICANTS`, `LEAD_GENERATION`, `WEBSITE_CONVERSIONS`, `WEBSITE_VISIT`, `VIDEO_VIEWS` (spellings exactly as in the table) | "optional and immutable"; campaigns in the group automatically get the same objective |
| `budgetOptimization.bidStrategy` | `MAXIMUM_DELIVERY`, `MANUAL`, `COST_CAP` | not stated (202501+) |
| `budgetOptimization.budgetOptimizationStrategy` | `DYNAMIC` | not stated (202501+) |
| `dailyBudget` | BigDecimal | "optional and mutable"; only if `budgetOptimizationStrategy` is `DYNAMIC` (202504+) |
| `buyingType` | `AUCTION`, `RESERVATION` | "optional and immutable once set" (202608+) |
| `beneficiaryReference`, `billingReference`, `billingParentReference` | URN unions | optional, immutable (202608+; ENTERPRISE-oriented) |
| `id`, `backfilled`, `servingStatuses`, `test`, `allowedCampaignTypes` | read-only | — |

- Example body: `{"account":"urn:li:sponsoredAccount:512352200","name":"CampaignGroup1","runSchedule":{"end":9876543210123,"start":1234567890987},"status":"ACTIVE","totalBudget":{"amount":"60000.00","currencyCode":"USD"}}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- "Whenever an Ad Account is created, a new campaign group is automatically created for it" (read-only `backfilled` flag: "created organically or to backfill existing campaigns") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- Find existing groups: `GET /rest/adAccounts/{id}/adCampaignGroups?q=search&search=(status:(values:List(ACTIVE,DRAFT)))&sortOrder=DESCENDING` (search criteria mandatory; `pageSize` default 100, max 1,000; `pageToken`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- Budgets and dates can exist at account, group and campaign level; "If there's a conflict between levels, the more restrictive values are used for serving" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)

**Step 1 — Campaign: `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/adCampaigns`**
- Field table exactly as in the Campaign Schema "Required" column — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

| Field | Type / allowed values | Required column |
|---|---|---|
| `account` | `urn:li:sponsoredAccount:{id}`; immutable | True |
| `campaignGroup` | `urn:li:sponsoredCampaignGroup:{id}`; "must be specified for campaign creation starting October 30, 2020" | True |
| `name` | string | True |
| `type` | `TEXT_AD`, `SPONSORED_UPDATES`, `SPONSORED_INMAILS`, `DYNAMIC` | True |
| `costType` | `CPM`, `CPC`, `CPV` | True |
| `locale.country` / `locale.language` | uppercase ISO-3166 / lowercase ISO-639; combination must be a supported locale | True / True |
| `dailyBudget.amount` + `.currencyCode` | BigDecimal string; "per day UTC"; currency must match account | "True, unless totalBudget is provided." |
| `totalBudget.amount` + `.currencyCode` | BigDecimal string; "Deprecated for campaigns not using lifetime pacing" | "True, unless dailyBudget is provided." |
| `unitCost.amount` | BigDecimal string, default 0; bid / target cost / cost cap | True |
| `unitCost.currencyCode` | defaults to account currency | False |
| `targetingCriteria` | include/exclude object (section 5) | "True, unless targeting provided." (`targeting` is deprecated) |
| `offsiteDeliveryEnabled` | boolean; "There is no default set" (LinkedIn Audience Network) | True |
| `status` | `ACTIVE`, `PAUSED`, `ARCHIVED`, `COMPLETED`, `CANCELED`, `DRAFT`, `PENDING_DELETION`, `REMOVED` | True |
| `politicalIntent` | `POLITICAL`, `NOT_POLITICAL`, `NOT_DECLARED` | True |
| `associatedEntity` | URN of beneficiary (e.g. `urn:li:organization:{id}`) | "False unless campaign will use Sponsored Content, Dynamic Ads, or Lead Gen Forms" |
| `objectiveType` | table lists `BRAND_AWARENESS`, `ENGAGEMENT`, `JOB_APPLICANTS`, `LEAD_GENERATION`, `WEBSITE_CONVERSIONS`, `WEBSITE_VISITS`, `VIDEO_VIEWS` | False |
| `runSchedule.start` | long epoch ms inclusive; "The start date must be non-null" | False |
| `runSchedule.end` | long epoch ms exclusive; unset = open range | False |
| `optimizationTargetType` | default `NONE`; values below | False |
| `format` | campaignFormat (`STANDARD_UPDATE`, `SINGLE_VIDEO`, `CAROUSEL`, ...) | False |
| `creativeSelection` | `OPTIMIZED` (default), `ROUND_ROBIN` | False |
| `audienceExpansionEnabled` | boolean, default false | False |
| `pacingStrategy` | `LIFETIME`, `ACCELERATED`; "set on creation only"; ignored/cleared if the parent group uses smart budget | False |
| `connectedTelevisionOnly` | boolean, default false | False |
| `offsitePreferences` | `iabCategories{include,exclude}`, `publisherRestrictionFiles{include,exclude}` | False |
| `optimizationPreference` | `frequencyOptimizationPreference{optimizationType: MAX_FREQUENCY, frequency 3-30, timeSpan{duration:7, unit:DAY}}`; BRAND_AWARENESS only | False |
| `test`, `servingStatuses`, `versionTag`, `accountInfo`, `campaignGroupInfo`, `associatedEntityInfo` | read-only | False |

- Example body (docs' Sponsored Content sample): `{"account":"urn:li:sponsoredAccount:518121035","campaignGroup":"urn:li:sponsoredCampaignGroup:635137195","audienceExpansionEnabled":false,"costType":"CPC","connectedTelevisionOnly":false,"creativeSelection":"OPTIMIZED","dailyBudget":{"amount":"18","currencyCode":"USD"},"locale":{"country":"US","language":"en"},"name":"Campaign Sponsored update B","offsiteDeliveryEnabled":false,"runSchedule":{"end":9876543210123,"start":1234567890987},"targetingCriteria":{"include":{"and":[{"or":{"urn:li:adTargetingFacet:locations":["urn:li:geo:103644278"]}}]}},"type":"SPONSORED_UPDATES","unitCost":{"amount":"15","currencyCode":"USD"},"status":"ACTIVE"}`; success = `201 Created` with the ID in the `x-restli-id` response header — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- EU consent duty: apps must show the text "I confirm this is not political advertising. None of my ads qualify as political advertising under the law of the targeted countries, including EU law for ads targeted to the EU. ..." "clearly presented and checked by default" in the creation flow when targeting the EU, and pass the result in `politicalIntent` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- From 15 Dec 2026 EU-targeted campaigns created without a political intent declaration are rejected with a 400 (known) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11)
- Targeting discrimination notice text must be displayed in the UI: "LinkedIn tools may not be used to discriminate based on personal characteristics such as gender, age, race, or ethnicity. Learn more." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Format rules: creatives must match the campaign's ad format; "If no Ad format is set, it's set by the first creative created under that campaign"; "Dynamic, Carousel, and Video Ad Campaigns must have their format set during creation" (so `format: "SINGLE_VIDEO"` is effectively required for a video campaign) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `campaign.format` enum: `CAROUSEL`, `FOLLOW_COMPANY`, `JOBS`, `SINGLE_VIDEO`, `SPONSORED_INMAIL`, `SPONSORED_MESSAGE`, `SPONSORED_UPDATE_EVENT`, `SPOTLIGHT`, `STANDARD_UPDATE` ("single image or article"), `TEXT_AD`, `UNSUPPORTED` (do not send) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/campaign-formats?view=li-lms-2026-11)
- "The default objective type for Sponsored Updates is WEBSITE_VISIT" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Supported `locale` values (language_COUNTRY): en_US, ar_AE, zh_CN, zh_TW, cs_CZ, da_DK, in_ID, ms_MY, nl_NL, fr_FR, fi_FI, de_DE, it_IT, ja_JP, ko_KR, no_NO, pl_PL, pt_BR, ro_RO, ru_RU, es_ES, sv_SE, th_TH, tl_PH, tr_TR — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/reference-tables/language-codes?view=li-lms-2026-11)

**Step 1b — Valid objective / optimizationTargetType / costType / format combinations**
- `optimizationTargetType` families: manual bidding = `NONE`, `ENHANCED_CONVERSION`; auto-bidding = `MAX_IMPRESSION`, `MAX_CLICK`, `MAX_CONVERSION`, `MAX_VIDEO_VIEW`, `MAX_LEAD`, `MAX_QUALIFIED_LEAD` (202602+), `MAX_REACH`; target cost = `TARGET_COST_PER_CLICK` (CPC), `TARGET_COST_PER_IMPRESSION` (CPM), `TARGET_COST_PER_VIDEO_VIEW` (CPV); cost cap (costType always CPM) = `CAP_COST_AND_MAXIMIZE_CLICKS`, `CAP_COST_AND_MAXIMIZE_IMPRESSIONS`, `CAP_COST_AND_MAXIMIZE_VIDEO_VIEWS`, `CAP_COST_AND_MAXIMIZE_LEADS` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- For manual / target cost / cost cap bidding "if unitCost is 0, the campaign does not deliver"; for auto-bidding `unitCost` defaults to 0 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Allowed `optimizationTargetType` per objective — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11)

| objectiveType | Allowed optimizationTargetType |
|---|---|
| `WEBSITE_VISIT` | `NONE`, `MAX_CLICK`, `ENHANCED_CONVERSION`, `TARGET_COST_PER_CLICK`, `CAP_COST_AND_MAXIMIZE_CLICKS` |
| `WEBSITE_CONVERSION` | `NONE`, `ENHANCED_CONVERSION`, `MAX_CONVERSION` |
| `BRAND_AWARENESS` | `NONE`, `MAX_IMPRESSION`, `TARGET_COST_PER_IMPRESSION`, `CAP_COST_AND_MAXIMIZE_IMPRESSIONS` |
| `VIDEO_VIEW` | `NONE`, `MAX_VIDEO_VIEW`, `TARGET_COST_PER_VIDEO_VIEW`, `CAP_COST_AND_MAXIMIZE_VIDEO_VIEWS` |
| `ENGAGEMENT` | `NONE`, `ENHANCED_CONVERSION`, `MAX_CLICK`, `TARGET_COST_PER_CLICK`, `CAP_COST_AND_MAXIMIZE_CLICKS` |
| `LEAD_GENERATION` | `NONE`, `ENHANCED_CONVERSION`, `MAX_LEAD`, `MAX_QUALIFIED_LEAD` (202602+) |
| `JOB_APPLICANT`, `TALENT_LEAD` | `NONE`, `MAX_CLICK` |
| `WEBSITE_TRAFFIC`, `CREATIVE_ENGAGEMENT` | legacy, "to be deprecated" |

- Objective -> format -> optimization -> costType mapping (Campaign Objective API Mapping) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11)

| objectiveType | campaign.format (Sponsored Content) | optimization goal -> optimizationTargetType | costType |
|---|---|---|---|
| `WEBSITE_VISIT` | `STANDARD_UPDATE`, `CAROUSEL`, `SINGLE_VIDEO`, `SPONSORED_UPDATE_EVENT` | landing page clicks -> `MAX_CLICK` (max delivery / target / manual) ; impressions -> None | "CPM if MAX CLICK", else CPC; impressions = CPM |
| `WEBSITE_CONVERSION` | `STANDARD_UPDATE`, `CAROUSEL`, `SINGLE_VIDEO` | website conversions -> `MAX_CONVERSION`, `ENHANCED_CONVERSION`; landing page clicks -> None; impressions -> None | "CPM if MAX_CONVERSION", else CPC; clicks = CPC; impressions = CPM |
| `BRAND_AWARENESS` | `STANDARD_UPDATE`, `SINGLE_VIDEO`, `SPONSORED_UPDATE_EVENT`, `CAROUSEL` | reach -> `MAX_REACH`; impressions -> `MAX_IMPRESSIONS` (sic), `TARGET_COST_PER_IMPRESSION`, None | CPM |
| `VIDEO_VIEW` | `SINGLE_VIDEO` | video views -> (column shows None); impressions -> None | "CPV (if MAX_VIDEO_VIEW)"; impressions = CPM |
| `ENGAGEMENT` | `STANDARD_UPDATE`, `CAROUSEL`, `SINGLE_VIDEO`, `SPONSORED_UPDATE_EVENT` | engagement clicks -> `MAX_CLICK`, `TARGET_COST_PER_CLICK`, `ENHANCED_CONVERSION`; impressions -> None | "CPM if MAX CLICK", else CPC; impressions = CPM |
| `LEAD_GENERATION` | format column lists `LEAD_GENERATION_FORM_SPONSORED_CONTENT`, `LEAD_GENERATION_FORM_CAROUSEL_SPONSORED_CONTENT`, `VIDEO_LEAD_GENERATION_FORM_SPONSORED_CONTENT`, `LEAD_GENERATION_FORM_SPONSORED_INMAIL` (not `campaign.format` enum values; creativeType "{varies}") | leads ("SU formats ONLY") -> `MAX_LEAD`, `MAX_QUALIFIED_LEAD`, `ENHANCED_CONVERSION`; clicks -> None; impressions -> None | "CPM if MAX_LEAD or MAX_QUALIFIED_LEAD", else CPC; impressions = CPM |

- API-side validation table ("Validations Based on Objective Type"): for Website Visit, Website Conversion, Brand Awareness, Engagement with `STANDARD_UPDATE` or `SINGLE_VIDEO`: Audience Expansion optional, LinkedIn Audience Network optional; conversion tracking is `REQUIRED` for Website Conversion with `SINGLE_VIDEO`/`CAROUSEL`/`TEXT`/`SPOTLIGHT`/`SPONSORED_INMAIL`/`SPONSORED_MESSAGE` but listed as "optional" for Website Conversion with `STANDARD_UPDATE`; Video View only allows `SINGLE_VIDEO`; Lead Generation allows `STANDARD_UPDATE` (LAN optional) and `SINGLE_VIDEO`/`CAROUSEL` (LAN disallowed) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- LinkedIn Audience Network page: "Only SPONSORED_UPDATES campaigns with CPC bidding can serve Sponsored Content beyond the LinkedIn feed. CPM bidding is not supported." and "When you create a campaign, offsiteDeliveryEnabled is set to false by default" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/linkedin-audience-network?view=li-lms-2026-11)
- "Campaigns optimizing for MAX_CONVERSION must have a conversion associated with it to be activated. Campaigns of this type should be created and then associated with a conversion before activating." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

**Step 2a — Image upload (Images API)**
- `POST https://api.linkedin.com/rest/images?action=initializeUpload` body `{"initializeUploadRequest":{"owner":"urn:li:organization:5583111"}}`; `initializeUploadRequest.owner` Required = Yes ("Can be a person ... or organization ... URN"); `initializeUploadRequest.mediaLibraryMetadata{associatedAccount (Yes), assetName (Yes), mediaLibraryStatus (No)}` Required = No (registers the asset in the ad account media library) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- Response: `{"value":{"uploadUrlExpiresAt":1650567510704,"uploadUrl":"https://www.linkedin.com/dms-uploads/.../uploaded-image/0?...","image":"urn:li:image:C4E10AQFoyyAjHPMQuQ"}}`; the `image` URN is what goes into the post — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- "SYNCHRONOUS_UPLOAD is not supported in Images API" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- Upload step (older source — the Images page defers to the legacy Vector Assets page): "Use a PUT method to upload the image. The upload call requires a valid OAuth token in the 'Authorization' header. This is different than the upload video call which doesn't accept an OAuth token."; sample `curl -i --upload-file ~/Desktop/Myimage.jpg -H 'Authorization: Bearer Redacted' "{uploadUrl}"`; sample response `HTTP/2 201` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-11)
- Poll `GET https://api.linkedin.com/rest/images/{imageUrn}`; `status` in `WAITING_UPLOAD`, `PROCESSING`, `PROCESSING_FAILED`, `AVAILABLE` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- Permission: "For images with company URN owners, the caller must have ADMIN or DSC permissions for the company page"; scopes accepted for `rest/images`: `rw_ads`, `w_member_social`, `w_organization_social`, `w_power_creators` (a token with only `w_member_social` cannot GET) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- An uploaded image can be reused across formats (single image, carousel, spotlight) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)

**Step 2b — Video upload (Videos API)**
- `POST https://api.linkedin.com/rest/videos?action=initializeUpload` body `{"initializeUploadRequest":{"owner":"urn:li:organization:2414183","fileSizeBytes":1055736,"uploadCaptions":false,"uploadThumbnail":false}}`. Required column: `owner` Yes, `fileSizeBytes` Yes ("Maximum allowed Videos size is 5GB"); `uploadCaptions` (default false), `uploadThumbnail` (default false), `mediaLibraryMetadata`, `templateName`, `linkbackContext` No — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Response `value`: `video` (URN), `uploadInstructions[]{firstByte,lastByte,uploadUrl}` (never empty; first range 0-4194303), `uploadToken`, `uploadUrlsExpireAt` ("Typically URLs expire 30 days"), plus `captionsUploadUrl` / `thumbnailUploadUrl` when requested — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Upload: split the file into 4 MB parts ("split -b 4194303") and PUT each part to its `uploadUrl` with `Content-Type: application/octet-stream` (`curl -v -H "Content-Type:application/octet-stream" --upload-file sample.mp4 "{uploadUrl}"`); save the `etag` response header of every part — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Finalize: `POST https://api.linkedin.com/rest/videos?action=finalizeUpload` body `{"finalizeUploadRequest":{"video":"urn:li:video:C5505AQHErI8lGthkfA","uploadToken":"","uploadedPartIds":["{etag1}","{etag2}"]}}` (part IDs in the same order as the instructions); returns 200 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Poll `GET https://api.linkedin.com/rest/videos/{encoded videoUrn}`; `status` in `WAITING_UPLOAD`, `PROCESSING`, `PROCESSING_FAILED` (then `processingFailureReason`), `AVAILABLE`; response also has `duration` (ms), `aspectRatioWidth/Height`, `thumbnail`, `downloadUrl` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- If `uploadCaptions`/`uploadThumbnail` is true "for an Ads Video", caption/thumbnail processing must succeed for the video to be servable; captions: one file, English only, SRT via multipart form; thumbnail via PUT with header `media-type-family:STILLIMAGE` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Permission: "For videos with company URN owners, the caller needs to have ADMIN or DSC permissions for the company page" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)

**Step 3 — Dark post / Direct Sponsored Content: `POST https://api.linkedin.com/rest/posts`**
- Dark post recipe: "Create a dark post using an author as an organization urn:li:organization:{id}, visibility as PUBLIC, feedDistribution as NONE, and setting details of the adContext type" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- Post field table (Required column of the Post Schema) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11)

| Field | Values | Required column |
|---|---|---|
| `author` | Person or Organization URN | "create-only required" |
| `commentary` | little text format (intro text) | required |
| `visibility` | `CONNECTIONS`, `PUBLIC`, `LOGGED_IN`, `CONTAINER` | required |
| `distribution` | `feedDistribution` (`NONE` = not distributed via feed, `MAIN_FEED`), `targetEntities` (optional), `thirdPartyDistributionChannels` (optional) | "create-only required" |
| `lifecycleState` | "PUBLISHED is the only accepted field during creation" (responses also `DRAFT`, `PUBLISH_REQUESTED`, `PUBLISH_FAILED`) | required |
| `isReshareDisabledByAuthor` | boolean, default false | optional |
| `content` | one of `media` {`id` image/video URN, `title`, `altText`}, `article` {`source`, `title`, `description`, `thumbnail`, `thumbnailAltText`}, `carousel`, `reference`, (`poll`, `multiImage`, `celebration` are organic-only) | optional |
| `contentLandingPage` | URL opened when the member clicks the content | "Required if the campaign creative has the WEBSITE_VISIT objective - otherwise optional" |
| `contentCallToActionLabel` | `APPLY`, `DOWNLOAD`, `VIEW_QUOTE`, `LEARN_MORE`, `SIGN_UP`, `SUBSCRIBE`, `REGISTER`, `JOIN`, `ATTEND`, `REQUEST_DEMO`, `SEE_MORE`, `BUY_NOW` (202504+), `SHOP_NOW` (202504+) | optional |
| `adContext.dscAdAccount` | `urn:li:sponsoredAccount:{id}` | "required when isDsc is true, optional otherwise" (described as read-only) |
| `adContext.dscStatus` | `ACTIVE`, `ARCHIVED` ("Archiving currently can't be undone") | "required when isDsc is true; optional otherwise" |
| `adContext.dscAdType` | `VIDEO`, `STANDARD`, `CAROUSEL`, `JOB_POSTING`, `NATIVE_DOCUMENT`, `EVENT` | read-only; "required when isDsc is true, optional otherwise" |
| `adContext.dscName` | plain-text name | Optional |
| `adContext.isDsc` | boolean | read-only, optional |

- Article content fields: `source` required ("maps to 'Destination URL' field in Campaign Manager UI"), `title` required (< 400 characters), `description` optional (< 4,086), `thumbnail` optional (ImageUrn), `thumbnailAltText` optional (< 4,086); "Posts API does not support URL scraping" so title/thumbnail must be supplied — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/article-ads-integrations?view=li-lms-2026-11)
- `contentLandingPage` "is ignored in Campaign Manager UI for article ads and doesn't map to Destination URL field" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11)
- Single-image dark post example: `{"adContext":{"dscAdAccount":"urn:li:sponsoredAccount:508915158","dscStatus":"ACTIVE"},"author":"urn:li:organization:5515715","commentary":"Sample Image Post","visibility":"PUBLIC","distribution":{"feedDistribution":"NONE","thirdPartyDistributionChannels":[]},"content":{"media":{"title":"title of the image","id":"urn:li:image:C5F10AQGKQg_6y2a4sQ"}},"lifecycleState":"PUBLISHED","isReshareDisabledByAuthor":true}` -> `201 Created`, post URN in `x-restli-id` (`urn:li:share:{id}` or `urn:li:ugcPost:{id}`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11)
- Video dark post example is identical with `"content":{"media":{"title":"title of the video","id":"urn:li:video:C5F10AQGKQg_6y2a4sQ"}}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/create-and-manage-video?view=li-lms-2026-11)
- Posting as an organization needs `w_organization_social` and one of the page roles `ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, `CONTENT_ADMIN` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- A published dark post is viewable by an authorized member at `https://www.linkedin.com/feed/update/urn:li:ugcPost:<id>/` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)

**Step 4 — Creative: `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/creatives`**
- Creative field table (Required column) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)

| Field | Values | Required column |
|---|---|---|
| `campaign` | `urn:li:sponsoredCampaign:{id}` | Yes |
| `content` | `{"reference": "urn:li:share:{id}" or "urn:li:ugcPost:{id}"}` (also adInMailContent, eventAd, etc.) | No |
| `intendedStatus` | `ACTIVE`, `PAUSED`, `DRAFT`, `ARCHIVED`, `CANCELED`, `PENDING_DELETION`, `REMOVED` | No |
| `name` | string | No |
| `inlineContent` | Post object | "Required if action is createInline" |
| `leadgenCallToAction` | `{destination: AdFormUrn (Yes), label: CallToActionLabel (Yes)}` | "Required if campaign objective is LEAD_GENERATION" |
| `account`, `id`, `isServing`, `review`, `servingHoldReasons`, `createdAt/By`, `lastModifiedAt/By`, `metadata` | read-only | No |

- Reference-style body (from the batch-create sample): `{"content":{"reference":"urn:li:share:6778045555198214144"},"campaign":"urn:li:sponsoredCampaign:360035215","intendedStatus":"DRAFT"}`; success `201 Created`, creative URN in `x-restli-id` (e.g. `urn:li:sponsoredCreative:120491345`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Inline alternative (one call creates dark post + creative): `POST /rest/adAccounts/{adAccountId}/creatives?action=createInline` body `{"creative":{"inlineContent":{"post":{"adContext":{"dscAdAccount":"urn:li:sponsoredAccount:506213394","dscStatus":"ACTIVE"},"author":"urn:li:organization:3798009","commentary":"commentary about the post","visibility":"PUBLIC","lifecycleState":"PUBLISHED","isReshareDisabledByAuthor":false,"contentCallToActionLabel":"DOWNLOAD","contentLandingPage":"https://google.com","content":{"media":{"title":"Title of the video","id":"urn:li:video:C4D10AQEjgImrrO30gQ"}}}},"campaign":"urn:li:sponsoredCampaign:175127926","intendedStatus":"ACTIVE"}}` (docs' "campaign objective type website visit" sample; note the inline post has no `distribution`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- From 202410 the creative `name` overrides legacy `adContext.dscName` in Campaign Manager — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Image-ad and video-ad guides confirm both paths: (campaign -> post with image/video URN -> creative) or (campaign -> creative with `inlineContent`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/create-and-manage-video?view=li-lms-2026-11)

**Step 5 — Conversion association (WEBSITE_CONVERSION, or any campaign that should report conversions)**
- Create rule: `POST https://api.linkedin.com/rest/conversions` e.g. `{"postClickAttributionWindowSize":7,"viewThroughAttributionWindowSize":1,"type":"OTHER","name":"test","attributionType":"LAST_TOUCH_BY_CAMPAIGN","account":"urn:li:sponsoredAccount:519072844","urlMatchRuleExpression":[[{"matchType":"STARTS_WITH","matchValue":"www.example.com/category"}]]}`; optional `?autoAssociationType=ALL_CAMPAIGNS|OBJECTIVE_BASED` (`ALL_CAMPAIGNS` associates up to 200 campaigns in the account) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Associate: `PUT https://api.linkedin.com/rest/campaignConversions/(campaign:urn%3Ali%3AsponsoredCampaign%3A{id},conversion:urn%3Alla%3AllaPartnerConversion%3A{id})` body `{"campaign":"urn:li:sponsoredCampaign:337643194","conversion":"urn:lla:llaPartnerConversion:70203"}` -> 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)

**Variations by objective**
- `VIDEO_VIEW`: only `format: "SINGLE_VIDEO"`; docs sample uses `"costType":"CPV","objectiveType":"VIDEO_VIEW","format":"SINGLE_VIDEO","type":"SPONSORED_UPDATES"` with daily budget and `unitCost`; creative must reference a video post (`SPONSORED_VIDEO_NON_VIDEO_REFERENCE` error otherwise) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- `BRAND_AWARENESS`: costType CPM; optimization `MAX_REACH`/`MAX_IMPRESSION`/`TARGET_COST_PER_IMPRESSION`/None; optional frequency cap (`optimizationPreference`, 3-30 per 7 days) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/campaign-objectives?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `ENGAGEMENT`: same Sponsored Content formats; allowed optimization `NONE`, `ENHANCED_CONVERSION`, `MAX_CLICK`, `TARGET_COST_PER_CLICK`, `CAP_COST_AND_MAXIMIZE_CLICKS` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11)
- For awareness/video/engagement the post's `contentLandingPage` is only documented as required for WEBSITE_VISIT ("otherwise optional") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11)
- `LEAD_GENERATION` campaign: "set the objectiveType to LEAD_GENERATION. You cannot set offsiteDeliveryEnabled to True when using Lead Gen" (docs sample: `costType: CPM`, `type: SPONSORED_UPDATES`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Lead gen form CAN be created via API: `POST https://api.linkedin.com/rest/leadForms` with `owner` (`{"sponsoredAccount":"urn:li:sponsoredAccount:{id}"}` or organization), `creationLocale`, `name`, `content` (`headline`, `questions[]` >= 1, `legalInfo`; `description`, `postSubmissionInfo` optional), `hiddenFields`, sample sets `"state":"DRAFT"`; 201 + form ID in `x-restli-id` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)
- Lead form "Required in Write" = Yes for `creationLocale`, `owner`, `name`, `content`, `hiddenFields`; within content: `headline`, `questions`, `legalInfo` Yes; `description`, `postSubmissionInfo` No; `legalInfo.privacyPolicyUrl` optional, `legalDisclaimer` optional (1-2,000 chars) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11)
- `rw_ads` (Advertising API) "Can manage and read ad forms. Cannot retrieve leads through leadFormResponses"; reading leads needs `r_marketing_leadgen_automation` from the separate Lead Sync API program — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)
- The form attaches at the CREATIVE, not the post: `leadgenCallToAction: {destination: AdFormUrn, label}`; `destination` "can only be modified when the creative is in DRAFT status"; labels `APPLY`, `DOWNLOAD`, `VIEW_QUOTE`, `LEARN_MORE`, `SIGN_UP`, `SUBSCRIBE`, `REGISTER`, `REQUEST_DEMO`, `JOIN`, `ATTEND`, `UNLOCK_FULL_DOCUMENT`, `SHOP_NOW`, `BUY_NOW`, `SEE_MORE`; missing CTA -> 400 `CTA_REQUIRED_FOR_LEAD_GEN` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- "non-English forms can only be used for campaigns targeting that language. English forms can be used with any campaign" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)

### Inferences
- Safe canonical campaign payload for the portal: always send `account`, `campaignGroup`, `name`, `type: "SPONSORED_UPDATES"`, `objectiveType`, `format` (`STANDARD_UPDATE` for image, `SINGLE_VIDEO` for video), `costType`, `optimizationTargetType`, `unitCost` (when bidding is manual/target/cap), `dailyBudget`, `runSchedule.start/end`, `locale`, `targetingCriteria`, `offsiteDeliveryEnabled`, `audienceExpansionEnabled`, `politicalIntent`, `associatedEntity` (the Page's organization URN), `status`. This is the union of the Required column and the fields every relevant sample sets.
- Simplest valid defaults by objective: WEBSITE_VISIT -> `optimizationTargetType: MAX_CLICK`, `costType: CPM` (auto-bid, no bid input) or `NONE` + `CPC` + `unitCost` (manual); WEBSITE_CONVERSION -> `MAX_CONVERSION` + `CPM` (needs a conversion associated before activation); VIDEO_VIEW -> `MAX_VIDEO_VIEW` + `CPV`; BRAND_AWARENESS -> `MAX_IMPRESSION` + `CPM`.
- Use `objectiveType` spellings from the samples and the type-combination page (`WEBSITE_VISIT`, `WEBSITE_CONVERSION`, `VIDEO_VIEW`), not the plural forms in the schema-table cell.
- For a single-image ad with a headline, destination URL and CTA there are two documented shapes: `content.media` (image URN + `title`) + `contentLandingPage` + `contentCallToActionLabel`, or `content.article` (`source` = destination URL, `title` = headline, `thumbnail` = image URN). The article shape maps cleanly to Campaign Manager's Destination URL field.
- Create the creative only after the image/video status is `AVAILABLE`; otherwise the creative sits in `PROCESSING` hold.
- Prefer the two-step post + creative path when the post URN must be stored for later edits; prefer `createInline` to save a call.

### Gaps
- CONFLICT: the campaign schema marks `politicalIntent` Required = True, but no create sample on the same page includes it; whether omission is rejected for non-EU targeting is not stated (only the EU 400 from 15 Dec 2026 is).
- CONFLICT: `associatedEntity` is "False unless campaign will use Sponsored Content ...", yet the Sponsored Content create samples omit it; behaviour when omitted is not documented.
- CONFLICT: `runSchedule.start` is Required = False but "must be non-null"; all samples send it.
- CONFLICT: `objectiveType` enum spellings differ between the campaign schema table (`WEBSITE_VISITS`, `WEBSITE_CONVERSIONS`, `VIDEO_VIEWS`, `JOB_APPLICANTS`), the campaign-group table (`WEBSITE_VISIT` but `WEBSITE_CONVERSIONS`) and samples / type-combination page (`WEBSITE_VISIT`, `WEBSITE_CONVERSION`, `VIDEO_VIEW`, `JOB_APPLICANT`). `objectiveType` is also marked Required = False although a Sponsored Updates default (`WEBSITE_VISIT`) is implied.
- CONFLICT: the "Build an Ad Campaign" guide says "Creating Campaign Groups is optional. Campaigns can still be created on their own without an associated Campaign Group" while the campaign schema says `campaignGroup` is required since 30 Oct 2020 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/getting-started?view=li-lms-2026-11) vs [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11). Treat it as required.
- CONFLICT: objective mapping page writes `MAX_IMPRESSIONS` and shows "None" for VIDEO_VIEW optimization while the campaign page defines `MAX_IMPRESSION` and `MAX_VIDEO_VIEW`.
- CONFLICT: Website Conversion + `STANDARD_UPDATE` lists conversion tracking as "optional" while the same objective requires it for `SINGLE_VIDEO`; and `MAX_CONVERSION` always needs an associated conversion before activation.
- CONFLICT: `offsiteDeliveryEnabled` is Required = True with "There is no default set" on the campaign schema, but the Audience Network page says it "is set to false by default"; that page also says only CPC bidding can serve off-network while the validation tables list LAN as optional for CPM auto-bid configurations. Always send the field explicitly (false is the safe value).
- Campaign-group fields have no Required column; `account`, `name`, `status` requiredness on create is not stated.
- Not documented: which post field renders as the HEADLINE of a single-image ad (`content.media.title` is only described as "The media title"); the article-ads page even shows an inline sample with a legacy `variables.data["com.linkedin.ads.SponsoredImageCreativeVariables"]` block (`clickUri`, `headline`, `description`, `callToAction`) that appears nowhere in the creative schema.
- `adContext.dscAdAccount`/`dscAdType` are labelled read-only yet `dscAdAccount` is sent in every dark-post sample; `dscAdType` is never sent in samples (appears to be derived).
- Image binary upload for the Images API is only documented by reference to the legacy Vector Assets page (PUT + Bearer token); video part size is given both as `split -b 4194303` and as byte range 0-4194303 (4,194,304 bytes) — follow the returned `firstByte`/`lastByte`.
- No single-create sample for a reference-style creative exists on the creatives page (only batch-create and EventAd samples); the single POST shape is inferred from those.

## LinkedIn — 4. Creative constraints the form must validate

### Takeaway
The API reference only publishes hard technical limits for the media assets (image < 36,152,320 pixels in JPG/PNG/GIF; video 3 s - 30 min, 75 KB - 500 MB, MP4) and enumerates the CTA labels; all copy-length limits (intro text 150 recommended / 3,000 max, headline 70 / 200, description 100 / 300, ad name 255, destination URL 2,000) and aspect-ratio/pixel ranges come from the LinkedIn Marketing Solutions help-center ad specifications. A single-image creative must have exactly one image, and a video creative must sit in a `SINGLE_VIDEO` campaign.

### Cited Findings

**Single image ad**
- Images API limits: "Images with less than 36,152,320 pixels"; "JPG, GIF, and PNG formats"; "GIF format supports up to 250 frames"; `altText` max 4,086 characters (recommended < 120) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11)
- Help-center spec (help-center source): file type JPG, PNG or GIF (animated GIF <= 250 frames); file size 5 MB; image size up to 7680 x 4320 pixels; "Images less than 401 pixels wide display as a thumbnail image" — [Source](https://www.linkedin.com/help/lms/answer/a426534)
- Aspect ratios and dimensions (help-center source) — [Source](https://www.linkedin.com/help/lms/answer/a426534)

| Aspect ratio | Recommended | Minimum | Maximum |
|---|---|---|---|
| Horizontal 1.91:1 | 1200 x 628 px | 640 x 360 px | 7680 x 4320 px |
| Square 1:1 | 1200 x 1200 px | 360 x 360 px | 4320 x 4320 px |
| Vertical 4:5 | 720 x 900 px | 360 x 640 px | 2430 x 4320 px |

- Vertical images "will only serve on mobile devices" (help-center source) — [Source](https://www.linkedin.com/help/lms/answer/a426534)
- Text fields for single image ads (help-center source) — [Source](https://www.linkedin.com/help/lms/answer/a426534)

| Ad field | Limit as documented | Optional? (per help page) |
|---|---|---|
| Name this ad | up to 255 characters | optional |
| Introductory text | "up to 150 characters ... to avoid truncation (3,000 character maximum)"; up to 10 emojis; URLs longer than 23 characters are converted to a short link | not marked optional |
| Destination URL | must have `http://` or `https://` prefix; up to 2,000 characters; avoid `< > # % { } [ ]` and quotation marks in query strings | depends on objective (URL or Lead Gen Form) |
| Headline | "up to 70 characters to avoid truncation (200 character maximum)" | not marked optional |
| Description | "100 characters to avoid truncation (300 character maximum)"; shown only when the image is < 200 px wide or on LinkedIn Audience Network | not marked optional |
| Call-to-action | choose from available CTAs | optional |
| Image alt text | free text | optional |

- "Image UGCs should have exactly one image to be sponsor[ed]" (400 `UGC_EXCEEDING_IMAGE_LIMIT`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Article-style post fields (API): `content.article.title` required, < 400 characters; `description` optional, < 4,086 characters; `thumbnailAltText` < 4,086 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/article-ads-integrations?view=li-lms-2026-11)

**Video ad**
- Videos API: "Length: Three seconds to 30 minutes. File size: Between 75kb and 500MB. File format: MP4." (non-CTV); `initializeUpload.fileSizeBytes` "Maximum allowed Videos size is 5GB"; captions: one file, English only (SRT); thumbnail optional — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Help-center spec (help-center source): length 3 s - 30 min (15-30 s recommended); file size 75 KB - 500 MB; MP4; codec H.264 or VP8; frame rate "Less than 30 FPS"; audio AAC or MPEG4, less than 64 kHz; captions SRT only; thumbnail JPG or PNG, max 2 MB, same aspect ratio/resolution as the video — [Source](https://www.linkedin.com/help/lms/answer/a424737)
- Video pixel / aspect ranges (help-center source) — [Source](https://www.linkedin.com/help/lms/answer/a424737)

| Aspect ratio | Recommended | Minimum | Maximum |
|---|---|---|---|
| Horizontal 16:9 | 1920 x 1080 or 1200 x 675 px | 640 x 360 px | 1920 x 1080 px |
| Square 1:1 | — | 360 x 360 px | 1920 x 1920 px |
| Vertical 4:5 (recommended ratio) | 720 x 900 px | 360 x 450 px | 1080 x 1350 px |
| Vertical 9:16 | 720 x 1280 px | 360 x 640 px | 1080 x 1920 px |

- Video ad text (help-center source): ad name up to 255 (optional); introductory text 150 recommended / 3,000 max (marked optional); video headline 70 recommended / 200 max; destination URL `http(s)://`, up to 2,000 characters; CTA from the available list; "Video ads must contain a video file uploaded directly to LinkedIn, not a link to a third-party site"; max 25 video uploads per 24 hours in Campaign Manager; Apple ProRes not supported — [Source](https://www.linkedin.com/help/lms/answer/a424737)
- API-side video validation errors (400): `VIDEO_LENGTH_TOO_LONG`, `VIDEO_LENGTH_TOO_SHORT`, `VIDEO_UNSUPPORTED_ASPECT` ("between {minRatio} and {maxRatio}"), `VIDEO_UNSUPPORTED_WIDTH`, `SPONSORED_VIDEO_NON_SHAREABLE_CONTENT`; campaign format must match the media (`REFERENCE_MEDIA_CATEGORY_AND_CAMPAIGN_FORMAT_MISMATCH`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Video campaigns must set `format: "SINGLE_VIDEO"` at creation — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

**Both formats**
- CTA labels accepted on the post (`contentCallToActionLabel`): `APPLY`, `DOWNLOAD`, `VIEW_QUOTE`, `LEARN_MORE`, `SIGN_UP`, `SUBSCRIBE`, `REGISTER`, `JOIN`, `ATTEND`, `REQUEST_DEMO`, `SEE_MORE`, `BUY_NOW`, `SHOP_NOW` (last two from 202504); the field is optional ("If empty, then there's no call to action") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11)
- Lead-gen CTA labels (`leadgenCallToAction.label`): the same 13 values plus `UNLOCK_FULL_DOCUMENT` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Landing URL: `contentLandingPage` "Required if the campaign creative has the WEBSITE_VISIT objective - otherwise optional"; a creative without URL under a website objective is rejected in review with `MISSING_URL_FOR_WEBSITE_OBJECTIVE` ("when your campaign objective is website visits or website conversion") or refused with 400 `CREATIVE_CONTENT_NOT_ASSOCIATED_WITH_LANDING_PAGE_URL` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- API error `INVALID_HREF`: "Click Uri {value} is invalid as it should be 500 characters or less and formatted with preceding http or https" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- `commentary` is "little text format": reserved characters `| { } @ [ ] ( ) < > # \ * _ ~` must be backslash-escaped to be treated as plain text — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11)
- Dark post settings that are validated: `visibility` must be `PUBLIC` and `feedDistribution` `NONE` for DSC (`UGC_INVALID_VISIBILITY_SETTING`, `UGC_INVALID_FEED_DISTRIBUTION`, `DIRECT_SPONSORED_CONTENT_MISMATCH`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Language consistency is a review criterion: rejection reason `NON_MATCHING_LANGUAGES`; "non-standard text" (more than four emojis, symbols, repeated characters) may be rejected (help-center source) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11) [Source](https://www.linkedin.com/help/lms/answer/a424737)
- Lead Gen Form limits (help-center source): headline up to 60 characters; details up to 160; up to 12 fields in total, of which up to 3 custom questions (100 characters each); privacy policy URL must start with `http://` or `https://`; privacy policy text up to 2,000 characters; up to 5 disclosure checkboxes (500 characters each); thank-you message up to 300; landing page URL up to 2,000; up to 20 hidden fields — [Source](https://www.linkedin.com/help/lms/answer/a423364)
- Lead form API-side limits: `legalDisclaimer` 1 to 2,000 characters; custom multiple-choice questions 2-15 options; text answers 1-300 characters — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)

### Inferences
- Form validation set (hard limits): intro text <= 3,000 (warn > 150); headline <= 200 (warn > 70); description <= 300 (warn > 100); ad name <= 255; destination URL must start with http/https and be <= 500 characters to satisfy the API's `INVALID_HREF` rule (the 2,000 limit is the Campaign Manager figure); CTA from the 13-value enum; image JPG/PNG/GIF <= 5 MB, within the min/max pixel table and < 36,152,320 total pixels; video MP4 75 KB - 500 MB, 3 s - 30 min, aspect ratio between 9:16 and 16:9, width 360-1920.
- Escape little-text reserved characters in the intro text before sending (`commentary`), otherwise `#`, `@`, `(`, `[` etc. are parsed as hashtags/mentions/links.
- For WEBSITE_VISIT / WEBSITE_CONVERSION make the destination URL mandatory in the form; for other objectives it is optional per the schema.
- Probe video duration/dimensions client-side (or read `duration`, `aspectRatioWidth/Height` from `GET /rest/videos/{urn}` after upload) before creating the creative.

### Gaps
- The API reference gives NO maximum length for `commentary` and none for `content.media.title` (headline); the 3,000 / 200 limits are help-center (Campaign Manager) figures, not confirmed as API-enforced.
- CONFLICT: destination URL max 2,000 characters (help center) vs 500 characters in the API `INVALID_HREF` error template.
- CONFLICT: video max size 500 MB (Videos API spec text and help center) vs "Maximum allowed Videos size is 5GB" on `fileSizeBytes` (the larger value is the upload API cap, not the ad spec).
- CONFLICT: vertical single-image minimum is listed as 360 x 640 px for the 4:5 ratio (not a 4:5 shape) on the help page; treat as printed.
- The single-image "Description" field has no documented counterpart in the Posts API `content.media` object (only `content.article.description`); which API field carries it is not stated.
- Image file-size limit (5 MB) appears only on the help page; the Images API page states a pixel limit but no byte limit.
- Exact numeric bounds behind `VIDEO_UNSUPPORTED_ASPECT` / `VIDEO_UNSUPPORTED_WIDTH` are placeholders in the API docs.
- Whether headline is mandatory for single image/video ads via API is not stated (help page does not mark it optional; API marks `content.media.title` with no requiredness for images/videos).

## LinkedIn — 5. Targeting lookup endpoints

### Takeaway
All option lists come from two resources: `adTargetingFacets` (which facets exist and which finder serves each) and `adTargetingEntities` (finders `adTargetingFacet`, `typeahead`, `similarEntities`, `urns`); small enumerations (job function, seniority, company size, age, gender, interface locale) are fetched whole, while locations must be searched by typeahead and return `urn:li:geo:{id}`. Audience size (`audienceCounts`), bid/budget limits (`adBudgetPricing`) and delivery forecast (`adSupplyForecasts`) all take the same `targetingCriteria` expression as a Rest.li query parameter.

### Cited Findings

**targetingCriteria structure and rules**
- Shape: `{"targetingCriteria":{"include":{"and":[{"or":{"urn:li:adTargetingFacet:{facet}":["{value URN}"]}}]},"exclude":{"or":{"urn:li:adTargetingFacet:{facet}":["{value URN}"]}}}}`; `include` holds one `and` array of `or` objects (facets AND'ed, values within a facet OR'ed); `exclude` is a single `or` object; `include` cannot be empty; resulting audience must be larger than 300 members — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11)
- Facets used by the reference campaign, with URN formats — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11)

| Form field | Facet URN | Value URN format / values | Documented restrictions |
|---|---|---|---|
| Country / region | `urn:li:adTargetingFacet:locations` | `urn:li:geo:{id}` (e.g. `urn:li:geo:103644278` United States) | matches IP or profile location; campaign page: use either `locations` or `profileLocations`, not both |
| Profile location (alternative) | `urn:li:adTargetingFacet:profileLocations` | `urn:li:geo:{id}` | permanent/profile location only |
| Profile language | `urn:li:adTargetingFacet:interfaceLocales` | `urn:li:locale:en_US` | include-only |
| Job function | `urn:li:adTargetingFacet:jobFunctions` | `urn:li:function:{id}` (e.g. 22) | may not be AND'ed with `titles` |
| Seniority | `urn:li:adTargetingFacet:seniorities` | `urn:li:seniority:{id}` (1 Unpaid ... 10 Owner) | may not be AND'ed with `titles` |
| Industry | `urn:li:adTargetingFacet:industries` | `urn:li:industry:{id}` | may not be AND'ed with included `employers` |
| Company size | `urn:li:adTargetingFacet:staffCountRanges` | `urn:li:staffCountRange:(1,1)`, `(2,10)`, `(11,50)`, `(51,200)`, `(201,500)`, `(501,1000)`, `(1001,5000)`, `(5001,10000)`, `(10001,2147483647)` | include or exclude but not both; not with `employers` |
| Age | `urn:li:adTargetingFacet:ageRanges` | `urn:li:ageRange:(18,24)`, `(25,34)`, `(35,54)`, `(55,2147483647)` | include-only |
| Gender | `urn:li:adTargetingFacet:genders` | `urn:li:gender:FEMALE`, `urn:li:gender:MALE` | include-only |

- Include-only facets (cannot be excluded): `ageRanges`, `genders`, `groups`, `interfaceLocales` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria?view=li-lms-2026-11)
- On campaign update: "The facet interfaceLocales is required when you update the campaign targeting. You can use either locations OR profileLocations. You cannot use both." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- "The number of entities per facet is capped to 100 for nearly all facets. The exceptions are employers, employersPast, employersAll, geos, and profileGeos which are capped to 200." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- Groups targeting is disabled for members in the EEA and Switzerland — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- Apps must display: "LinkedIn tools may not be used to discriminate based on personal characteristics such as gender, age, race, or ethnicity. Learn more." wherever targeting is configured — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- Validation errors surfaced by the campaign endpoints: `AUDIENCE_SIZE_TOO_SMALL` ("A minimum audience size of {minValue} is needed"), `FIELD_CANNOT_BE_BOTH_IN_INCLUDED_AND_EXCLUDED_TARGETING`, `INCOMPATIBLE_TARGETING_COMBINATION`, `TARGETING_FIELD_DEPRECATED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)

**Discovery endpoints (headers: `Authorization`, `Linkedin-Version`, `X-Restli-Protocol-Version: 2.0.0`; no extra scope beyond an approved app's 3-legged token)**
- List facets: `GET https://api.linkedin.com/rest/adTargetingFacets` -> `elements[]{facetName, adTargetingFacetUrn, entityTypes[], availableEntityFinders[]}` with finder values `AD_TARGETING_FACET`, `TYPEAHEAD`, `SIMILAR_ENTITIES` (e.g. genders -> `AD_TARGETING_FACET`; industries -> all three) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- All values of a facet: `GET https://api.linkedin.com/rest/adTargetingEntities?q=adTargetingFacet&queryVersion=QUERY_USES_URNS&facet=urn%3Ali%3AadTargetingFacet%3Aseniorities&locale=(language:en,country:US)` -> `{"elements":[{"urn":"urn:li:seniority:1","facetUrn":"urn:li:adTargetingFacet:seniorities","name":"Unpaid"}, ...]}`. Params: `q` Yes, `facet` Yes, `locale.language` No (default "en"), `locale.country` No (default "US"), `queryVersion` No — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- Typeahead: `GET https://api.linkedin.com/rest/adTargetingEntities?q=typeahead&queryVersion=QUERY_USES_URNS&facet=urn%3Ali%3AadTargetingFacet%3Alocations&query=afric&locale=(language:en,country:US)` -> `{"elements":[{"urn":"urn:li:geo:103537801","facetUrn":"urn:li:adTargetingFacet:locations","name":"Africa"},{"urn":"urn:li:geo:104035573",...,"name":"South Africa"}]}`. Params: `q` Yes, `facet` Yes, `query` Yes, `entityType` No, `locale.*` No, `queryVersion` No ("should always be QUERY_USES_URNS"), `useCase` No (`CONNECTED_TELEVISION_ONLY_CAMPAIGN`, 202503+) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- Similar entities: `GET https://api.linkedin.com/rest/adTargetingEntities?q=similarEntities&facet={facetURN}&entities=List({encoded URN1},{encoded URN2})` (`q`, `facet`, `entities` Yes) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- URN -> display name (for rendering saved targeting): `GET https://api.linkedin.com/rest/adTargetingEntities?q=urns&queryVersion=QUERY_USES_URNS&urns=List(urn%3Ali%3Ageo%3A102095887,urn%3Ali%3Ageo%3A101857797)&locale=(language:en,country:US)` -> names such as "California, United States"; `urns` Yes; `fetchType` No (`SINGLE_NODE` default, `LAZY` for one URN with descendants) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ads-targeting?view=li-lms-2026-11)
- `queryVersion` default is `QUERY_USES_MIXED` (legacy, returns `value`); `QUERY_USES_URNS` returns `urn`, `facetUrn`, `name` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/adtargetingentities?view=li-lms-2026-11)
- Recommended finder per facet (facet reference table): `genders`, `jobFunctions`, `seniorities`, `ageRanges`, `staffCountRanges`, `interfaceLocales` -> `adTargetingFacet` finder; `industries` -> `adTargetingFacet`, `typeahead` or `similarEntities`; `locations` / `profileLocations` -> `typeahead` — [Source](https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/targeting-criteria-facet-urns?view=li-lms-2026-11)
- Locations are Bing geo entities returned as `urn:li:geo:{id}` by the typeahead finder and resolved to labels by the URN-to-name finder; legacy `urn:li:country|state|region` values are no longer accepted for campaign creation (phase 3 of the migration) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/bing-geo-migration-guide?view=li-lms-2026-11)

**Audience size**
- `GET https://api.linkedin.com/rest/audienceCounts?q=targetingCriteriaV2&targetingCriteria=(include:(and:List((or:(urn%3Ali%3AadTargetingFacet%3Alocations:List(urn%3Ali%3Ageo%3A102221843))),(or:(urn%3Ali%3AadTargetingFacet%3Askills:List(urn%3Ali%3Askill%3A17))))))` -> `{"elements":[{"active":0,"total":21350}],"paging":{...}}`; `total` is an approximate, rounded member count; audiences under 300 return `total: 0`; "a campaign cannot be run unless there are at least 300 members in the audience" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/audience-counts?view=li-lms-2026-11)
- "Restli 2.0 requires URNs in query params to be URL encoded. For example, urn:li:skill:17 would become urn%3Ali%3Askill%3A17" (the surrounding `( ) : ,` List syntax is left unencoded in the encoded samples) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/audience-counts?view=li-lms-2026-11)

**Bid and budget guidance**
- `GET https://api.linkedin.com/rest/adBudgetPricing?account=urn%3Ali%3AsponsoredAccount%3A{id}&bidType=CPM&campaignType=SPONSORED_UPDATES&matchType=EXACT&q=criteriaV2&targetingCriteria=(include:(and:List((or:(urn%3Ali%3AadTargetingFacet%3Alocations:List(urn%3Ali%3Ageo%3A103644278))))))&dailyBudget=(amount:300,currencyCode:USD)` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- Parameters: `q` (Yes, `criteriaV2`), `account` (Yes), `bidType` (Yes: `CPM`, `CPC`, `CPV`), `campaignType` (Yes: `TEXT_AD`, `SPONSORED_UPDATES`, `SPONSORED_INMAILS`), `matchType` (Yes: `EXACT`, `AUDIENCE_EXPANDED`), `currency` (Yes per table, default USD), `targetingCriteria` (Yes); optional `countryCode`, `dailyBudget`, `objectiveType`, `optimizationTargetType` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- Response element: `bidLimits{min,max}`, `suggestedBid{default,min,max}`, `dailyBudgetLimits{min,max,default}` (each `{amount, currencyCode}`); docs sample shows `dailyBudgetLimits` min 10.00 / default 25.00 / max 1000000.00 USD — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- `objectiveType` + `optimizationTargetType` must be a valid pair from the type-combinations table (same table as section 3) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing-type-combinations?view=li-lms-2026-11)

**Delivery forecast**
- `GET https://api.linkedin.com/rest/adSupplyForecasts?q=criteriaV2&account=urn%3Ali%3AsponsoredAccount%3A507001111&timeRange=(start:1566284400000,end:1568962800000)&campaignType=SPONSORED_UPDATES&totalBudget=(amount:100.00,currencyCode:USD)&competingBid=(bidType:CPM,bidPrice:(currencyCode:USD,amount:10))&targetingCriteria=(...)`; scopes `rw_ads` or `r_ads` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ad-supply-forecasts?view=li-lms-2026-11)
- Parameters: `q` Yes; `account` Required; `campaignType` Required (`SPONSORED_UPDATES`, `SPONSORED_INMAILS`, `DYNAMIC`); `timeRange.start` Required ("Must be after current UTC time"); `timeRange.end` Required; `targetingCriteria` Required; `dailyBudget` "Required if totalBudget not present in call"; `totalBudget` "Required if dailyBudget not present in call"; `competingBid.bidType` / `.bidPrice.amount` / `.bidPrice.currencyCode` Optional* ("Required for manual bid type forecasts"); `optimizationTarget` Optional default "NONE" (without it `competingBid` must be supplied); `targetCost` required only for target-cost types; `costCap` only for cost-cap types; `objectiveType`, `creativeType`, `campaign`, `enableAudienceNetwork` (default false), `enableAudienceExpansion` (default false), `connectedTelevisionOnly` (default false) optional — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ad-supply-forecasts?view=li-lms-2026-11)
- Response: `elements[]{metricType (e.g. IMPRESSION, CLICK), granularity (DAILY, SEVEN_DAY, THIRTY_DAY, CUSTOM), timeSeries[]{timestamp, value, adForecastRange{lowEnd, highEnd}}}`; "The daily spending forecast is capped at 1.2x the daily budget"; errors 422 `MISSING_FIELD_FOR_FORECAST`, `DATE_BEFORE_TODAY_FOR_FORECAST`, `START_DATE_AFTER_END_DATE_FOR_FORECAST` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ad-supply-forecasts?view=li-lms-2026-11)

### Inferences
- Onboarding/static cache (rarely changes, fetch once per locale and refresh occasionally): job functions, seniorities, staff count ranges, age ranges, genders, interface locales, industries (via `q=adTargetingFacet`). Locations: live typeahead in the form; store `urn:li:geo` + resolved name.
- Always include an `interfaceLocales` clause that matches the campaign `locale` (docs require it on targeting updates; safest to send on create too).
- Form-side validation: locations required (the sample minimum targeting is one `locations` OR-clause); <= 100 values per facet (docs name `geos`/`profileGeos` at 200, presumably the locations facets); do not offer exclusion for age/gender; warn when `audienceCounts.total` is 0 (< 300).
- Call `adBudgetPricing` after targeting is set to obtain the account-currency minimum daily budget and suggested bid before enabling "Publish".

### Gaps
- No page states that `locations` (or `profileLocations`) is mandatory in `targetingCriteria`; every sample includes it and Campaign Manager requires it, but the API docs read here only say include cannot be empty.
- The typeahead parameter table says `q` "should always be TYPEAHEAD" while every sample URL uses lowercase `q=typeahead`; the `adTargetingFacet` finder table says `queryVersion` "should always be QUERY_USES_VALUES" while samples use `QUERY_USES_URNS` (doc inconsistency).
- CONFLICT: `adBudgetPricing` marks `currency` as required, yet the sample request omits it.
- Age and gender are inferred attributes; the docs list the facets but give no availability/eligibility restrictions per country beyond the discrimination notice.
- The "Getting started" guides still show legacy finders (`q=criteria`, `q=targetingCriteria`) for budget pricing/audience counts (older syntax); `criteriaV2` / `targetingCriteriaV2` are the forms on the reference pages.
- `adSupplyForecasts` sample responses only show `IMPRESSION`; which metric types are returned for each objective is not tabulated.

## LinkedIn — 6. Budget rules and minimums

### Takeaway
Budget lives on the campaign (`dailyBudget` and/or `totalBudget`, one of them required) in the ad account's currency, days are UTC, and a bid (`unitCost`) is needed unless an auto-bidding `optimizationTargetType` is used. The API docs give no static minimum: the minimum/maximum daily budget and bid floor for a given account, targeting and bid type must be read from `adBudgetPricing`.

### Cited Findings
- `dailyBudget.amount`/`.currencyCode`: Required "True, unless totalBudget is provided"; "Maximum amount to spend per day UTC. The amount of money as a real number string"; currency "must match that of the parent account" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `totalBudget.amount`/`.currencyCode`: Required "True, unless dailyBudget is provided"; "Maximum amount to spend over the life of the campaign"; "Deprecated for campaigns not using lifetime pacing" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- "At midnight UTC, the daily budget resets and the campaign continues to run the next day"; if both are set the campaign runs until either limit is hit; "Dynamic Ads campaigns must set both daily and total budgets" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Lifetime pacing: "To enable Lifetime Pacing, set the pacingStrategy to LIFETIME"; `pacingStrategy` can be "set on creation only" (`LIFETIME`, `ACCELERATED`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- The four documented budget/schedule combinations — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

| Option | Fields to set | Documented behaviour |
|---|---|---|
| Daily budget, continuous schedule | `dailyBudget`, `runSchedule.start` | "LinkedIn can charge you up to 150% of your daily budget" on a single day |
| Daily budget, fixed schedule | `dailyBudget`, `runSchedule.start`, `runSchedule.end` | up to 150% of daily budget on a day; total spend no more than days in flight x daily budget |
| Total budget, fixed schedule | `totalBudget`, `runSchedule.start`, `runSchedule.end` | spend no more than the full budget over the lifetime |
| Daily + total budget, continuous schedule | `dailyBudget`, `totalBudget`, `runSchedule.start` | up to 150% of daily on a day; stops when total is depleted |

- Bid: `unitCost.amount` Required = True (default 0); it is the manual bid, the target cost or the cost cap depending on `optimizationTargetType`; "if unitCost is 0, the campaign does not deliver" for manual, target-cost and cost-cap bidding; `unitCost.currencyCode` defaults to the account currency — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Account currency: `currency` on the ad account, 3-character code, default "USD", set at account creation; accounts in BRL are billed in USD — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Minimums/limits are returned per request by `GET /rest/adBudgetPricing?...q=criteriaV2`: `dailyBudgetLimits{min,max,default}`, `bidLimits{min,max}`, `suggestedBid{default,min,max}`; the docs sample returns `dailyBudgetLimits` min "10.00", default "25.00", max "1000000.00" USD — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- `bidLimits.min`: for Sponsored Content a bid below the minimum leads to poor delivery; for other campaign types a bid below the minimum is not allowed — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- Budget-related validation errors (400): `CONDITIONAL_VALUE_TOO_LOW` (sample: "/Campaign/totalBudget/amount cannot be set to 10; it cannot be lower than /Campaign/dailyBudget/amount 50"), `FIELD_VALUE_TOO_LOW` ("{field} value {value} can't be lower than {min}"), `FIELD_VALUE_TOO_HIGH`, `CURRENCY_MISMATCH`, `INSUFFICIENT_CAMPAIGN_GROUP_BUDGET` ("The campaign group needs a minimum available budget of {value1} ...") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Campaign group level: optional `totalBudget` (then `runSchedule.end` is required); optional group `dailyBudget` only with `budgetOptimization.budgetOptimizationStrategy: DYNAMIC` (202504+); when levels conflict "the more restrictive values are used for serving" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- Schedule: `runSchedule.start` inclusive, `runSchedule.end` exclusive, both epoch ms; no end = open-ended; errors `START_DATE_AFTER_END_DATE`, `DATE_TOO_EARLY`, `DATE_IMMUTABLE_WHEN_PASSED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Forecast calls cap "the daily spending forecast ... at 1.2x the daily budget" (forecast model only) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ad-supply-forecasts?view=li-lms-2026-11)

### Inferences
- Form rule set: currency fixed to the connected account's `currency` (read-only display); require daily budget (canonical case) and optionally a lifetime cap; validate `daily >= dailyBudgetLimits.min` and `total >= daily`; when manual bidding is chosen validate `unitCost` within `bidLimits`.
- Amounts must be sent as strings (`"amount":"18"`), as in every sample.
- For the canonical "daily budget + start/end dates" campaign, leave `pacingStrategy` unset (default) or set `LIFETIME` at creation; it cannot be changed later.
- Because daily budgets reset at midnight UTC, show the UTC note next to the daily budget and date pickers.

### Gaps
- No static minimum daily/lifetime budget or minimum bid per currency is published in the API docs read (the 10.00 USD value is only a sample response); the only documented way to get it is `adBudgetPricing`.
- The minimum campaign duration and any minimum lifetime budget formula (e.g. daily minimum x days) are not stated.
- The 150% daily overdelivery is stated only in the lifetime-pacing section; whether it applies when `pacingStrategy` is not `LIFETIME` is not stated.
- Account-level budget fields are not in the adAccounts schema read (only serving statuses `ACCOUNT_TOTAL_BUDGET_HOLD` / `ACCOUNT_END_DATE_HOLD` hint that such limits exist).
- Decimal precision per currency (e.g. zero-decimal currencies) is not documented.

## LinkedIn — 7. Validation or dry-run options before publish

### Takeaway
LinkedIn documents no `validateOnly`/dry-run flag for campaigns, posts or creatives; the available pre-publish checks are (a) creating entities in `DRAFT` (with the caveat that some validation is postponed to activation), (b) helper endpoints (`audienceCounts`, `adBudgetPricing`, `adSupplyForecasts`, `adPreviews` live preview, `organizationalEntityCreateShareAuthorizations`) and (c) a per-app test ad account whose ads never serve. Errors come back as a JSON body with `status`, `serviceErrorCode`, `message` and — for adAccounts, adCampaignGroups and adCampaigns only — machine-readable `code` + `errorDetails`; new IDs come back in the `x-restli-id` response header.

### Cited Findings

**Pre-publish checks that exist**
- `DRAFT` campaign: "Denotes that the campaign is still being edited and not eligible for serving. Some validation will be postponed until the campaign is activated" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `DRAFT` creative: "Creative development is incomplete and may still be edited"; review is null until the creative leaves DRAFT — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Test ad account: create with `"test": true` on `POST https://api.linkedin.com/rest/adAccounts`; "you can only create one test Ad Account per developer application"; creatives "are never served in production" and "are auto-rejected in the review process"; no billing details needed; no `/adAnalytics` data; BUSINESS accounts only; cannot be created in Campaign Manager; all child objects inherit the `test` flag — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Audience size check: `audienceCounts` returns `total: 0` under 300 members (the minimum to run) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/audience-counts?view=li-lms-2026-11)
- Budget/bid bounds check: `adBudgetPricing` returns `dailyBudgetLimits` and `bidLimits` for the exact account/targeting/bid type — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ad-budget-pricing?view=li-lms-2026-11)
- Forecast check: `adSupplyForecasts` validates dates/budget inputs (422 `MISSING_FIELD_FOR_FORECAST`, `DATE_BEFORE_TODAY_FOR_FORECAST`, `START_DATE_AFTER_END_DATE_FOR_FORECAST`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/ad-supply-forecasts?view=li-lms-2026-11)
- Ad preview before the creative exists ("Live Preview - Preview before creating a creative"; supported for single image ad, text ad, article ad): `POST https://api.linkedin.com/rest/adPreviews?action=livePreviewForCreative` with `{"creative":{"content":{"reference":"urn:li:share:7217750428568932352"},"campaign":"urn:li:sponsoredCampaign:371585095","intendedStatus":"ACTIVE"}}`, or `?action=livePreviewForCreativeInline` with the same `creative.inlineContent.post` body used by `createInline`; response `value[]{preview: "<iframe ...>", placement.linkedin{placementName: "FEED", contentPresentationType: "DESKTOP_WEBSITE"|"MOBILE_WEBSITE"}}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/ad-preview?view=li-lms-2026-11)
- Preview of an existing creative ("Accurate Preview"; single image, carousel, video, single job, event ads): `GET https://api.linkedin.com/rest/adPreviews?q=creative&creative={encoded sponsoredCreativeUrn}&account={encoded sponsoredAccountUrn}`; returned iFrames "are valid upto 3 hours" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/ad-preview?view=li-lms-2026-11)
- Permission pre-check for dark posts: `GET /rest/organizationalEntityCreateShareAuthorizations/owner=...&loggedInMember=...&agent=...` -> `com.linkedin.sharingauth.Approved` / `Denied` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/account-access-controls?view=li-lms-2026-11)

**How errors are returned**
- Generic shape: `{"message":"Empty oauth2_access_token","serviceErrorCode":401,"status":401}` — `message` (description), `serviceErrorCode` (subcode), `status` (HTTP status) — [Source](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11)
- HTTP codes: 400 bad syntax/validation; 401 token missing/invalid/expired/revoked; 403 missing permission; 404 not found ("In some cases (Ads, for example), a 404 error is returned when attempting to access a restricted API"); 405; 411 (POST with empty body needs `Content-Length`); 426 deprecated version header; 429 rate limit ("Resource level throttle limit for calls to this resource is reached."); 500; 504 — [Source](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11)
- Standardized Marketing error schema — "available for adCampaignGroups, adCampaigns and adAccounts endpoints only": adds `code` (constant, e.g. `CONDITIONAL_VALUE_TOO_LOW`), `errorDetailType` (`com.linkedin.common.error.BadRequest`), `errorDetails{inputErrors[], conditionalInputErrors[]}`; each input error has `code`, `input{inputPath{fieldPath|parameterPath}, value{decimalValue|stringValue|booleanValue}}`, `description`, optional `key` (index for batch operations), `minValue`, `maxValue`, `minLength`, `maxLength`, `regex`, `allowedType`; conditional errors add `relatedInputs[]` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Example: `{"message":"/Campaign/totalBudget/amount cannot be set to 10; it cannot be lower than /Campaign/dailyBudget/amount 50","serviceErrorCode":10007,"status":400,"code":"CONDITIONAL_VALUE_TOO_LOW","errorDetailType":"com.linkedin.common.error.BadRequest","errorDetails":{"conditionalInputErrors":[{"input":{"value":{"decimalValue":"10"},"inputPath":{"fieldPath":"/Campaign/totalBudget/amount"}}, ...}]}}`; "If you're getting code in the response, it means you're getting the new error response"; several failures at once -> `MULTIPLE_VALIDATIONS_FAILED` ("see errorDetails") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Useful campaign codes (all 400 unless noted): `MISSING_FIELD`, `CONDITIONAL_MISSING_FIELD`, `INVALID_VALUE_FOR_FIELD`, `CONDITIONAL_INVALID_VALUE`, `CONDITIONAL_FIELD_NOT_ALLOWED`, `FIELD_VALUE_TOO_LOW`/`TOO_HIGH`, `FIELD_LENGTH_TOO_LONG`, `INVALID_CAMPAIGN_CONFIGURATION` (names the invalid objective/format/type/optimization/costType/offsite/expansion combination), `AUDIENCE_SIZE_TOO_SMALL`, `CONVERSION_CAMPAIGN_MISSING_ASSOCIATED_CONVERSION`, `MISSING_CAMPAIGN_GROUP_ID` ("This account has multiple campaign groups, so a campaign group field must be specified"), `CURRENCY_MISMATCH`, `START_DATE_AFTER_END_DATE`, `DATE_TOO_EARLY`, `NO_PERMISSION_ON_ENTITY` (403), `CONFLICT` (409), `INTERNAL_ERROR` (500) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Permission errors moved from 400 to 403 ("Viewer may not have permission {permission} on entity {entity}") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Creative endpoint errors use message codes listed on the creatives page (e.g. 400 `CTA_REQUIRED_FOR_LEAD_GEN`, `CREATIVE_CONTENT_NOT_ASSOCIATED_WITH_LANDING_PAGE_URL`, `INVALID_HREF`, `REFERENCE_MEDIA_CATEGORY_AND_CAMPAIGN_FORMAT_MISMATCH`, `DIRECT_SPONSORED_CONTENT_MISMATCH`, `INVALID_PARENT_CAMPAIGN_TYPE`, `UGC_INVALID_FEED_DISTRIBUTION`, `UGC_INVALID_VISIBILITY_SETTING`, `VIDEO_LENGTH_TOO_LONG`, `VIDEO_LENGTH_TOO_SHORT`, `VIDEO_UNSUPPORTED_ASPECT`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Post endpoint error table: 400 `MISSING_FIELD`, `FIELD_LENGTH_TOO_LONG`, etc.; 403 `ACCESS_DENIED`; 422 `UNPROCESSABLE_ENTITY`; 429 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- Search returning more than 1,000 entities: `{"message":"Request would return too many entities. ","status":400}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Deferred (asynchronous) failures are not HTTP errors: creative `review.status: REJECTED` + `review.rejectionReasons[]`, creative `servingHoldReasons[]`, media `status: PROCESSING_FAILED` (+ `processingFailureReason` on videos) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)

**How created IDs are returned**
- Campaign group / campaign: "A successful response returns a 201 Created HTTP status code and the ID in the x-restli-id response header" (numeric ID; URN forms `urn:li:sponsoredCampaignGroup:{id}`, `urn:li:sponsoredCampaign:{id}`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11)
- Creative: 201 + `x-restli-id` containing the URN, "For example, urn:li:sponsoredCreative:120491345" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Post: 201 + `x-restli-id` "such as urn:li:share:6844785523593134080 or urn:li:ugcPost:68447855235931240" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- Image / video: the URN is in the JSON body of `initializeUpload` (`value.image` / `value.video`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11)
- Batch create returns a body: `{"elements":[{"location":"/partnerApiCreatives/urn%3Ali%3AsponsoredCreative%3A120493375","status":201,"id":"urn:li:sponsoredCreative:120493375"}, ...]}` (per-element status) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Ad account create: ID in `x-restli-id`; lead form create: 201 + form ID in `x-restli-id` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync?view=li-lms-2026-11)
- Partial updates and deletes return `204` with no body — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)

### Inferences
- Safest publish design: create the campaign as `DRAFT`, create post + creative, run `audienceCounts` + `adBudgetPricing`, then PATCH the campaign to `ACTIVE`; treat the activation PATCH as the real validation step (postponed validations fire there) and surface `errorDetails.inputErrors[].input.inputPath.fieldPath` next to the matching form field.
- Map `fieldPath` values such as `/Campaign/dailyBudget/amount`, `/Campaign/runSchedule/start`, `/Campaign/targetingCriteria/include ...` to form controls.
- Because the chain is not transactional, on a mid-chain failure clean up: DELETE the draft campaign/creative; archive the dark post (`adContext.dscStatus: ARCHIVED`) if no longer needed.
- The test ad account is a development aid only: it cannot validate real review outcomes (everything is auto-rejected) or billing readiness.
- For creatives and posts expect only the old-style error body (`message` with a code string, `status`), so parse the message text.

### Gaps
- No documented validate-only / dry-run parameter for `adCampaigns`, `posts` or `creatives` in any page read; absence is not explicitly stated by LinkedIn either.
- Which validations are "postponed until the campaign is activated" for DRAFT campaigns is not enumerated.
- Live preview formats are listed as single image, text and article ads only — video live preview before creation is not listed; whether `livePreviewForCreativeInline` accepts a video post is not stated.
- Error body examples for the Posts/Creatives/Images/Videos endpoints are not shown in full JSON; only code tables are published, so the exact field carrying the code string is unconfirmed.
- The `x-restli-id` format for campaign groups/campaigns (numeric vs URN) is not shown with an example value on those pages.

## LinkedIn — 8. Publishing and status

### Takeaway
There is no separate "publish" call: an ad goes live when the campaign group and campaign have `status: ACTIVE` and the creative has `intendedStatus: ACTIVE`; activating the creative starts LinkedIn's review, and delivery begins only once `review.status` is `APPROVED` and no hold reason remains. The portal must distinguish the user-set status (`status` / `intendedStatus`) from the system-computed serving state (`servingStatuses`, `isServing`, `servingHoldReasons`).

### Cited Findings
- User-settable status values per level: account `DRAFT`, `ACTIVE`, `PENDING_DELETION`, `REMOVED`; campaign group `DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`, `CANCELED`, `PENDING_DELETION`, `REMOVED`; campaign the same plus `COMPLETED`; creative `DRAFT`, `ACTIVE`, `PAUSED`, `ARCHIVED`, `CANCELED`, `PENDING_DELETION`, `REMOVED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/usecases/foundations/statuses?view=li-lms-2026-11)
- "The servingStatus of a CampaignGroup, Campaign, and Creative is a system-defined status ... decided by user-defined status, hierarchy (i.e status of parent entity) and factors such as dates, budget, review status, billing information completeness"; "the status field is mutable (allowed to be changed by end-users)"; "The servingStatus is immutable" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/usecases/foundations/statuses?view=li-lms-2026-11)
- Campaign status meanings: `ACTIVE` ("fully servable"), `PAUSED` (meets all requirements but temporarily shouldn't serve), `ARCHIVED`, `COMPLETED` ("has reached a specified budgetary or chronological limit"), `CANCELED`, `DRAFT` ("Some validation will be postponed until the campaign is activated"), `PENDING_DELETION`, `REMOVED`; `status` is Required = True on create, so a campaign can be created directly as `ACTIVE` or as `DRAFT`/`PAUSED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Campaign groups "can be created in ACTIVE or DRAFT state"; `ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS` (400) if a non-draft campaign is put in a draft group — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- Campaign `servingStatuses` (read-only array): `RUNNABLE`, `STOPPED`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `CAMPAIGN_START_DATE_HOLD`, `CAMPAIGN_END_DATE_HOLD`, `CAMPAIGN_TOTAL_BUDGET_HOLD`, `CAMPAIGN_AUDIENCE_COUNT_HOLD`, `CAMPAIGN_GROUP_START_DATE_HOLD`, `CAMPAIGN_GROUP_END_DATE_HOLD`, `CAMPAIGN_GROUP_TOTAL_BUDGET_HOLD`, `CAMPAIGN_GROUP_STATUS_HOLD`, `ACCOUNT_SERVING_HOLD` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Account `servingStatuses`: `RUNNABLE`, `STOPPED`, `BILLING_HOLD` ("pending completion or correction of billing-related metadata. This usually means supplying current credit-card details"), `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `RESTRICTED_HOLD`, `INTERNAL_HOLD` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/usecases/foundations/statuses?view=li-lms-2026-11)
- Creative `intendedStatus` meanings: `ACTIVE` "Creative development is complete and the creative is available for review and can be served"; `PAUSED`; `DRAFT` "Creative development is incomplete and may still be edited"; `ARCHIVED`; `CANCELED`; `PENDING_DELETION`; `REMOVED`. "parent entity status overrides creative intended status in effect" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Review: "The review status can't be set/updated via the API but is started when the creative is activated (i.e., moves from draft state to active state). Hence, the review is absent (null) when the creative is in DRAFT state" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- `review.status`: `PENDING` (pending review, not serving), `APPROVED` (includes pre-approved / auto-approved), `REJECTED`, `NEEDS_REVIEW`; `review.rejectionReasons[]` holds symbols from the rejection-reason table (e.g. `MISSING_URL_FOR_WEBSITE_OBJECTIVE`, `NON_MATCHING_LANGUAGES`, `PROHIBITED_POLITICAL_CONTENT`, `TEST_ADS`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Creative `isServing` (boolean, read-only) and `servingHoldReasons[]` (null/absent when serving): `STOPPED`, `UNDER_REVIEW`, `REJECTED`, `FORM_HOLD`, `PROCESSING`, `PROCESSING_FAILED`, `REFERRED_CONTENT_QUALITY_HOLD`, `JOB_POSTING_ON_HOLD`, `JOB_POSTING_INVALID`, `CAMPAIGN_STOPPED`, `ACCOUNT_TOTAL_BUDGET_HOLD`, `ACCOUNT_END_DATE_HOLD`, `CAMPAIGN_START_DATE_HOLD`, `CAMPAIGN_END_DATE_HOLD`, `CAMPAIGN_TOTAL_BUDGET_HOLD`, `CAMPAIGN_AUDIENCE_COUNT_HOLD`, `CAMPAIGN_GROUP_*_HOLD`, `ACCOUNT_SERVING_HOLD` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Docs sample of a freshly created creative: `"servingHoldReasons":["UNDER_REVIEW","CAMPAIGN_STOPPED","ACCOUNT_SERVING_HOLD","CAMPAIGN_GROUP_STATUS_HOLD"]` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- "You can't pause an ad creative in review. This endpoint returns a 400 error if you attempt to change the status of an in-review ad creative to paused." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Activate / pause calls: campaign `POST /rest/adAccounts/{adAccountId}/adCampaigns/{campaignId}` with `X-RestLi-Method: PARTIAL_UPDATE` and `{"patch":{"$set":{"status":"ACTIVE"}}}` (or `"PAUSED"`); creative `POST /rest/adAccounts/{adAccountId}/creatives/{encoded creative URN}` with `X-RestLi-Method: PARTIAL_UPDATE` and `{"patch":{"$set":{"intendedStatus":"ACTIVE"}}}`; both return 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Activation preconditions enforced by the API: `MAX_CONVERSION` campaigns need an associated conversion (`CONVERSION_CAMPAIGN_MISSING_ASSOCIATED_CONVERSION`); audience must be >= 300 (`AUDIENCE_SIZE_TOO_SMALL`, serving status `CAMPAIGN_AUDIENCE_COUNT_HOLD`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Polling endpoints: `GET /rest/adAccounts/{adAccountId}/adCampaigns/{campaignId}`; `GET /rest/adAccounts/{adAccountId}/creatives/{encoded creative URN}`; batch `GET /rest/adAccounts/{adAccountId}/creatives?ids=List({encoded urn},{encoded urn})`; search `GET /rest/adAccounts/{adAccountId}/creatives?q=criteria&campaigns=List(...)&intendedStatuses=List(...)` (header `X-RestLi-Method: FINDER`, `pageSize` max 100) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Video ads: the video asset must reach `AVAILABLE`; a creative with a video still processing shows `PROCESSING`, failed -> `PROCESSING_FAILED` (creative can then be deleted) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- "Paused campaigns are considered active until their designated end times" for the 1,000 concurrent-active-campaign limit — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Test ad accounts: creatives are automatically rejected and never serve (useful only for call-chain testing) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)

### Inferences
- Publish sequence: create group (ACTIVE) -> create campaign as `DRAFT` (or `PAUSED`) -> create post + creative with `intendedStatus: ACTIVE` -> associate conversion if needed -> PATCH campaign `status: ACTIVE`. Creating the campaign directly as `ACTIVE` also works per the samples but leaves no room to fix late errors.
- Suggested portal status mapping: "Draft" (campaign DRAFT) / "In review" (`review.status` PENDING or NEEDS_REVIEW, hold `UNDER_REVIEW`) / "Rejected" (`REJECTED` + reasons) / "Scheduled" (`CAMPAIGN_START_DATE_HOLD`) / "Live" (`isServing: true`, campaign `RUNNABLE`) / "Paused" / "Blocked: billing" (`ACCOUNT_SERVING_HOLD` or account `BILLING_HOLD`) / "Blocked: audience too small" / "Completed".
- Poll the creative after activation until `review.status` leaves `PENDING`; there is no webhook for ad review in the pages read.

### Gaps
- Review turnaround time is not stated in the API docs.
- No push/webhook notification for review outcome or status change is documented for campaigns/creatives.
- Whether a campaign in `DRAFT` blocks creative review (i.e. review starts only when both are active) is not stated explicitly; the docs only tie review start to the creative leaving DRAFT.
- The full `status` transition matrix (which transitions are allowed) is not published; only `STATUS_CHANGE_NOT_ALLOWED` / `TRANSITION_NOT_ALLOWED` errors and individual rules are documented.
- Statuses overview page spells the group status `CANCELED`; the campaign-group schema spells it `CANCELLED`.

## LinkedIn — 9. Editing

### Takeaway
Campaigns and campaign groups are edited with Rest.li partial updates (`POST` to the entity URL + `X-RestLi-Method: PARTIAL_UPDATE`, body `{"patch":{"$set":{...}}}` / `{"patch":{"$delete":[...]}}`); budget, bid, dates (except a start already passed), targeting and status are mutable, while account, objective, start time and creation-only fields are not. Creative content is NOT editable through the creative: only `intendedStatus`, `name` and the lead-gen CTA can change; ad copy is edited on the underlying post (commentary, CTA label, landing page only), and changing the image/video means a new post + new creative.

### Cited Findings

**Campaign**
- Endpoint: `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/adCampaigns/{campaignID}` with header `X-RestLi-Method: PARTIAL_UPDATE` ("must be included"); success 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Budget/bid update sample: `{"patch":{"$set":{"dailyBudget":{"amount":"30.0","currencyCode":"USD"},"totalBudget":{"amount":"300.00","currencyCode":"USD"}}}}`; remove a field: `{"patch":{"$delete":["totalBudget"]}}` ("equates to an unlimited budget") — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Targeting: "Targeting criteria for a campaign can be changed at any time"; "The facet interfaceLocales is required when you update the campaign targeting. You can use either locations OR profileLocations. You cannot use both."; the update sends the full `targetingCriteria` object in `$set` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Once a campaign uses `targetingCriteria` it cannot go back to legacy `targeting` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- `politicalIntent` "can be updated when the targeting of campaign changes" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Pause / resume / archive: `{"patch":{"$set":{"status":"PAUSED"}}}`, `"ACTIVE"`, `"ARCHIVED"` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Reactivate a `COMPLETED` campaign: `{"patch":{"$set":{"runSchedule":{"end":9876543210123,"start":1234567890987},"status":"ACTIVE"}}}` — "You must also pass in start, which is an immutable field and therefore must represent the original start time" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Delete: `DELETE .../adCampaigns/{campaignID}` only for `DRAFT`; otherwise `{"patch":{"$set":{"status":"PENDING_DELETION"}}}`; 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Immutable / restricted fields documented: `account` ("immutable once set"); `pacingStrategy` (creation only); `test` (read-only); `versionTag` (starts at 1, +1 per update, read-only) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)
- Immutability error codes (400): `IMMUTABLE_CAMPAIGN_OBJECTIVE_TYPE` ("Campaign objective type can't be updated once set"), `OBJECTIVE_CHANGE_NOT_ALLOWED`, `IMMUTABLE_ASSOCIATED_ENTITY` ("Associated entity can't be changed for talent landing or sponsored update campaigns"), `IMMUTABLE_CAMPAIGN_FLOOR_PRICE`, `FIELD_IMMUTABLE_FOR_NON_DRAFT_CAMPAIGNS` ("{field} can't be updated unless in draft state"), `DATE_IMMUTABLE_WHEN_PASSED` ("{field} can't be updated when it has already passed"), `STATUS_CHANGE_NOT_ALLOWED`, `ACTION_NOT_ALLOWED_FOR_CANCELLED_STATUS`; concurrency `409 CONFLICT` "Write Conflict" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)
- LinkedIn Audience Network can be toggled after creation: `{"patch":{"$set":{"offsiteDeliveryEnabled":true}}}`; when false, `offsitePreferences` cannot be modified — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/linkedin-audience-network?view=li-lms-2026-11)
- Campaign page documents batch create and batch get only; "Batch operations can only be performed on entities that belong to the same Ad Account" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11)

**Campaign group**
- `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/adCampaignGroups/{campaignGroupId}` + `X-RestLi-Method: PARTIAL_UPDATE`, e.g. `{"patch":{"$set":{"totalBudget":{"amount":"3000","currencyCode":"USD"}}}}`; batch form `POST .../adCampaignGroups?ids=List(604716224,604716214)` with `{"entities":{"604716214":{"patch":{...}},"604716224":{"patch":{"$set":{"status":"ACTIVE"}}}}}`; status "can be changed from ACTIVE to ARCHIVED or PAUSED"; `account` immutable; `objectiveType` and `buyingType` immutable once set; DELETE only for `DRAFT` groups, else `status: PENDING_DELETION`; backfilled (default) groups cannot be updated (`CANNOT_UPDATE_BACKFILLED_CAMPAIGN_GROUPS`) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11)

**Creative**
- "You can change the details of following Creatives fields": `intendedStatus`; `leadgenCallToAction` destination (ad form URN — "can only be modified when the creative is in DRAFT status. It is read only once ... it transitions to any non-draft intended status"); `leadgenCallToAction.label`; `name`; `content/eventAd/hidePreviewVideo` (202505+) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Call: `POST https://api.linkedin.com/rest/adAccounts/{adAccountId}/creatives/{creative ID}` (URL-encoded creative URN) + `X-RestLi-Method: PARTIAL_UPDATE`, body `{"patch":{"$set":{"intendedStatus":"ACTIVE"}}}` -> 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- "You can't pause an ad creative in review" (400) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Delete: `DELETE` allowed when the creative is `DRAFT`, or its campaign is `DRAFT`, or its video is `PROCESSING_FAILED`; otherwise set `intendedStatus: PENDING_DELETION` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)
- Related error codes (400): `FIELD_NOT_EDITABLE`, `IMMUTABLE_FIELD`, `TRANSITION_NOT_ALLOWED`, `CANNOT_UPDATE_CANCELED_CREATIVE`; 403 `UNAUTHORIZED_ACCESS_TO_CHANGE_THE_REVIEW` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)

**Underlying post (ad copy)**
- "Only the following posts fields are available to update through the Posts API": `commentary`, `contentCallToActionLabel`, `contentLandingPage`, `lifecycleState`, `adContext.dscName`, `adContext.dscStatus` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- Call: `POST https://api.linkedin.com/rest/posts/{encoded ugcPostUrn|shareUrn}` + `X-RestLi-Method: PARTIAL_UPDATE`, body `{"patch":{"$set":{"commentary":"Update to the post","contentCallToActionLabel":"LEARN_MORE"},"adContext":{"$set":{"dscName":"Updating name!"}}}}` -> 204 — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)
- `adContext.dscStatus` can be set to `ARCHIVED` but "Archiving currently can't be undone" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11)
- Media content (`content.media.id`, `title`, article `source`/`title`/`thumbnail`) is not in the updatable list — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-11)

**Other**
- Conversion associations can be added later with the `campaignConversions` PUT (section 3) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Dynamic UTM tracking-parameter changes at campaign level apply to all creatives and "the ad won't require review again" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/dynamic-utm-tracking?view=li-lms-2026-11)

### Inferences
- Edit-form field policy for a live campaign: editable = name, daily/total budget, bid (`unitCost`), end date, start date only while in the future, targeting (send complete object, include `interfaceLocales`), status, audience expansion / LAN toggles; locked = ad account, objective, campaign type/format, pacing strategy, associated Page.
- To change the image or video: upload new media -> create new dark post -> create new creative in the same campaign -> pause/archive the old creative. To change intro text, CTA or landing URL: PATCH the post.
- Always PATCH only changed keys; read the entity first and expect `409` on concurrent writes (retry after re-reading).

### Gaps
- No list of which campaign fields are mutable after activation is published; mutability is only inferable from field descriptions and the `FIELD_IMMUTABLE_FOR_NON_DRAFT_CAMPAIGNS` / `IMMUTABLE_*` error templates (the fields those templates apply to are not enumerated). In particular the mutability of `costType`, `optimizationTargetType`, `format`, `locale`, `name` on an ACTIVE campaign is not documented.
- Whether editing a post's `commentary` / `contentLandingPage` / CTA on an approved ad triggers a new review (and pauses delivery meanwhile) is not stated on the Posts or Creatives pages.
- Whether campaign edits (budget, targeting) cause any re-review or learning reset is not documented in the API docs.
- Whether a headline (`content.media.title` / `content.article.title`) can ever be edited after creation: not in the updatable list, so presumed not; not stated explicitly.
- `versionTag` is described but no optimistic-locking request header/parameter is documented for the versioned campaign endpoints.

## LinkedIn — 10. Tracking

### Takeaway
Performance comes from one resource, `GET /rest/adAnalytics` (scope `r_ads_reporting`), using the `analytics` finder (one pivot) or `statistics` finder (up to three pivots), filtered by account/campaign/creative URNs, with an explicit `fields` list (max 20 metrics) and a `timeGranularity` of `DAILY`, `MONTHLY`, `YEARLY` or `ALL`. Core delivery metrics are near real time; conversions depend on the Insight Tag plus a conversion rule associated with the campaign; CTR/CPC/CPM are not returned and must be derived.

### Cited Findings

**Endpoint and parameters**
- Scope: `r_ads_reporting` "Retrieve reporting for advertising accounts" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Analytics finder: `GET https://api.linkedin.com/rest/adAnalytics?q=analytics&pivot=CREATIVE&timeGranularity=ALL&dateRange=(start:(year:2024,month:1,day:1))&campaigns=List(urn%3Ali%3AsponsoredCampaign%3A1234567)` -> `{"elements":[{"clicks":177,"impressions":54494,"dateRange":{"start":{"day":1,"month":1,"year":2024},"end":{"day":24,"month":5,"year":2025}},"pivotValues":["urn:li:sponsoredCreative:1234567"]}],"paging":{"count":10,"links":[],"start":0}}` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Daily series with chosen metrics: `GET https://api.linkedin.com/rest/adAnalytics?q=analytics&dateRange=(start:(year:2024,month:5,day:28),end:(year:2024,month:9,day:30))&timeGranularity=DAILY&accounts=List(urn%3Ali%3AsponsoredAccount%3A502840441)&pivot=MEMBER_COMPANY&fields=externalWebsiteConversions,dateRange,impressions,landingPageClicks,reactions,shares,costInLocalCurrency,pivotValues` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Statistics finder (multi-pivot): `GET https://api.linkedin.com/rest/adAnalytics?q=statistics&pivots=List(CAMPAIGN)&dateRange=(start:(year:2024,month:1,day:1))&timeGranularity=DAILY&campaigns=List(urn:li:sponsoredCampaign:1234567)`; up to three pivots — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Parameter requiredness (analytics finder table): `q` Yes; `pivot` No; `dateRange.start` (day/month/year) Yes; `dateRange.end` No ("End date is optional and defaults to today"); `timeGranularity` Yes (`ALL`, `DAILY`, `MONTHLY`, `YEARLY`); `campaignType` No (`TEXT_AD`, `SPONSORED_UPDATES`, `SPONSORED_INMAILS`, `DYNAMIC`; needs another facet); facets `shares`, `campaigns`, `campaignGroups`, `accounts`, `companies` — each "Yes unless another facet is provided"; `sortBy.field` (`COST_IN_LOCAL_CURRENCY`, `IMPRESSIONS`, `CLICKS`, `ONE_CLICK_LEADS`, `OPENS`, `SENDS`, `EXTERNAL_WEBSITE_CONVERSIONS`) and `sortBy.order` (`ASCENDING`, `DESCENDING`) required only together; `fields` Yes. The statistics finder table is identical except `pivots` (up to 3 values) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)
- "LinkedIn requires you to mention specific metrics in a request, using the fields query parameter. Otherwise, only impressions and clicks are returned by default. Request up to 20 metrics." — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- "Date is specified in UTC. Start and end date are inclusive" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)
- Pivot enum (analytics): `COMPANY`, `ACCOUNT`, `SHARE`, `CAMPAIGN`, `CREATIVE`, `CAMPAIGN_GROUP`, `CONVERSION`, `CONVERSATION_NODE`, `CONVERSATION_NODE_OPTION_INDEX`, `SERVING_LOCATION`, `CARD_INDEX`, `MEMBER_COMPANY_SIZE`, `MEMBER_INDUSTRY`, `MEMBER_SENIORITY`, `MEMBER_JOB_TITLE`, `MEMBER_JOB_FUNCTION`, `MEMBER_COUNTRY_V2`, `MEMBER_REGION_V2`, `MEMBER_COMPANY`, `MEMBER_COUNTY`, `MEMBER_DESIGNATED_MARKET_AREA` (202609+), `PLACEMENT_NAME`, `IMPRESSION_DEVICE_TYPE`, `EVENT_STAGE`; statistics adds `OBJECTIVE_TYPE` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)

**Metrics (field names exactly as in the schema)**
- Metric names for the portal's dashboard — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)

| Need | adAnalytics field(s) | Notes from the schema |
|---|---|---|
| Impressions | `impressions` | |
| Clicks | `clicks` | chargeable clicks; `landingPageClicks` = clicks to the landing page |
| Spend | `costInLocalCurrency`, `costInUsd` | BigDecimal; local = the account's currency |
| Conversions | `externalWebsiteConversions`, `externalWebsitePostClickConversions`, `externalWebsitePostViewConversions`, `conversionValueInLocalCurrency` | conversion value not available on demographic pivots |
| Leads | `oneClickLeads`, `oneClickLeadFormOpens`, `qualifiedLeads`, `costPerQualifiedLead`, `validWorkEmailLeads` | |
| Video | `videoViews`, `videoStarts`, `videoFirstQuartileCompletions`, `videoMidpointCompletions`, `videoThirdQuartileCompletions`, `videoCompletions`, `videoWatchTime`, `averageVideoWatchTime`, `fullScreenPlays` | a video view = at least 2 continuous seconds at 50% in view, or a click on the CTA; completion = 97-100% watched |
| Engagement | `totalEngagements`, `likes`, `reactions`, `comments`, `shares`, `follows`, `companyPageClicks`, `otherEngagements` | `viral*` variants exist for organic spill-over |
| Reach | `approximateMemberReach`, `audiencePenetration` (202411+) | reach: non-demographic pivots only, date range <= 92 days |
| Keys | `dateRange`, `pivotValues` | must be listed in `fields` to be returned |

- CTR, CPC, CPM and similar ratios are not adAnalytics fields; they are computed from the base metrics — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11)
- 202610 added `memberFollows` and `memberProfileClicks` metrics — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-11)

**Limits, freshness, retention**
- No pagination: "response is limited to 15,000 elements"; narrow the date range or facets if exceeded — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Data throttling: "Data limit for all queries over a 5 min interval: 45 million metric values"; exceeding returns 429 `TOO_MANY_REQUESTS`; very long URLs return 414 -> use query tunneling — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Retention: performance data 10 years; member demographic data 2 years; daily granularity for the last 6 months (older ranges with `timeGranularity=ALL` are rounded to month boundaries) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Freshness: performance metrics near real time; demographic pivots delayed 24-48 hours; `videoWatchTime` up to 48 hours — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Demographic pivots (`MEMBER_*`): approximate values, top 100 values per creative per day, minimum threshold of 3 events — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- An empty `elements` array is returned when there was no activity or the member lacks access to the entities — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Test ad accounts never serve and have no analytics data — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11)
- Privacy noise FAQ: daily queries may have noise (+/- 3) added per day, and "a minimum 3 threshold exists for reporting metrics such impressions, clicks, conversions, spend" — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/lms-faq?view=li-lms-2026-11)
- Reporting errors: 400 `MISSING_FIELD`, `INVALID_VALUE_FOR_FIELD`, `START_DATE_AFTER_END_DATE`, `DATE_TOO_EARLY`; 403 `USER_NOT_AUTHORIZED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)

**Conversion tracking prerequisites**
- Insight Tag must exist for the account (`POST https://api.linkedin.com/rest/insightTags` with `{"sponsoredAccounts":["urn:li:sponsoredAccount:{id}"]}` -> 201, or fetch via `GET /rest/insightTags?q=account&account=...`) and the returned `tag` JavaScript must be installed on the advertiser's site; installation can be checked with `GET /rest/insightTagDomains?q=account&account=...` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Conversion rule: `POST https://api.linkedin.com/rest/conversions` with `name`, `account`, `type` (`ADD_TO_CART`, `DOWNLOAD`, `INSTALL`, `KEY_PAGE_VIEW`, `LEAD`, `PURCHASE`, `SIGN_UP`, `OTHER`), `attributionType` (default `LAST_TOUCH_BY_CAMPAIGN`; or `LAST_TOUCH_BY_CONVERSION`), `postClickAttributionWindowSize` (default 30; allowed 1, 7, 30), `viewThroughAttributionWindowSize` (default 7; allowed 1, 7, 30), `enabled` (default true), `value{currencyCode, amount}`, `valueType` (default `DYNAMIC`; `FIXED`, `NO_VALUE`), `urlMatchRuleExpression` (list of lists of `{matchType: EXACT|STARTS_WITH|CONTAINS, matchValue}`; omit for event-specific conversions) — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- A conversion only counts for campaigns it is associated with: `PUT https://api.linkedin.com/rest/campaignConversions/(campaign:urn%3Ali%3AsponsoredCampaign%3A{id},conversion:urn%3Alla%3AllaPartnerConversion%3A{id})` -> 204; list with `GET https://api.linkedin.com/rest/campaignConversions?q=campaigns&campaigns=List(urn%3Ali%3AsponsoredCampaign%3A{id})`; or create the rule with `?autoAssociationType=ALL_CAMPAIGNS|OBJECTIVE_BASED` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversion-tracking?view=li-lms-2026-11)
- Break conversions down per rule with `pivot=CONVERSION` — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11)
- Dynamic UTM parameters can be set at campaign level (and ad-account level from 202608) and are appended to creative landing page URLs without triggering re-review; not supported for Conversation and Message Ads — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/dynamic-utm-tracking?view=li-lms-2026-11)

**Status polling alongside metrics**
- Campaign `status` + `servingStatuses` and creative `intendedStatus` + `isServing` + `review.status` + `servingHoldReasons` are read from the campaign/creative GET endpoints (section 8), not from adAnalytics — [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11) [Source](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11)

### Inferences
- Recommended dashboard query: `q=analytics`, `pivot=CAMPAIGN` (or `CREATIVE`), `timeGranularity=DAILY`, `campaigns=List(...)` (or `accounts=List(...)`), explicit `fields=impressions,clicks,landingPageClicks,costInLocalCurrency,externalWebsiteConversions,oneClickLeads,videoViews,totalEngagements,dateRange,pivotValues`; compute CTR = clicks/impressions, CPC = cost/clicks, CPM = cost/impressions x 1000 client-side.
- Poll a few times per day at most; treat the last 48 hours as provisional (conversions attributed up to 30 days after click arrive late; demographic and watch-time data lag).
- Use `costInLocalCurrency` (account currency) for display; the account currency is cached at onboarding.
- Batch many campaigns in one call (`campaigns=List(a,b,c)` with `pivot=CAMPAIGN`) and split when the 15,000-element cap is approached (campaigns x days).

### Gaps
- Neither finder's parameter table lists a `creatives` facet (only `shares`, `campaigns`, `campaignGroups`, `accounts`, `companies`); creative-level numbers are documented via `pivot=CREATIVE` with a campaign/account facet.
- No documented maximum number of URNs per facet list, and no documented maximum date span for `DAILY` beyond the 6-month daily retention.
- Exact latency of conversion metrics (`externalWebsiteConversions`) is not stated separately from "near real time" performance data.
- The docs table marks `fields` as required but samples without `fields` succeed (defaults to impressions and clicks) — treat as "effectively required to get anything else".
- Required-ness of individual conversion-rule fields is not tabulated (no Required column on the conversions schema).
- Whether reporting days can be shifted to an account time zone: not available — the docs only say UTC.

---

## Snapchat — 1. Connection flow

### Takeaway
OAuth 2.0 authorization-code flow gives a 60-minute access token and a non-expiring refresh token tied to one Snapchat user; after consent the app calls `GET /v1/me` and `GET /v1/me/organizations?with_ad_accounts=true`, lets the user pick one ad account, then fetches and stores the ad account record, its pixel, its funding sources and a public profile id. The public profile id is mandatory for creatives and is listed through a separate host (`businessapi.snapchat.com`) whose Public Profile API is allowlist-only.

### Cited Findings

**Authorization and tokens**
- Authorize: `GET https://accounts.snapchat.com/login/oauth2/authorize` with `client_id`, `redirect_uri` (URL-encoded, must match the OAuth app), `response_type=code`, `scope`, optional `state`; scopes `snapchat-marketing-api`, `snapchat-offline-conversions-api`, `snapchat-profile-api`, passed as a space-separated list — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- Code exchange: `POST https://accounts.snapchat.com/login/oauth2/access_token` with form fields `grant_type=authorization_code`, `client_id`, `client_secret`, `code`, `redirect_uri`; response `{"expires_in": 3600, "token_type": "Bearer", "refresh_token": "...", "access_token": "..."}` — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- Refresh request shape: `POST https://accounts.snapchat.com/login/oauth2/access_token` with form fields `refresh_token`, `client_id`, `client_secret`, `grant_type=refresh_token`; response `{"access_token": "...", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "...", "scope": "snapchat-marketing-api"}` — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- An expired token returns `401 Unauthorized` with header `WWW-Authenticate: Bearer error="invalid_token", error_description="The access token expired"`; the documented pattern is refresh and retry — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- "The refresh token does not expire, but will cease to function if the user it is tied to has their access removed" — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- The access token is specific to the Snapchat account; ad accounts added or removed later are reflected without new tokens, but a user added to a new organization must first accept the email invitation — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- A user revokes an app at `https://accounts.snapchat.com/accounts/oauth2/apps` (Manage Apps) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- The OAuth app itself is created in Snap Business Manager under Business Details by an Organization Admin; `client_secret` is shown only at creation; `redirect_uri` cannot be edited afterwards (a new app is needed) and should be an SSL-hosted URL — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)

**Objects to fetch after consent**
- `GET https://adsapi.snapchat.com/v1/me` returns `me` with `id`, `email`, `organization_id`, `display_name`, `snapchat_username`, `member_status` — [Source](https://developers.snap.com/marketing-api/Ads-API/user)
- `GET https://adsapi.snapchat.com/v1/me/organizations?with_ad_accounts=true` returns every organization the user can access (`id`, `name`, `country`, `type`, `state`, `is_agency`, `roles`, `my_member_id`, `my_display_name`, `my_invited_email`) and under each an `ad_accounts` array with `id`, `name`, `type`, `status`, `currency`, `timezone`, and `roles` (the role the user holds in that ad account, for example `["admin"]`, `["reports"]`, `["creative"]`) — [Source](https://developers.snap.com/marketing-api/Ads-API/organizations)
- `GET /v1/organizations/{organization_id}/adaccounts` lists ad accounts of an organization; `GET /v1/adaccounts/{ad_account_id}` returns one; paginated with `limit` (50 to 1000) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- Ad account attributes (creation table; the fields returned on read) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)

| Attribute | Required (on create) | Possible values / note |
|---|---|---|
| `id` | returned | ad account id, parent for media, creatives, campaigns |
| `name` | R | |
| `organization_id` | R | |
| `advertiser` | R | name of the advertiser |
| `advertiser_organization_id` | read-only | |
| `currency` | R | AUD, DKK, CAD, EUR, GBP, NOK, SEK, USD (the bid table on the ad squad page lists more currencies) |
| `timezone` | R | IANA names (for example Europe/Istanbul, Europe/London, America/Los_Angeles, UTC); "All our timings are stored in UTC which means you are required to add/remove hours to make up a full 24 hours when using the DAY granularity" |
| `type` | R | DIRECT, PARTNER |
| `billing_type` | R | IO, REVOLVING |
| `funding_source_ids` | R | array of funding source ids |
| `billing_center_id` | appears in examples and in the updatable list (R there) | |
| `lifetime_spend_cap_micro` | O; "Required if billing_type is set to IO" | |
| `status` | appears in examples (ACTIVE, PENDING) | not in the attribute table |
| `paying_advertiser_name` | O; "required if the Ad Account will contain political/advocacy ads" | max 32 characters |
| `regulations.restricted_delivery_signals` | O; "Required if the Ad Account will contain ads for Credit, Housing or Employment, this attribute is immutable once set to true" | true |
| `agency_representing_client` | R | true/false |
| `client_based_in_country`, `client_paying_invoices`, `agency_client_metadata` | O; required if `agency_representing_client` is true and the advertiser is based in France or targets France | FR; true/false; object with name, email, address_line_1, city, administrative_district_level_1, country, zipcode, tax_id |
| `test` | O | true = test ad account that "can never serve live ads" |
| `delivery_status` | Read-only | |

- Funding sources: `GET /v1/organizations/{organization_id}/fundingsources` and `GET /v1/fundingsources/{funding_source_id}`; attributes `id`, `type` (LINE_OF_CREDIT, CREDIT_CARD, COUPON, PAYPAL), `status` (ACTIVE, REDEEMED, SPENT, EXPIRED, DELETED), `currency`, `total_budget_micro`, `budget_spent_micro`, `available_credit_micro`, card fields (`card_type`, `name`, `last_4`, `expiration_year`, `expiration_month`, `daily_spend_limit_micro`), coupon fields (`value_micro`, `start_date`, `end_date`), `email` (PayPal) — [Source](https://developers.snap.com/marketing-api/Ads-API/funding-sources)
- Snap Pixel: `GET /v1/adaccounts/{ad_account_id}/pixels` ("retrieves the pixel associated with the specified Ad Account") and `GET /v1/organizations/{organization_id}/pixels` (all pixels of the organization); pixel fields `id`, `name`, `status`, `effective_status`, `ad_account_id` or `organization_id`, `pixel_javascript` (the install snippet), `visible_to` — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- Pixel domains: `GET /v1/pixels/{pixel-id}/domains/stats` "retrieves the domains that have fired the pixel in the past 7 days" (`domain_name`, `total_events`); `GET /v1/pixels/{pixel-id}/stats` with required `start_time`, `end_time`, `granularity` (DAY, HOUR), `domain`, `fields` (EVENT_TYPE, OS_TYPE, BROWSER_TYPE) returns event counts per event type for a domain, looking back 28 days — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- Pixel goal eligibility: `GET /v1/pixels/{pixel_id}/campaign_eligibilities?ad_account_id={id}` lists which optimization goals and conversion windows the pixel may use — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Pixels (and public profiles, catalogs, mobile apps) shared with an ad account from another organization are listed with `GET https://businessapi.snapchat.com/v1/adaccounts/{ad_account_id}/sharing_policies?shared_resource_types=public_profiles,pixels,catalogs,mobile_apps` — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/ProfileAssetManagement)

**Public profile**
- A public profile is mandatory for creatives: `profile_properties` is R on the creative and `profile_properties.profile_id` is R inside it — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "Effective February 26th, 2024, we are requiring Public Profile usage in ads via the Marketing API" — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- The creatives page points to the Public Profile API to find profiles: "The Sharing Policies endpoint in the Public Profile API can be used to list all the Public Profiles that are available for an Ad Account/Organization" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- List profiles of an organization: `GET https://businessapi.snapchat.com/v1/organizations/{organization_id}/public_profiles` (`limit` default 10, `cursor`); "will return all Profiles that the user has permission to access in the designated Organization ID"; without membership it fails with AUTHORIZATION_PERMISSION_DENIED — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/Profiles)
- Single profile: `GET https://businessapi.snapchat.com/v1/public_profiles/{profile_id}`; own profile from the token: `GET https://businessapi.snapchat.com/v1/public_profiles/my_profile` (token must be generated with the `snapchat-profile-api` scope) — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/Profiles)
- Profile fields worth storing: `id`, `organization_id`, `display_name`, `snap_user_name`, `logo_urls` (`original_logo_url` etc.), `profile_tier` (TIER_UNKNOWN, TIER_STANDARD, TIER_PUBLIC, TIER_PUBLIC_OFFICIAL), `internal_profile_category` (UNKNOWN, BUSINESS, PERSON, PUBLISHER), `category`; "Snap public profile APIs are read only" — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/Profiles)
- "The Public Profile API is currently allowlist only. Once you have created your OAuth app, send just the client ID to your Snap contact, and they will coordinate allowlisting your app"; a non-allowlisted client gets 403 AUTHORIZATION_PERMISSION_DENIED; the OAuth app must be created in Business Manager, not the Developer Portal — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/GetStarted)

**Roles the connecting user needs**
- Organization roles: `admin` (everything in the organization and all ad accounts), `business_admin`, `data_admin` (reporting only), `agency_admin`, `member` (prerequisite for ad account roles) — [Source](https://developers.snap.com/marketing-api/Ads-API/roles)
- Ad account roles: `admin` ("Admin access to everything in the Ad Account"), `creative` ("full control of Creative and Media entities, and read access to all other entities"), `general` ("full control of sub-Ad Account level entities (Campaigns, Ad Squads, Ads)"), `reports` (read-only for reporting), `audience`, `agency_member` — [Source](https://developers.snap.com/marketing-api/Ads-API/roles)
- For reporting the user must be a member of the organization (invitation accepted), a member of the ad account, and hold the `reports` role (called Data Manager in Business Manager) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Roles can be read with `GET /v1/members/{member_id}/roles`, `GET /v1/organizations/{organization_id}/roles`, `GET /v1/adaccounts/{ad_account_id}/roles` — [Source](https://developers.snap.com/marketing-api/Ads-API/roles)
- A missing permission surfaces as `error_code` E3002 ("None of the requested actions ... can be authorized") or E3003 ("Resource can not be found", also used when the token has no access to the resource) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)

### Inferences
- Minimum stored connection record: `refresh_token` (encrypted), Snapchat user `id` and `email`, `organization_id`, `ad_account_id`, ad account `name`, `currency`, `timezone`, `status`, `type`, the user's `roles` for that ad account, `funding_source_ids`, `pixel_id` (optional, needed only for pixel goals and conversion reporting), `profile_id` plus `display_name` and logo URL, and whether `regulations.restricted_delivery_signals` or `paying_advertiser_name` is set on the account.
- Request both `snapchat-marketing-api` and `snapchat-profile-api` scopes at consent so the public profile list call can be made with the same token.
- A user who must both upload creatives and create campaigns needs ad account role `admin`; `creative` alone cannot create campaigns/ad squads/ads and `general` is described only for campaigns/ad squads/ads. The `roles` array returned by `/v1/me/organizations?with_ad_accounts=true` can be used to block accounts where the user is only `reports`.
- Ad account `currency` and `timezone` drive every later conversion: micro-currency amounts, bid limits, and DAY-granularity reporting boundaries, so they must be stored per account, not per user.
- If the app is not allowlisted for the Public Profile API, the fallback is asking the user to paste the Public Profile ID; the docs give no Ads API (`adsapi.snapchat.com`) endpoint that lists profiles.

### Gaps
- No documented endpoint on `adsapi.snapchat.com` returns the public profile(s) linked to an ad account, and the ad account attribute table has no `profile` field; whether the sharing-policies and organization public-profile endpoints work for an app that is not allowlisted for the Public Profile API could not be confirmed.
- The docs do not state which ad account role is the minimum for creating media/creatives plus campaigns in one flow; the role descriptions are the only source.
- The ad account `status` enum is not listed (examples show ACTIVE and PENDING only).
- `paying_advertiser_name` is documented only for political/advocacy advertising; the docs contain no EU Digital Services Act payer/beneficiary field for ad accounts, campaigns or ads.
- Pixel "domains" are only exposed as domains that fired in the past 7 days; there is no documented list of verified or configured domains.
- The `GET /v1/adaccounts/{id}/pixels` text says "the pixel" (singular) while the organization endpoint returns many; whether an ad account can return several pixels is not stated.

## Snapchat — 2. One-time prerequisites the API cannot do

### Takeaway
Before the portal can publish anything, the customer must already have, created by hand in Snap Business Manager / Ads Manager: a Snapchat login that has accepted its invitation to an Organization, a funding source attached to an ad account, a Public Profile, and (for conversion goals) a Snap Pixel installed on the website. The API can read all of these and can create ad accounts, but it has no endpoints to create organizations, funding sources, billing centers, pixels or public profiles.

### Cited Findings

**Must be done in Snap's own UI**
- Organization: "The only way to set up an Organization is to sign up for a Business account with Snap Business Manager" — [Source](https://developers.snap.com/marketing-api/Ads-API/organizations)
- Quick-start prerequisites: "An OAuth app created in Snap Business Manager (requires Organization Admin role)", "Your app's client_id and client_secret", "An Organization, Funding Source, and Ad Account set up in Business Manager" — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)
- Funding source / payment method: only GET endpoints exist; "Funding sources using credit cards and PayPal can be set up using Business Manager"; "The Partner Manager team creates all other types of Funding Sources on behalf of partners and advertisers" — [Source](https://developers.snap.com/marketing-api/Ads-API/funding-sources)
- Linking payment to the account: "Assigning funding sources to ad accounts can be done in Business Manager. Please reach out to your partner manager for further assistance" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- Billing centers: "Billing Centers can only be created via Snap Business Manager" — [Source](https://developers.snap.com/marketing-api/Ads-API/billing-centers)
- Snap Pixel creation: "You can create a Snap Pixel for your Ad Account on Ad Manager"; the API only reads pixels and updates the pixel `name` — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- Pixel installation on the website: "Please check Business Help Center for steps to implement the pixel on your website"; the API returns the snippet in `pixel_javascript` but cannot install it — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- Public Profile: "Snap public profile APIs are read only" (no create endpoint), yet `profile_properties.profile_id` is required on every creative — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/Profiles)
- Public Profile requirement date: "Effective February 26th, 2024, we are requiring Public Profile usage in ads via the Marketing API" — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Membership: a user added to a new Organization "will need to accept the invitation in the Welcome email" before the token can see it; roles are assigned by an Organization Admin in Business Manager (or via the members/roles API) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)

**Portal vendor's own one-time setup**
- The OAuth app is created under Business Details in Business Manager by an Organization Admin, who must "agree to the Snap Developer Terms and the Snap Business Tools Terms"; a name and `redirect_uri` are required and the redirect URI cannot be edited later — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- Public Profile API access is by allowlist: "send just the client ID to your Snap contact, and they will coordinate allowlisting your app"; the OAuth app must come from Business Manager, not the Developer Portal — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/GetStarted)

**Regulatory fields that are set once on the ad account**
- `paying_advertiser_name` (max 32 characters): O, "required if the Ad Account will contain political/advocacy ads"; on ads it "is inherited from the Ad Account entity and is immutable" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- `regulations: {"restricted_delivery_signals": true}`: "Required if the Ad Account will contain ads for Credit, Housing or Employment, this attribute is immutable once set to true"; it "has to be activated at Ad Account level first or it cannot be used at Campaign level" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- France agency rule: `agency_representing_client` R (true/false); when true and the advertiser is based in or targets France, `client_based_in_country`, `client_paying_invoices` and `agency_client_metadata` (name, email, address, tax id) are required — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- EU Digital Services Act handling in the API is by targeting restriction, not by a payer/beneficiary field: for 13-17 audiences in the EU and UK, gender, interest and customer-list targeting and several goals are unavailable (effective 25 August 2023) — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)

**What the API can do (so it is not a manual prerequisite)**
- Ad accounts can be created and updated through `POST` / `PUT /v1/organizations/{organization_id}/adaccounts` (needs `funding_source_ids`, `billing_type`, `currency`, `timezone`, `advertiser`, `type`, `agency_representing_client`), given sufficient organization permissions — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- Lead generation forms are created by API (`POST /v1/adaccounts/{ad_account_id}/lead_generation_forms`); no Ads Manager step is needed — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- Pixels and public profiles owned by another organization can be shared to an ad account with sharing policies (`resource_type` pixels, public_profiles, catalogs, mobile_apps) — [Source](https://developers.snap.com/marketing-api/Public-Profile-API/ProfileAssetManagement)

### Inferences
- Onboarding checklist the portal should verify by API right after consent, with a blocking message when a check fails: (1) at least one organization and ad account visible with role `admin` (or `general` plus `creative`); (2) ad account `status` ACTIVE and `funding_source_ids` non-empty with a funding source in status ACTIVE; (3) at least one public profile retrievable (or entered manually); (4) for sales/conversion campaigns, a pixel returned by `GET /v1/adaccounts/{id}/pixels` that has fired on the destination domain in the past 7 days (`/domains/stats`).
- Currency and timezone are chosen when the ad account is created and are not in the ad account's documented updatable list, so the portal should treat them as fixed properties of the connection.
- If the customer advertises in political, housing, credit or employment categories, the ad account flags must be set before campaign creation; a general-purpose portal can simply detect these flags and refuse unsupported categories.
- The Conversions API (scope `snapchat-offline-conversions-api`) is an alternative signal source, but the web conversion goals in the ad squad still reference a `pixel_id`, so a pixel entity must exist either way.

### Gaps
- Business verification: none of the API pages read mention a business-verification step or a verification status field on the organization or ad account; whether Snap requires verification before ads serve in particular markets could not be confirmed from the API docs.
- No EU DSA "payer / beneficiary" attribute exists in the ad account, campaign, ad squad or ad tables; whether Snap collects this elsewhere (Business Manager) is not documented in the API reference.
- The exact Business Manager steps to create a Public Profile and link it to an ad account were not read (Business Help Center content, not API docs).
- Whether a brand-new ad account must accept additional terms or complete billing details in the UI before API-created campaigns can serve is not stated (`accepted_term_version` appears on the organization object without explanation).
- Whether ad account `currency` and `timezone` are immutable is not stated explicitly; they are absent from the ad accounts page's "Attributes that can be updated" table (name, advertiser, billing_center_id, lifetime_spend_cap_micro, regulations.restricted_delivery_signals, agency_representing_client, paying_advertiser_name, client_paying_invoices, client_based_in_country, agency_client_metadata).
- Pixel domain verification or allow-listing requirements are not mentioned in the pixel API page.

## Snapchat — 3. Creation call chain

### Takeaway
Six calls in dependency order: create media entity, upload file, create creative (WEB_VIEW, needs `profile_properties.profile_id`), create campaign (`objective_v2_properties`), create ad squad (targeting, budget, bid, goal, pixel), create ad (type REMOTE_WEBPAGE linking creative to ad squad). Every write uses a plural-keyed array envelope and returns `request_status` plus a per-item `sub_request_status`; the ad squad table is the only place where budget, bid, goal, targeting and placement are required.

### Cited Findings

**Conventions**
- Base URL is `https://adsapi.snapchat.com/v1`; every request carries `Authorization: Bearer {access_token}` — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)
- Create pattern is `POST /v1/{PLURAL_PARENT_ENTITY_NAME}/{PARENT_ENTITY_ID}/{PLURAL_ENTITY_NAME}`; creates are bulk: several objects sharing the same parent can be sent in one POST — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Request envelope is a JSON object whose key is the plural entity name holding an array of objects: `{"campaigns":[{...}]}`, `{"adsquads":[{...}]}`, `{"media":[{...}]}`, `{"creatives":[{...}]}`, `{"ads":[{...}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)
- Response envelope: top-level `request_status`, `request_id`, then the plural key holding an array of `{ "sub_request_status": ..., "<singular entity>": {...} }` (for example `"campaigns":[{"sub_request_status":"SUCCESS","campaign":{...}}]`); a failed item carries `sub_request_error_reason` instead of the entity — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Per-request create/update limits: Creative 10, Media 10, Campaign 30, Ad Squad 30, Ad 30, Ad Account 15, Organization 15, Segments 15 — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- The quick-start orders the steps: find organization and ad account, create media, upload video, create creative, create campaign, create ad squad, create ad — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)
- Example responses on the pages show `request_status` / `sub_request_status` values in both cases (`"success"` and `"SUCCESS"`), and a `"PARTIAL"` value for partially successful batches — [Source](https://developers.snap.com/marketing-api/Ads-API/media)

**Step 1 — Media entity: `POST /v1/adaccounts/{ad_account_id}/media`**
- Attribute table as documented — [Source](https://developers.snap.com/marketing-api/Ads-API/media)

| Attribute | Required | Possible values |
|---|---|---|
| `name` | R | |
| `type` | R | VIDEO, IMAGE, LENS_PACKAGE, PLAYABLE |
| `ad_account_id` | R | |
| `ai_content_source` | O | USER_AI_GEN (user self-declaration that the media is AI-generated or AI-modified); SNAP_AI_GENERATED is set only by Snap and cannot be set through the API |
| `media_status` | READ-ONLY | PENDING_UPLOAD, READY |
| `download_link` | READ-ONLY | |
| `media_usages` | READ-ONLY | array, includes "TOP_SNAP" |

- Example request from the docs: `{"media": [{"name":"Media A - Video", "type":"VIDEO","ad_account_id":"8adc3db7-8148-4fbf-999c-8d2266369d74"}]}`; the response returns the media `id` with `"media_status": "PENDING_UPLOAD"` — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Image example from the docs: `{"media": [{"name":"AI Generated Image 9:16 - 1080x1920", "type":"IMAGE","ad_account_id":"...","ai_content_source": "USER_AI_GEN"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- The AI self-declaration can be added or removed later with `PATCH /v1/media/ai_content_source` and body `{"ai_content_source":[{"media_id":"...","ai_content_source":"USER_AI_GEN"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/media)

**Step 2 — Upload the file: `POST /v1/media/{media_id}/upload`**
- Simple upload is `multipart/form-data` (not `application/json`) with one form part named `file`; example `curl -X POST -H 'content-type: multipart/form-data' -F 'file=@"/files/MOV_1808.mov";filename="MOV_1808.mov"' .../v1/media/{media_id}/upload`; the response is `{"result": {..., "media_status": "READY", "file_name": ...}, "request_status": ..., "request_id": ...}` (note the `result` key, not the plural envelope) — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Simple upload limit is 32 MB for video; "Files larger than 32MB need to be uploaded in chunks. Each chunk has a maximum size of 32MB and there is a limit of 32 chunks. Hence, the maximum size is 1GB." — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Chunked upload v2, three calls, all `multipart/form-data`: (a) `POST /v1/media/{media_id}/multipart-upload-v2?action=INIT` with form fields `file_name`, `file_size` (bytes, max 1 GB), `number_of_parts`; response returns `upload_id`, `add_path`, `finalize_path`; (b) `POST https://adsapi.snapchat.com + add_path` with `file`, `part_number`, `upload_id` (parts may be sent in any order or in parallel); (c) `POST https://adsapi.snapchat.com + finalize_path` with `upload_id`, only after all parts finished — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- The `add_path` in the documented example carries a region prefix (`/us/v1/media/{id}/multipart-upload-v2?action=ADD`), so the path must be taken from the INIT response rather than constructed — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Read back with `GET /v1/media/{media_id}`; preview link `GET /v1/media/{media_id}/preview` (VIDEO/IMAGE), thumbnail `GET /v1/media/{media_id}/thumbnail` (VIDEO only) — [Source](https://developers.snap.com/marketing-api/Ads-API/media)

**Step 3 — Creative: `POST /v1/adaccounts/{ad_account_id}/creatives`**
- General creative attribute table (rows relevant to Snap Ads) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

| Attribute | Required (general table) | Possible values / note |
|---|---|---|
| `ad_account_id` | R | |
| `name` | R | max length 375 characters |
| `type` | R | SNAP_AD, APP_INSTALL, WEB_VIEW, DEEP_LINK, AD_TO_LENS, AD_TO_CALL, AD_TO_MESSAGE, PREVIEW, COMPOSITE, LENS, LENS_WEB_VIEW, LENS_APP_INSTALL, LENS_DEEP_LINK, COLLECTION, LEAD_GENERATION |
| `headline` | R | max length 34 characters ("displayed under brand name") |
| `top_snap_media_id` | R | media id |
| `profile_properties` | R | `{"profile_id": "<public profile id>"}`; `profile_id` is R inside it |
| `brand_name` | O | max length 32 characters; "when a profile_properties are attached the brand_name becomes optional as the Public Profile name is used instead, if brand_name used it will overwrite the Public Profile name" |
| `call_to_action` | O | per creative type, see CTA mapping in section 4 |
| `shareable` | O | true (default), false |
| `top_snap_crop_position` | O | OPTIMIZED (default), MIDDLE, TOP, BOTTOM |
| `favorite_display_mode` | O | SHOW, HIDE |
| `cta_color_display_mode` | O | DEFAULT_COLOR, AUTO_COLOR_DETECTION (prerequisite: `profile_properties` with a `profile_id`) |
| `forced_view_eligibility` | O | FULL_DURATION, SIX_SECONDS, NONE (commercials) |
| `ad_product` | Required only for R&F (reach and frequency) creatives | SNAP_AD (default), LENS, FILTER |
| `web_view_properties` | R for type WEB_VIEW | see below |
| `lead_generation_form_id` | R for type LEAD_GENERATION | |
| `chat_properties` | O | only for WEB_VIEW, APP_INSTALL, COMPOSITE (Sponsored Snaps) |
| `offer_disclaimer_id`, `stickers` | O | |
| `preview_creative_id` | R (for Story Ads) | |

- WEB_VIEW ("Snap Ad with Web View attachment") table: `ad_account_id` R, `brand_name` R (32 characters max), `headline` R (34 characters max), `name` R, `top_snap_media_id` R, `type` R = WEB_VIEW, `call_to_action` O, `shareable` O, `top_snap_crop_position` O, `forced_view_eligibility` O, `ar_extension_properties` O — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- `web_view_properties`: `url` R ("SSL enabled Web view URL", max length 2048 characters, macros `{{campaign.name}}`, `{{campaign.id}}`, `{{adSet.name}}`, `{{adSet.id}}`, `{{ad.id}}`, `{{creative.name}}`, `{{creative.headline}}`, `{{site_source_name}}` supported); `block_preload` O, true/false (default false) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "deep_link_urls no longer need to be specified. Deep links within a web view are now auto detected"; request examples for Sponsored Snaps still send `allow_snap_javascript_sdk`, `use_immersive_mode`, `deep_link_urls`, `web_browser_type` inside `web_view_properties`, but these are not in the attribute table — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Top-snap-only creative (type SNAP_AD) table: `ad_account_id` R, `profile_properties` R, `headline` R, `name` R, `top_snap_media_id` R, `type` R = SNAP_AD, `shareable` O, `top_snap_crop_position` O, `forced_view_eligibility` O; no `call_to_action` or `brand_name` row — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Since 26 February 2024 Public Profile usage is required in ads via the Marketing API: "your Creatives need to include the profile_properties attribute where a profile_id is to be used ... While including the profile_properties is required on creation, you will still be able to override the Profile name by using the brand_name attribute" — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Read-only creative fields seen in responses: `packaging_status` (examples show PENDING, IN_PROGRESS, SUCCESS), `review_status` (examples show PENDING_REVIEW, APPROVED; list filter also accepts DISAPPROVED), `review_status_details`, `render_type` (STATIC) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Documented WEB_VIEW create example (minimal, old): `{"creatives": [{"ad_account_id": "8adc3db7-...", "top_snap_media_id": "a7bee653-...", "name": "Creative WV", "type": "WEB_VIEW", "shareable": true, "call_to_action": "VIEW", "web_view_properties": {"url": "http://snapchat.com/ads"}}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Documented full WEB_VIEW body (from the update example, same shape plus `id`): `{"creatives":[{"ad_account_id":"12325ba6-...","brand_name":"Example Inc","headline":"For all Citrus Fans","web_view_properties":{"url":"https://www.example.com/intro?utm_source=snapchat&utm_medium=paidsocial&utm_campaign=2019_citrus","block_preload":true},"type":"WEB_VIEW","ad_product":"SNAP_AD","top_snap_media_id":"647e6398-...","top_snap_crop_position":"MIDDLE","name":"Citrus Creative","call_to_action":"LISTEN","shareable":true,"profile_properties":{"profile_id":"62cf5c50-..."}}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Creative preview without login: `GET /v1/creatives/{creative_id}/creative_preview` returns a `creative_preview_link` whose `creative_id`, `expires_at`, `signature` build `https://ad-preview.snapchat.com/?creative_id=...&expires_at=...&signature=...` (valid 90 days); `GET /v1/creatives/{creative_id}/snapcode` returns a Snapcode valid 7 days — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Creative Elements and Interaction Zones are used by Collection and Dynamic ads (button tiles in the bottom interaction area), not by a single image/video Snap Ad — [Source](https://developers.snap.com/marketing-api/Ads-API/media)

**Step 4 — Campaign: `POST /v1/adaccounts/{ad_account_id}/campaigns`**
- Campaign attribute table as documented — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

| Attribute | Required | Possible values / note |
|---|---|---|
| `ad_account_id` | R | |
| `name` | R | max length 375 characters |
| `status` | R | ACTIVE, PAUSED |
| `start_time` | R | ISO 8601 |
| `end_time` | O | must be after `start_time` |
| `daily_budget_micro` | O | "Daily Spend Cap"; editable-attributes table: integer >= 20,000,000 |
| `lifetime_spend_cap_micro` | O | editable-attributes table: integer >= 20,000,000 |
| `objective_v2_properties` | O | object, see next row |
| `objective_v2_properties.objective_v2_type` | O | AWARENESS_AND_ENGAGEMENT, SALES, TRAFFIC, APP_PROMOTION, LEADS |
| `objective_v2_properties.promotion_type` | O | PROMOTE_PLACES, PROMOTE_SHOWS, APP_INSTALL, APP_REENGAGEMENT |
| `objective` (legacy) | O | BRAND_AWARENESS (default), APP_CONVERSION, APP_INSTALL, CATALOG_SALES, ENGAGEMENT, LEAD_GENERATION, VIDEO_VIEW, WEB_CONVERSION, PROMOTE_STORIES, PROMOTE_PLACES |
| `buy_model` | O | AUCTION (default), RESERVED |
| `reserved_type` | O | REACH_AND_FREQUENCY (reach and frequency only) |
| `measurement_spec` | R only for tracking installs for campaigns containing ad types APP_INSTALL, DEEP_LINK, STORY (swiping to those), LENS_APP_INSTALL, LENS_DEEP_LINK | `{"ios_app_id":"1234", "android_app_url":"com.snapchat.android"}` |
| `regulations.restricted_delivery_signals` | Required for campaigns running ads for Credit, Housing, Employment (must first be activated on the ad account) | `{ "restricted_delivery_signals": true }` |
| `regulations.candidate_ballot_information` | O, "may be required in certain states" (needs `paying_advertiser_name` on the ad account) | string |
| `mobile_app_properties` | O | app campaigns only |
| `pacing_level` | Optional | AD_SQUAD, CAMPAIGN (CAMPAIGN = Smart Budgets) |
| `shared_properties` | O; R when `pacing_level` is CAMPAIGN | Smart Budgets rule set |
| `product_properties` | O | catalog for Dynamic Ads |
| `delivery_status`, `deleted`, `auto_bid_max_bid_micro` | Read-only | |

- Objective V2: "The new Campaign level attribute objective_v2_properties replaces the objective attribute"; it "is optional, just as the objective attribute was, and is used only for the business logic surfaced by Snap Ads Manager, determining the Optimization Goal options available to Ad Squads" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- "In 2025 the API will reject requests to create Campaigns with an objective value, applications will need to provide an objective_v2_properties attribute or leave out the objective and the objective_v2_properties attributes" — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- The campaigns page instead describes a translator service from 21 March 2025 that applies an `objective_v2_properties` value automatically to campaigns created with only `objective` (for example WEB_VIEW -> TRAFFIC, WEB_CONVERSION -> SALES, LEAD_GENERATION -> LEADS, BRAND_AWARENESS -> AWARENESS_AND_ENGAGEMENT, VIDEO_VIEW -> TRAFFIC) — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Responses still return a legacy `objective` string next to `objective_v2_properties` (for example `"objective": "BRAND_AWARENESS"` with `objective_v2_type` AWARENESS_AND_ENGAGEMENT; other examples show `"objective": "SALES"` or `"WEB_CONVERSION"` with `objective_v2_type` SALES), plus `creation_state: "PUBLISHED"` and `pacing_properties_version` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Documented create example: `{"campaigns":[{"name":"Badger Tunneling Campaign","ad_account_id":"22225ba6-...","status":"ACTIVE","start_time":"2025-11-22T21:42:02.392Z","buy_model":"AUCTION","creation_state":"PUBLISHED","objective_v2_properties":{"objective_v2_type":"AWARENESS_AND_ENGAGEMENT"}}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Business logic table (objective V2 plus conversion location -> optimization goals offered by Ads Manager), web rows — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

| `objective_v2_type` | conversion_location | Optimization goals |
|---|---|---|
| TRAFFIC | WEB | SWIPES, PIXEL_PAGE_VIEW, LANDING_PAGE_VIEW |
| TRAFFIC | PUBLIC_PROFILE, CALL, TEXT | IMPRESSIONS, SWIPES |
| SALES | WEB | SWIPES, STORY_OPENS, PIXEL_PURCHASE, PIXEL_SIGNUP, PIXEL_ADD_TO_CART, PIXEL_PAGE_VIEW, LANDING_PAGE_VIEW |
| AWARENESS_AND_ENGAGEMENT | - | IMPRESSIONS, SWIPES, STORY_OPENS, USES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC |
| LEADS | WEB | SWIPES, STORY_OPENS, PIXEL_SIGN_UP (spelled so in this table), LANDING_PAGE_VIEW |
| LEADS | LEAD_FORM | SWIPES, LEAD_FORM_SUBMISSIONS |
| LEADS | CALL, TEXT | IMPRESSIONS, SWIPES |

- The page states "There is a limit of 100 campaigns in an Ad Account" (the sentence sits in the Update a Campaign section) — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

**Step 5 — Ad Squad: `POST /v1/campaigns/{campaign_id}/adsquads`**
- Ad squad attribute table as documented — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

| Attribute | Required | Possible values / note |
|---|---|---|
| `campaign_id` | R | |
| `name` | R | max length 375 characters |
| `type` | R | SNAP_ADS, LENS, FILTER |
| `placement_v2` | R | object; `config` R: AUTOMATIC, CUSTOM |
| `optimization_goal` | R | IMPRESSIONS, SWIPES, APP_INSTALLS, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, USES, STORY_OPENS, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, LANDING_PAGE_VIEW, LEAD_FORM_SUBMISSIONS, PIXEL_PURCHASE, PIXEL_SIGNUP, APP_ADD_TO_CART, APP_PURCHASE, APP_SIGNUP |
| `bid_strategy` | R | AUTO_BID, LOWEST_COST_WITH_MAX_BID, MIN_ROAS (deprecated 10 February 2025), TARGET_COST |
| `bid_micro` | R in the main table; editable table: "required if bid_strategy is lowest_cost_with_max_bid or target_cost, if AUTO_BID this value is optional" | currency-specific min/max, see section 6 |
| `roas_value_micro` | R if bid strategy = MIN_ROAS (deprecated) | 10000 to 100000000 |
| `billing_event` | R | IMPRESSION |
| `targeting` | R | targeting spec, `geos` R inside it (section 5) |
| `delivery_constraint` | R | DAILY_BUDGET (with `daily_budget_micro`), LIFETIME_BUDGET (with `lifetime_budget_micro`), REACH_AND_FREQUENCY |
| `daily_budget_micro` | "one of daily_budget_micro or lifetime_budget_micro must be set" | "Minimum value 5000000 across all supported currencies" |
| `lifetime_budget_micro` | "one of lifetime_budget_micro or daily_budget_micro must be set" | |
| `start_time` | O | |
| `end_time` | O | |
| `status` | O | ACTIVE, PAUSED |
| `pixel_id` | O | "To track conversions, the pixel_id parameter must be set in the Ad Squad creation call" (pixel page) |
| `conversion_window` | O | SWIPE_28DAY_VIEW_1DAY (default), SWIPE_7DAY |
| `pacing_type` | O | STANDARD (default), ACCELERATED |
| `child_ad_type` | O | SNAP_AD, LONGFORM_VIDEO, APP_INSTALL, REMOTE_WEBPAGE, DEEP_LINK, STORY, AD_TO_LENS, AD_TO_CALL, AD_TO_MESSAGE, FILTER, LENS, LENS_WEB_VIEW, LENS_APP_INSTALL, LENS_DEEP_LINK, LENS_LONGFORM_VIDEO, COLLECTION; "if not set this value will be set automatically once an Ad has been added under the Ad Squad, at that point the attribute becomes immutable" |
| `forced_view_setting` | O | FULL_DURATION, SIX_SECONDS, NONE (commercials) |
| `brand_safety_config` | O | `{"inventory_option":"FULL_INVENTORY"}` or `"LIMITED_INVENTORY"`; undefined behaves as FULL_INVENTORY |
| `cap_and_exclusion_config` | O | frequency cap; blocks multi-format delivery in auction campaigns |
| `ad_scheduling_config` | O | day parting; requires `lifetime_budget_micro` |
| `measurement_provider_names` | O | DOUBLEVERIFY |
| `event_sources` | O / required for SKAdNetwork enrollment | Snap App ID |
| `campaign_budget_optimization_properties` | O | only with Smart Budgets |
| `delivery_status`, `skadnetwork_properties.status`, `deleted`, `separated_types` | Read-only | |

- Pixel association: "To track conversions, the pixel_id parameter must be set in the Ad Squad creation call" — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- `placement_v2` spec: `config` R (AUTOMATIC, CUSTOM); `platforms` O (SNAPCHAT); `snapchat_positions` (INTERSTITIAL_USER, INTERSTITIAL_CONTENT, INTERSTITIAL_SPOTLIGHT, INSTREAM, PUBLIC_STORIES_INSTREAM, CHAT_FEED, FEED, CAMERA); `inclusion` / `exclusion` O (`{"content_types":[...]}`, only with INSTREAM). AUTOMATIC: "none of the other properties in placement_v2 can be provided". CUSTOM: "`platforms` must contain a value and `snapchat_positions` must not be empty" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- CUSTOM placement rules: CHAT_FEED "has to be added to any Ad Squad using" CUSTOM for the listed lower-funnel goals and cannot be the only position; for TRAFFIC/SALES with LANDING_PAGE_VIEW, PIXEL_PAGE_VIEW, PIXEL_PURCHASE, PIXEL_ADD_CART, PIXEL_SIGNUP the CHAT_FEED placement is enforced alongside at least one of INTERSTITIAL_CONTENT, INTERSTITIAL_USER (or FEED for the pixel goals); "if your application is using only the Automatic placement configuration no changes are required" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- INTERSTITIAL_SPOTLIGHT cannot be targeted on its own, requires top snap media of type VIDEO (IMAGE not allowed) and does not allow Dynamic Ads; it merges into INTERSTITIAL_CONTENT on 15 February 2027 and should be removed from applications by then — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Bid strategy table: AUTO_BID (no extra setting), LOWEST_COST_WITH_MAX_BID ("use `bid_micro` to set bid"), TARGET_COST ("use `bid_micro` to set bid"), MIN_ROAS (use `roas_value_micro`; "deprecated 10 February 2025") — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Bid strategy to optimization goal mapping: AUTO_BID -> APP_INSTALLS, IMPRESSIONS, STORY_OPENS, SWIPES, USES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, PIXEL_PURCHASE, PIXEL_SIGNUP, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, APP_PURCHASE, APP_SIGNUP, APP_ADD_TO_CART, APP_REENGAGE_PURCHASE, APP_REENGAGE_OPEN, LANDING_PAGE_VIEW; LOWEST_COST_WITH_MAX_BID -> "No restrictions"; TARGET_COST -> APP_INSTALLS, SWIPES, USES, VIDEO_VIEWS_15_SEC, PIXEL_PURCHASE, PIXEL_SIGNUP, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, APP_PURCHASE, APP_SIGNUP, APP_ADD_TO_CART, APP_REENGAGE_PURCHASE, APP_REENGAGE_OPEN, STORY_OPENS, LANDING_PAGE_VIEW (not IMPRESSIONS, not VIDEO_VIEWS) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Deprecated `auto_bid` / `target_bid` are still returned in responses but "should be stripped out for any update AdSquad requests" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Optimization goals available per ad type (rows relevant to web and awareness) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

| Optimization goal | Ad types (excerpt) | Bid interpretation |
|---|---|---|
| IMPRESSIONS | SNAP_AD, REMOTE_WEBPAGE, LEAD_GENERATION, STORY, COLLECTION, ... | CPM, "bid_micro will not be exceeded" |
| SWIPES | REMOTE_WEBPAGE, LEAD_GENERATION, STORY, COLLECTION, DEEP_LINK, APP_INSTALL, ... (SNAP_AD not listed) | target cost per swipe, can be exceeded |
| VIDEO_VIEWS | SNAP_AD, REMOTE_WEBPAGE, LEAD_GENERATION, STORY, COLLECTION, ... | target cost per 2 second video view |
| VIDEO_VIEWS_15_SEC | SNAP_AD, REMOTE_WEBPAGE, LEAD_GENERATION, STORY, COLLECTION, ... | target cost per 15 second video view |
| STORY_OPENS | STORY, SNAP_AD, REMOTE_WEBPAGE, APP_INSTALL | target cost per story open |
| PIXEL_PAGE_VIEW / PIXEL_ADD_TO_CART / PIXEL_PURCHASE / PIXEL_SIGNUP | COLLECTION, DEEP_LINK, REMOTE_WEBPAGE, STORY, LENS_REMOTE_WEBPAGE | target cost per web event |
| LANDING_PAGE_VIEW | COLLECTION, DEEP_LINK, REMOTE_WEBPAGE, STORY (tileless) | target cost per landing page view |
| LEAD_FORM_SUBMISSIONS | LEAD_GENERATION | target cost per lead form submission |

- "No matter what Optimization Goal is selected, the Billing Event will still be IMPRESSION" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Conversion windows: pixel goals PIXEL_PURCHASE, PIXEL_ADD_TO_CART, PIXEL_SIGNUP can use SWIPE_28DAY_VIEW_1DAY or SWIPE_7DAY subject to eligibility; IMPRESSIONS, SWIPES, VIDEO_VIEWS, STORY_OPENS, LANDING_PAGE_VIEW, LEAD_FORM_SUBMISSIONS list SWIPE_28DAY_VIEW_1DAY with "No eligibility criteria" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Eligibility check before choosing a pixel goal: `GET /v1/pixels/{pixel_id}/campaign_eligibilities` with optional `optimization_goal` (PIXEL_PAGE_VIEW, PIXEL_PURCHASE, PIXEL_PURCHASE_VO, PIXEL_SIGNUP, PIXEL_ADD_TO_CART), `conversion_window` (SWIPE_7DAY, SWIPE_28DAY_VIEW_1DAY), `ad_account_id`; each `campaign_eligibility` returns `optimization_goal`, `conversion_window`, `eligibility_status` (ELIGIBLE, ELIGIBLE_WARNING, INELIGIBLE) and `ineligible_properties` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Validation at creation: "if the pixel or ad account is not eligible to use the optimization goal or conversion window supplied in the creation request, it will result in a rejection"; release date given as 23 September 2025 — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- If `conversion_window` is left out the ad squad is created and a warning is returned: `"sub_request_warnings": [ { "code": "CONVERSION_WINDOW_NULL_AUTO_SET", "message": "Warning, ConversionWindow is null, auto-set to 28/1." } ]` (introduced 15 September 2026); the same array warns with `ADSQUAD_DATES_OUTSIDE_CAMPAIGN_WINDOW` when ad squad dates fall outside the campaign dates — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Accelerated pacing: `bid_strategy` must be LOWEST_COST_WITH_MAX_BID, `bid_micro` must be set, goal must be one of IMPRESSIONS, USES, SWIPES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, STORY_OPENS — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Auto-expansion: `enable_targeting_expansion` is deprecated in favour of `targeting.auto_expansion_options` (`interest_expansion_option.enabled`, `custom_audience_expansion_option.enabled`), both enabled by default at creation; must be disabled for Housing, Credit, Employment campaigns — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Documented create example: `{"adsquads": [{"campaign_id": "6cf25572-...", "name": "Ad Squad Uno", "type": "SNAP_ADS", "placement_v2":{"config": "AUTOMATIC"}, "optimization_goal": "IMPRESSIONS", "bid_micro": 1000000, "daily_budget_micro": 1000000000, "bid_strategy": "LOWEST_COST_WITH_MAX_BID", "billing_event": "IMPRESSION", "targeting": {"geos": [{"country_code": "us"}]}, "start_time": "2026-08-11T22:03:58.869Z"}]}`; the response shows `"status": "PAUSED"` although no status was sent — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Documented pixel example (uses the deprecated `placement` field): `{"adsquads":[{"campaign_id":"91a5edee-...","name":"7 Day click delivery optimization","type":"SNAP_ADS","placement":"SNAP_ADS","optimization_goal":"PIXEL_PURCHASE","conversion_window":"SWIPE_7DAY","pixel_id":"5eda10b7-...","bid_micro":10000,"daily_budget_micro":50000000,"targeting":{"regulated_content":false,"demographics":[{"min_age":"18","gender":"FEMALE"}],"geos":[{"country_code":"us"}]},"delivery_constraint":"DAILY_BUDGET","start_time":"2021-07-13T21:12:45Z","status":"ACTIVE"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Documented current-style response for a web sales ad squad (Smart Budget example): `"placement_v2":{"config":"AUTOMATIC"},"bid_strategy":"AUTO_BID","daily_budget_micro":50000000,"optimization_goal":"PIXEL_PURCHASE","conversion_window":"SWIPE_28DAY_VIEW_1DAY","pixel_id":"f1b73786-...","delivery_constraint":"DAILY_BUDGET","pacing_type":"STANDARD","brand_safety_config":{"inventory_option":"FULL_INVENTORY"}` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Optional companion entity `ad_squad_ui_render_data` (`POST /v1/adsquads/{ad_squad_id}/ad_squad_ui_render_data`, body `{"ad_squad_ui_render_data":[{"conversion_location":"WEB"}]}`; values APP, CALL, LEAD_FORM, PUBLIC_PROFILE, TEXT, WEB) tells Snap Ads Manager which business logic to show; "there is no requirement to implement this entity" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squad-ui-render-data)

**Step 6 — Ad: `POST /v1/adsquads/{ad_squad_id}/ads`**
- Ad attribute table as documented — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)

| Attribute | Required | Possible values / note |
|---|---|---|
| `ad_squad_id` | R | |
| `creative_id` | R | |
| `name` | R | max length 375 characters |
| `status` | R | ACTIVE, PAUSED |
| `type` | R | SNAP_AD, APP_INSTALL, REMOTE_WEBPAGE, DEEP_LINK, STORY, AD_TO_LENS, AD_TO_CALL, AD_TO_MESSAGE, FILTER, LENS, LENS_WEB_VIEW, LENS_APP_INSTALL, LENS_DEEP_LINK, COLLECTION, LEAD_GENERATION, REMINDER |
| `third_party_on_swipe_tracking_urls` | O | array of strings, approved domains only |
| `third_party_paid_impression_tracking_urls` | O | array of strings, approved domains only |
| `paying_advertiser_name` | O | "inherited from the Ad Account entity and is immutable" |
| `review_status` | READ ONLY | PENDING, APPROVED, REJECTED |
| `review_status_reasons` | READ ONLY | list of rejection reasons |
| `delivery_status`, `deleted` | Read-only | |

- Ad type must match creative type: SNAP_AD <-> SNAP_AD (top snap only), REMOTE_WEBPAGE <-> WEB_VIEW, LEAD_GENERATION <-> LEAD_GENERATION, STORY <-> COMPOSITE, APP_INSTALL <-> APP_INSTALL, DEEP_LINK <-> DEEP_LINK, COLLECTION <-> COLLECTION — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- Documented example: `{"ads":[{"ad_squad_id": "23995202-...", "creative_id":"c1e6e929-...", "name": "Ad One", "type": "SNAP_AD", "status": "PAUSED"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- "There are rate limits on creating ads with the same creative consecutively within a second. If the response is 429 and you are using same creative id to create ads, please consider using bulk requests" — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- Approved third-party tracking domains: `secure-gl.imrworldwide.com`, `secure-cert.imrworldwide.com`, `pixel.adsafeprotected.com`, `ad.doubleclick.net/ddm/trackclk` (swipe), `ad.doubleclick.net/ddm/trackimp` (impression); tags must be https 1x1 pixels with cachebuster `~.~TIMESTAMP~.~`; `ad.doubleclick.net/ddm/clk` is not allowed in tracking attributes but can be placed in the web view URL — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- The editable-attributes table for ads lists `start_time` (R) and `end_time` (O), which do not appear in the main ad attribute table — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)

**How required fields change for other objectives**
- Awareness / video views: campaign `objective_v2_type` AWARENESS_AND_ENGAGEMENT; ad squad goals IMPRESSIONS, SWIPES, STORY_OPENS, USES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC; a top-snap-only creative (type SNAP_AD, ad type SNAP_AD) is allowed for IMPRESSIONS, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, STORY_OPENS, so no `web_view_properties`, no pixel and no CTA are needed — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Lead generation with a Snap form, steps as documented: (1) optional banner media, (2) create a Lead Generation Form, (3) create a creative with `lead_generation_form_id`, (4) create an ad with `type` LEAD_GENERATION ("For Lead Generation Ads, type property must be set to LEAD_GENERATION") — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- Lead form endpoint: `POST /v1/adaccounts/{ad_account_id}/lead_generation_forms` with envelope `{"lead_generation_forms":[{...}]}`; attributes `name` (Yes), `description` (Yes, max 180 characters), `title` (Yes, max 25 characters), `form_fields` (Yes; list of `{"type": ...}` with types FIRST_NAME, LAST_NAME, EMAIL, PHONE_NUMBER, ADDRESS, POSTAL_CODE, BIRTHDAY_DATE, JOB_TITLE, COMPANY_NAME, CUSTOM; CUSTOM needs `custom_form_field_properties` with `type` TEXT, DATE, MULTIPLE_CHOICE_SINGLE_SELECTION, MULTIPLE_CHOICE_MULTI_SELECTION and `description`), `privacy_policy_url` (No), `legal_disclosures` (No; `title` max 35, `description` max 80, up to two `consent_form_fields`), `banner_media_id` (No; image 750x230 to 1875x575, 75:23, max 5 MB), `end_page_properties` (No; `call_to_action` and `url` required inside) — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- Lead form rules: "FIRST_NAME and LAST_NAME fields must be included"; "At least one of the EMAIL field or the PHONE_NUMBER field must be included"; ADDRESS and POSTAL_CODE cannot both be in one form — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- Documented lead creative example: `{"creatives":[{"ad_account_id":"8adc3db7-...","name":"My Lead Gen Creative","type":"LEAD_GENERATION","headline":"This is my headline","brand_name":"Great brand","shareable":true,"call_to_action":"SIGN_UP","top_snap_media_id":"3m08b7ea-...","profile_properties":{"profile_id":"2e44b569-..."},"lead_generation_form_id":"9e91fbc4-..."}]}`; lead ad example: `{"ads":[{"ad_squad_id":"123456bd-...","creative_id":"35fce3af-...","name":"My Lead Generation Ad","type":"LEAD_GENERATION","status":"ACTIVE"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)
- Lead campaign settings: campaign `objective_v2_type` LEADS; ad squad goal LEAD_FORM_SUBMISSIONS (supported only by ad type LEAD_GENERATION, conversion window SWIPE_28DAY_VIEW_1DAY, "No eligibility criteria") — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Lead creative CTA values: APPLY_NOW, MORE, BOOK_NOW, GET_NOW, SIGN_UP, TEST_DRIVE, REQUEST_APPOINTMENT, REQUEST_QUOTE, FREE_TRIAL, CLAIM_SAMPLE, GET_COUPON — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Leads are delivered either by webhook (`POST /v1/lead_gen/integrations/public_webhook` with `form_id` and `webhook_url`; one integration per form; requires Organization Admin access; HMAC secret returned) or by the leads report export (30-day retention) — [Source](https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads)

### Inferences
- Canonical request set for "website traffic or conversions, one image or video" assembled only from the documented attributes above (not a verbatim doc example):
  - Media: `{"media":[{"name":"<file name>","type":"IMAGE" or "VIDEO","ad_account_id":"<ad_account_id>"}]}` then multipart upload.
  - Creative: `{"creatives":[{"ad_account_id":"<id>","name":"<name>","type":"WEB_VIEW","headline":"<=34 chars","brand_name":"<=32 chars","top_snap_media_id":"<media_id>","call_to_action":"SHOP_NOW","shareable":true,"profile_properties":{"profile_id":"<public_profile_id>"},"web_view_properties":{"url":"https://..."}}]}`.
  - Campaign: `{"campaigns":[{"name":"<name>","ad_account_id":"<id>","status":"PAUSED","start_time":"<ISO 8601>","end_time":"<ISO 8601>","buy_model":"AUCTION","objective_v2_properties":{"objective_v2_type":"TRAFFIC" or "SALES"}}]}`.
  - Ad squad: `{"adsquads":[{"campaign_id":"<id>","name":"<name>","type":"SNAP_ADS","status":"ACTIVE","placement_v2":{"config":"AUTOMATIC"},"billing_event":"IMPRESSION","optimization_goal":"SWIPES" | "LANDING_PAGE_VIEW" | "PIXEL_PAGE_VIEW" | "PIXEL_PURCHASE" ...,"bid_strategy":"AUTO_BID","daily_budget_micro":<>=5000000>,"delivery_constraint":"DAILY_BUDGET","conversion_window":"SWIPE_28DAY_VIEW_1DAY","pixel_id":"<pixel_id for PIXEL_* goals>","start_time":"<ISO 8601>","end_time":"<ISO 8601>","targeting":{"regulated_content":false,"geos":[{"country_code":"us"}],"demographics":[{"min_age":"18","max_age":"34","gender":"FEMALE"}],"interests":[{"category_id":["SLC_7"]}]}}]}`.
  - Ad: `{"ads":[{"ad_squad_id":"<id>","creative_id":"<id>","name":"<name>","type":"REMOTE_WEBPAGE","status":"ACTIVE"}]}`.
- Send `brand_name` always: the general table marks it optional when a profile is attached, but the WEB_VIEW table and the editable-attributes table both mark it R; sending it is valid under both readings.
- Send `objective_v2_properties` and never send legacy `objective`: this satisfies both the announcement (requests with `objective` rejected) and the campaigns page (translator service).
- Send `conversion_window` explicitly on every ad squad to avoid the `CONVERSION_WINDOW_NULL_AUTO_SET` warning.
- With AUTO_BID the form does not need a bid field; `bid_micro` only becomes a required form field when the user selects LOWEST_COST_WITH_MAX_BID or TARGET_COST.
- Using `placement_v2.config = AUTOMATIC` avoids all CHAT_FEED bundling rules, the INTERSTITIAL_SPOTLIGHT image restriction and the February 2027 placement merge.
- Create creative before the ad squad or after; the only hard ordering is media -> upload -> creative and campaign -> ad squad -> ad (ad needs both `ad_squad_id` and `creative_id`).
- Because the ad squad create example returned `status: PAUSED` when no status was sent, the form should always send `status` explicitly on all three levels.

### Gaps
- `creation_state` ("PUBLISHED") appears in campaign and ad squad examples but is not in any attribute table; its allowed values and whether a draft state can be created through the API are not documented.
- The docs do not state whether a WEB_VIEW creative is accepted without `call_to_action` (table says O) in every placement, nor which CTA is used by default.
- The main ad squad table marks `bid_micro` as R without condition while the editable table and all AUTO_BID examples omit it; the main table was not updated, so the condition is taken from the editable table.
- `start_time` is R on the campaign but O on the ad squad; the default ad squad start when omitted is not stated.
- Media `media_status` values other than PENDING_UPLOAD and READY (for example a failed or processing state) are not listed on the media page; processing failure is only visible later as creative `packaging_status` or the ad delivery status `INVALID_CREATIVE_PACKAGING_STATUS`.
- Whether the legacy `objective` is now rejected outright (announcements page) or silently translated (campaigns page) could not be confirmed without a live call; the two pages conflict.
- The "limit of 100 campaigns in an Ad Account" sentence is not repeated in any limits table; not verified.

## Snapchat — 4. Creative constraints the form must validate

### Takeaway
A Single Image/Video ad is one full-screen vertical asset (9:16, 1080 x 1920 px; image PNG/JPG up to 5 MB, video MP4/MOV H.264 up to 32 MB by simple upload or 1 GB chunked, minimum 3 seconds) plus `headline` (max 34 characters, required), `brand_name` (max 32 characters), a `call_to_action` from the WEB_VIEW enum, and an HTTPS destination URL of at most 2048 characters. The sources disagree on maximum video length (180 s vs 1800 s) and on brand name length (32 in the API and Help Center spec page, 25 on the marketing page).

### Cited Findings

**Text fields (API reference)**
- `headline` R, "Headline (displayed under brand name)", "max length: 34 characters" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- `brand_name`: general creative table O, "max length: 32 characters", "when a profile_properties are attached the brand_name becomes optional as the Public Profile name is used instead, if brand_name used it will overwrite the Public Profile name"; WEB_VIEW table R, "32 characters max"; editable table R, "String (max 32 characters)" (conflict inside the page on required vs optional) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Creative `name` R, "max length: 375 characters" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Campaign `name` R, "max length: 375 characters" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Ad squad `name` R, "max length: 375 characters" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Ad `name` R, "max length: 375 characters" — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- `profile_properties` R with `profile_id` (public profile) on every creative — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

**Text fields (Help Center spec page, primary Snap source)**
- "Brand Name: Up to 32 characters with spaces"; "Headline: Up to 34 characters with spaces"; "The Brand Name must reflect the paying Advertiser and cannot be the same as your Headline"; "Brand name and headline must be added" — [Source](https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US)
- Restricted: "Headlines that feature all capital letters"; important elements placed outside ad safe zones; misleading copy with "little or no correlation between Single Image or Video and landing page" — [Source](https://businesshelp.snapchat.com/s/article/image-video-ad-restrictions?language=en_US)
- Conflict: the marketing overview page states "Brand: Up to 25 characters with spaces" and "Headline: Up to 34 characters with spaces" for Single Image or Video Ads; the API reference and the Help Center spec page both say 32 for brand name, so 32 is taken as current — [Source](https://forbusiness.snapchat.com/advertising/ad-formats)
- A documented rejection reason confirms review enforcement of brand name: "Your Brand Name does not reflect the Paying Advertiser..." — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)

**Call to action**
- `call_to_action` is O in the creation tables ("Please refer to the Creative type to CTA mapping table") and R in the editable table — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- WEB_VIEW values exactly as listed: APPLY_NOW, MORE, ORDER_NOW, PLAY, READ, SHOP_NOW, SHOW, SIGN_UP, VIEW, WATCH, DONATE, BUY_TICKETS, SHOWTIMES, BOOK_NOW, GET_NOW, LISTEN, TRY, VOTE, VIEW_MENU, PRE_REGISTER, PLAY_GAME, REQUEST_QUOTE (the table repeats SHOW, APPLY_NOW and ORDER_NOW) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- LEAD_GENERATION values: APPLY_NOW, MORE, BOOK_NOW, GET_NOW, SIGN_UP, TEST_DRIVE, REQUEST_APPOINTMENT, REQUEST_QUOTE, FREE_TRIAL, CLAIM_SAMPLE, GET_COUPON — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- A plain SNAP_AD creative (top snap only, no attachment) has no row in the CTA mapping table — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- `cta_color_display_mode` O: DEFAULT_COLOR (white button, black text), AUTO_COLOR_DETECTION (colour from profile logo; also the behaviour when omitted) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- The CTA list was changed on 2026-11-12 ("The call-to-action availability has been updated to add additional options") — [Source](https://developers.snap.com/marketing-api/Ads-API/changelog)

**Destination URL**
- `web_view_properties.url` R: "SSL enabled Web view URL"; "max length: 2048 characters"; supported macros `{{campaign.name}}`, `{{campaign.id}}`, `{{adSet.name}}`, `{{adSet.id}}`, `{{ad.id}}`, `{{creative.name}}`, `{{creative.headline}}`, `{{site_source_name}}` — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- `web_view_properties.block_preload` O: "true/false (default)" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "deep_link_urls no longer need to be specified. Deep links within a web view are now auto detected"; "If you have tracking pixels on the web view, make sure they are triggered on view, not page load" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Third-party tracking URLs on the ad (`third_party_paid_impression_tracking_urls`, `third_party_on_swipe_tracking_urls`) must come from approved tracking domains — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)

**Image (Top Snap image)**
- API media table: "Top Snap Image ... IMAGE type top snaps are converted into 5 sec videos and rendered on the client as videos"; dimensions "1080 x 1920 px"; "5 MB max size"; file type "PNG, JPG" — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Help Center: "Image format: PNG or JPEG"; "Minimum image size: 720x1280px"; "Required Image Ratio: 9:16"; "Maximum file size: 5MB"; "The image will be converted into a video of 5 second duration"; full-screen canvas "1080 x 1920px, 9:16 aspect ratio" — [Source](https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US)

**Video (Top Snap video)**
- API media table: "Top Snap | All ad formats | 1080 x 1920 px | 32MB max size , up to 1 GB allowed using chunked upload | mp4, mov | min 3 seconds, max 1800 seconds" — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Quick start: "Videos must be 1080×1920px, MP4 or MOV, between 3–180 seconds, and under 32 MB (or use chunked upload for up to 1 GB)" (conflict with the 1800-second figure on the media page) — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)
- Help Center: "Video: .mp4 or .mov and H.264 encoded"; "Storage Aspect Ratio (SAR): 9:16; Display Aspect Ratio (DAR): 9:16; Pixel Aspect Ratio (PAR): 1:1"; "Video: 1 GB or less"; "If the video is less than 3 seconds, the video will be looped to meet the 3 second minimum"; audio "2 channels", "PCM or AAC codec", "192 minimum kbps", "16 or 24 bit only", target level -16 LUFS — [Source](https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US)
- Marketing page: Single Image or Video Ad "File type: .mp4, .mov, .jpg, or .png; Aspect ratio: 9:16; Resolution: 720x1280; Length: 3-180 sec" — [Source](https://forbusiness.snapchat.com/advertising/ad-formats)
- Media entity attributes: `name` R, `type` R (VIDEO, IMAGE, LENS_PACKAGE, PLAYABLE), `ad_account_id` R, `ai_content_source` O (USER_AI_GEN to self-declare AI-generated content; SNAP_AI_GENERATED set by Snap), `media_status` READ-ONLY (PENDING_UPLOAD, READY) — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- `top_snap_crop_position` O: OPTIMIZED (default), MIDDLE, TOP, BOTTOM — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

**Layout and policy**
- Safe zones: keep "logos, taglines, disclaimers, and calls to action inside the safe zone area"; one safe zone specification across Stories, Spotlight and Commercials; UI overlays include brand name, headline, CTA pill and progress bar — [Source](https://businesshelp.snapchat.com/s/article/safe-zones?language=en_US)
- Ads must be "Full screen and vertically formatted" and "Approved for viewing by a 13+ audience" — [Source](https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US)
- Creatives per ad account are capped at 1,000,000 — [Source](https://developers.snap.com/marketing-api/Ads-API/changelog)

### Inferences
- Form validation set: headline 1-34 characters, not all capitals; brand name 1-32 characters, different from the headline; URL must start with `https://` and be at most 2048 characters; CTA from the 22 WEB_VIEW values; image PNG/JPG, at most 5 MB, 9:16, at least 720x1280 and ideally 1080x1920; video MP4/MOV with H.264 video and AAC/PCM audio, 9:16, 1080x1920, at least 3 seconds, at most 1 GB.
- Use 180 seconds as the form's maximum video length: it is the figure in the quick start and the marketing spec, and it is the safe subset of the 1800-second figure in the media table.
- Always send `brand_name` explicitly (default it from the public profile display name) because two of the three tables mark it required.
- Always send `call_to_action` for WEB_VIEW creatives (for example MORE or SHOP_NOW) because the editable table treats it as required.
- Choose simple upload (`POST /v1/media/{media_id}/upload`) for files up to 32 MB and the chunked INIT/ADD/FINALIZE flow above that.
- The API table states exact dimensions (1080 x 1920) while the Help Center allows a 720x1280 minimum with cropping in Ads Manager; a client that pre-validates 9:16 and at least 720x1280 and recommends 1080x1920 satisfies both.

### Gaps
- The docs do not say whether the API rejects off-ratio or smaller assets at upload, at creative creation, or only at review; no upload-time validation errors for dimensions are documented.
- Maximum video duration is inconsistent (1800 s on the media page, 180 s in the quick start and marketing page); the Help Center spec page gives no maximum.
- Frame rate, bitrate and maximum resolution limits for video are not stated on any page read.
- Minimum lengths and the allowed character set (emoji, special characters) for headline and brand name are not documented.
- URL rules beyond SSL and 2048 characters (redirects, URL shorteners, domain verification, landing page must match the pixel domain) are not documented in the API reference.
- A dedicated Help Center page listing "CTAs by attachment" is referenced by the marketing page but was not located; the API mapping table is the only CTA source used.
- Numeric safe zone margins (pixels from top and bottom) are not given in the Safe Zones article text.
- The Help Center page says images are accepted "(Ads Manager only)" in its File Format block, while the API media table fully documents IMAGE top snaps; the API reference is taken as authoritative for API use.

## Snapchat — 5. Targeting lookup endpoints

### Takeaway
Targeting is one JSON object on the ad squad (`targeting`) in which only `geos` is required; countries are lowercase ISO alpha-2 codes, age is `min_age`/`max_age` (or `age_groups`), gender is `MALE`/`FEMALE`/`OTHER` (omit for all), and interests are Snap Lifestyle Category ids (`SLC_n`) fetched per country. All option lists come from GET endpoints under `/v1/targeting/...`; reach is estimated with `audience_size_v2` and bids with `bid_estimate`.

### Cited Findings

**Targeting spec structure and rules**
- Targeting spec attributes: `geos` R ("List of Geo/Location Targets"); `demographics` O ("Required when using Multi-country targeting"); `devices` O; `interests` O; `locations` O; `segments` O; `app_install_states` O; `regulated_content` O, FALSE (default), TRUE; `auto_expansion_options` O — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Multi-country: "each country needs to be placed in a `geos` entry, a targeting spec that uses multi-country targeting needs to also include a `demographics` entry that incorporates a single `languages` entry" — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- "regulated_content must be set to True for any type of regulated content such as Alcohol, Red Band Movie Trailers, etc." — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Logic: "dimensions that are grouped within the same JSON object is in AND relation. JSON objects within a JSON array are in OR relation. The exception to this is EXCLUDE, which is always AND and applied last" — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Include/exclude support: `geos` country, region, metro, postal_code support INCLUDE/EXCLUDE; `demographics` (gender, languages, age_group, min_age, max_age) INCLUDE only; `devices` INCLUDE only; `interests` SLC supports INCLUDE/EXCLUDE, other interest sets (NLN, PLC, VAC) INCLUDE only; `segments` INCLUDE/EXCLUDE — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Age range: "Leaving out "max_age" from the targeting_spec will result in no age cap. Leaving out "min_age" will target 13 as the minimum age"; `min_age` integer 13 - 35 ("35+ is deprecated but may be found in existing ad squads"); `max_age` integer 13 - 55 — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Age targeting was extended "up to 55+ , this is an increase on the previous 35+ maximum" — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Gender: "You can target both Male and Female by leaving out GENDER from the targeting spec" — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- Two valid styles, expanded (one node per criterion) and compact (criteria in arrays; `country_code` stays one node per country because region, metro and postal code hang under it); Snap Ads Manager saves compact style by default since 23 September 2025; the read-side query parameter `targeting_v2=ENABLED` returns any ad squad targeting in compact form — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Auto-expansion (`targeting.auto_expansion_options`): `interest_expansion_option.enabled` R, true (default)/false; `custom_audience_expansion_option.enabled` R, true (default)/false; `auto_expansion_type` O, SMART_TARGETING (Smart Audience, expands on gender and beyond max age, requires both expansion options enabled); `demographic_expansion_option.suggested_min_age` O, integer 13 - 55 — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Smart Audience is available for pixel/app conversion goals, LANDING_PAGE_VIEW and LEAD_FORM_SUBMISSIONS; not available for IMPRESSIONS, STORY_OPENS, SWIPES, USES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, and not for Housing/Credit/Employment campaigns, where all auto-expansion "should always" be disabled — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- `enable_targeting_expansion` is deprecated in favour of `auto_expansion_options`, though it still appears in responses and examples — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- EU and UK minors (DSA, effective 25 August 2023): for ad squads reaching ages 13-17 in the 27 EU countries and the UK, gender, interest targeting, customer lists, DPA retargeting and install-state targeting are unavailable (placement, age, language, location, device remain), and goals SWIPES, APP_INSTALLS, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, STORY_OPENS and app event goals are unavailable (IMPRESSIONS, USES, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, PIXEL_PURCHASE, PIXEL_SIGNUP, LEAD_FORM_SUBMISSIONS remain) — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Ads on web.snapchat.com: device targeting not set means iOS, ANDROID and WEB; WEB cannot be targeted alone; web delivery needs goal IMPRESSIONS, ad type REMOTE_WEBPAGE, creative type WEB_VIEW — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- "Any Ad Squad that contains more than 500 targeting criteria" has its targeting moved into a separate `targeting_specs` sub-resource and the ad squad returns `separated_types` (for example `["GEO"]`) — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Changing targeting on a live ad squad "will push the ads back into review" and pauses delivery until re-approval — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

**Lookup endpoints** (all GET, host `https://adsapi.snapchat.com`) — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)

| Purpose | Endpoint | Returned id used in targeting |
|---|---|---|
| Which targeting types a country supports | `/v1/targeting/v1/options?country_code={cc}` (`country_code` R, lowercase ISO alpha-2; `is_intl_vac_enabled` O) | list such as `demographics:age_min_max`, `demographics:gender`, `geos:region`, `interests:slc` |
| Countries | `/v1/targeting/geo/country` | `country.code2` (for example `us`) -> `geos[].country_code` |
| Regions / states | `/v1/targeting/geo/{country_code}/region` | `region.id` -> `geos[].region_id` (array of strings) |
| Metros / DMA | `/v1/targeting/geo/{country_code}/metro` | `metro.id` -> `geos[].metro_id` |
| Postal codes | `/v1/targeting/geo/{country_code}/postal_code?cursor=0&limit=500` (`limit` 10-10000, paginated) | `postalCode` -> `geos[].postal_code` |
| Age groups | `/v1/targeting/demographics/age_group` | names `13-17`, `18-20`, `21-24`, `25-34`, `35+` in the documented response -> `demographics[].age_groups` |
| Gender | `/v1/targeting/demographics/gender` | `MALE`, `FEMALE`, `OTHER` -> `demographics[].gender` |
| Languages | `/v1/targeting/demographics/languages` | ids such as `ar`, `en`, `es`, `zh` -> `demographics[].languages` |
| Advanced demographics | `/v1/targeting/demographics/advanced_demographics` | for example `DMG_4` -> `demographics[].advanced_demographics` |
| Snap Lifestyle Categories | `/v1/targeting/v1/interests/scls?country_code={cc}` (`is_hec` O for Housing/Credit/Employment-safe list, `limit` 50-1000) | `scls.id` such as `SLC_1`, with `name`, `path`, `parent_id`, `source` -> `interests[].category_id` |
| First-party visitation segments | `/v1/targeting/v1/interests/vac?country_code={cc}` | `VAC_n` -> `interests[].category_id` |
| First-party shopper segments | `/v1/targeting/v1/interests/shp?country_code=us` | `SHP_n` -> `interests[].category_id` |
| Nielsen interests | `/v1/targeting/interests/nln` (paginated) | `NLN_n` |
| Connection type | `/v1/targeting/device/connection_type` | `WIFI`, `CELL` -> `devices[].connection_type` |
| OS type | `/v1/targeting/device/os_type` | `iOS`, `ANDROID`, `WEB` -> `devices[].os_type` |
| OS version | `/v1/targeting/device/{os_type}/os_version` | -> `devices[].os_version_min` / `os_version_max` |
| Carrier | `/v1/targeting/device/carrier` | for example `US_ATT` -> `devices[].carrier_id` |
| Device make | `/v1/targeting/device/marketing_name` | -> `devices[].marketing_name` |
| Location categories | `/v1/targeting/location/categories_loi` | `LOI_n` -> `locations[].location_type` with `proximity` R and `proximity_unit` R |

- The targeting-spec key names in the right-hand column (`region_id`, `metro_id`, `postal_code`, `age_groups`, `languages`, `advanced_demographics`, `category_id`, `connection_type`, `os_type`, `os_version_min`, `os_version_max`, `carrier_id`, `marketing_name`, `location_type`, `proximity`, `proximity_unit`) are the keys used in the documented example specs — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- "We highly recommend that you cache these targeting options and refresh once every 24 hours"; each dimension carries a `deprecated` flag, and a deprecated dimension can no longer be used in an ad squad — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Oracle Datalogix interest endpoints (DLXS, DLXC, DLXP) stopped functioning on 27 September 2024 — [Source](https://developers.snap.com/marketing-api/Ads-API/announcements)
- Point-radius targeting: `locations[].circles[]` with `latitude` R, `longitude` R, `radius` R (96 to 100000 meters), `unit` O (METERS default, KILOMETERS, FEET, MILES), up to 500 circles — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)

**Documented example specs**
- Example 3, country + age range + gender + device: `{"demographics":[{"min_age":13,"max_age":20,"gender":"FEMALE"}],"geos":[{"country_code":"ca"}],"devices":[{"os_type":"iOS"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- Example 6, country + gender + age groups + interests (OR between the two categories): `{"demographics":[{"gender":"FEMALE","age_groups":["18-20","21-24","25-34"]}],"interests":[{"category_id":["SLC_7","SLC_8"]}],"geos":[{"country_code":"us"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- Example 26, compact style with minimum age, interests and regions (lists shortened here): `{"demographics":[{"min_age":"18","operation":"INCLUDE"}],"interests":[{"category_id":["SLC_1","SLC_124","SLC_2", ...],"operation":"INCLUDE"}],"geos":[{"country_code":"uk","region_id":["25336","25335", ...],"operation":"INCLUDE"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- Example 19, interest include plus exclude: `{"interests":[{"category_id":["SLC_1","SLC_124"],"operation":"INCLUDE"},{"category_id":["SLC_2"],"operation":"EXCLUDE"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- Example 18, multi-country: `{"geos":[{"country_code":"us","operation":"INCLUDE"},{"country_code":"ca","operation":"INCLUDE"}]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)
- The multi-country ad squad response in the breaking-changes log additionally carries `"demographics":[{"languages":["en"]}]` — [Source](https://developers.snap.com/marketing-api/Ads-API/breaking-changes-log)
- The United Kingdom is written `uk` in every example on the page (`gb` never appears) — [Source](https://developers.snap.com/marketing-api/Ads-API/example-targeting-specs)

**Audience size and bid estimate**
- By ad squad spec: `POST /v1/adaccounts/{ad_account_id}/audience_size_v2` with an unwrapped ad squad object as body (example: `{"name":"...","status":"ACTIVE","type":"SNAP_ADS","targeting":{"geos":[{"country_code":"us"}],"demographics":[{"age_groups":["13-17","18-20","21-24"]}]},"placement":"CONTENT","bid_micro":6000000,"auto_bid":false,"daily_budget_micro":50000000,"delivery_constraint":"DAILY_BUDGET","optimization_goal":"APP_INSTALLS",...}`); response `{"audience_size":{"audience_size_minimum":15400000,"audience_size_maximum":21025000}}` — [Source](https://developers.snap.com/marketing-api/Ads-API/audience-size)
- By existing ad squad: `GET /v1/adsquads/{ad_squad_id}/audience_size_v2` — [Source](https://developers.snap.com/marketing-api/Ads-API/audience-size)
- Legacy by targeting spec: `POST /v1/adaccounts/{id}/audience_size` with the bare targeting spec; "currently supported but will be deprecated in the future" — [Source](https://developers.snap.com/marketing-api/Ads-API/audience-size)
- Bid estimate by targeting spec: `POST /v1/adaccounts/{id}/bid_estimate` with `{"optimization_goal": "IMPRESSIONS", "targeting": {...}}` (`optimization_goal` R, `targeting` R); by ad squad: `GET /v1/adsquads/{id}/bid_estimate`; response `{"bid_estimate":{"optimization_goal":"IMPRESSIONS","bid_estimate_minimum":8000000,"bid_estimate_maximum":9000000}}` (micro-currency) — [Source](https://developers.snap.com/marketing-api/Ads-API/bid-estimate)
- Bid recommendation for TARGET_COST on pixel goals: `GET /v1/adaccounts/{ad_account_id}/spend_guidance/?signal_type=PIXEL&signal_id={pixel_id}&optimization_goal={goal}` (`optimization_goal` R: PIXEL_PURCHASE, PIXEL_ADD_TO_CART, PIXEL_PAGE_VIEW, PIXEL_SIGNUP, LANDING_PAGE_VIEW, SWIPES, STORY_OPENS; `conversion_window` O) returns `default_bid_amount_micros`, `min_suggested_bid_amount_micros`, `max_suggested_bid_amount_micros`, `default_daily_budget_micros` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- After creation the ad squad returns `targeting_reach_status` (example value VALID); an invalid or pending reach status blocks delivery (`INVALID_TARGETING_REACH_STATUS`, `INVALID_PENDING_TARGETING_REACH_STATUS`) — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)

### Inferences
- Canonical form targeting (one country, age range, gender, interests), composed from the documented attributes: `{"regulated_content":false,"geos":[{"country_code":"tr","operation":"INCLUDE"}],"demographics":[{"min_age":"18","max_age":"34","gender":"FEMALE","operation":"INCLUDE"}],"interests":[{"category_id":["SLC_7","SLC_8"],"operation":"INCLUDE"}]}`.
- A form supporting several countries must also collect one language (`demographics[].languages`), because the docs make a `languages` entry mandatory for multi-country specs.
- Interest pickers must be loaded per selected country (`scls?country_code=`), and `/v1/targeting/v1/options?country_code=` should gate which controls are shown (for example postal code or metro availability).
- For EU/UK campaigns the form should default `min_age` to 18; with a 13-17 audience there, gender and interests must be dropped and SWIPES/video goals are not available.
- The docs show `min_age` both as integer (13) and string ("18"); both forms appear in accepted examples, so either is tolerated, and responses return strings.
- Write targeting in compact style (arrays inside one node, one node per country) since that is what Ads Manager now writes and reads.

### Gaps
- The docs never state the minimum number of geos explicitly beyond `geos` = R; an ad squad without any country is not shown, and one example ("Device Make") omits `geos`, so the exact server rule (at least one country) is not confirmed by a live call.
- The `age_group` endpoint's documented response lists only `13-17` to `35+`; whether it now returns `35-44`, `45-54`, `55+` (the buckets used in reporting) is not shown.
- The `min_age` table still says 13 - 35 while `max_age` is 13 - 55 and Smart Audience `suggested_min_age` is 13 - 55; whether `min_age` above 35 is accepted is unclear.
- No documented rule states that the minimum age must be 18 for particular countries or categories (alcohol etc.) beyond the `regulated_content` flag; such rules live in Snap advertising policy, not the API reference.
- The body shape of `audience_size_v2` is shown only with deprecated fields (`placement`, `auto_bid`); which ad squad fields are actually required for the estimate is not tabulated.
- Bid estimate does not list LANDING_PAGE_VIEW, VIDEO_VIEWS_15_SEC or LEAD_FORM_SUBMISSIONS among supported goals although the attribute note says "Available for all valid optimization goals".

## Snapchat — 6. Budget rules and minimums

### Takeaway
Budgets are integers in micro-currency of the ad account currency (1,000,000 = 1 unit) and normally live on the ad squad: exactly one of `daily_budget_micro` (minimum 5,000,000, i.e. 5.00 in every supported currency) or `lifetime_budget_micro`, with a matching `delivery_constraint`. The campaign level only holds optional spend caps unless Smart Budgets (`pacing_level: CAMPAIGN`) is used, in which case the campaign budget is the budget. Bids are only needed for non-AUTO_BID strategies, range 10,000 to 100,000,000 or 500,000,000 micro depending on currency.

### Cited Findings

**Units**
- "All Monetary Values are presented in micro-currency, wherein 1.00 in the Ad Account's currency (USD, CAD, GBP, EUR, AUD) is equal to 1,000,000 micro-currency"; examples: $0.50 = 500000, $123.45 = 123450000 — [Source](https://developers.snap.com/marketing-api/Ads-API/monetary-values)
- The currency is fixed per ad account (`currency` attribute, R on creation) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)

**Ad squad level (standard campaigns)**
- `daily_budget_micro`: "one of daily_budget_micro or lifetime_budget_micro must be set"; "Minimum value 5000000 across all supported currencies" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `lifetime_budget_micro`: "one of lifetime_budget_micro or daily_budget_micro must be set"; no minimum stated — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `delivery_constraint` R: "DAILY_BUDGET (when using daily_budget_micro), LIFETIME_BUDGET (when using lifetime_budget_micro), REACH_AND_FREQUENCY" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `start_time` O and `end_time` O on the ad squad creation table; on update a new `start_time` "must be current time or forward in time" and `end_time` "must be after start_time when both are set"; the effective stop is the "earliest of campaign/ad/squad end" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Ad scheduling (`ad_scheduling_config`, day-of-week keys with `hour_of_day` arrays): "Ad Squads that use ad scheduling must have a lifetime_budget_micro set instead of a daily_budget_micro"; minimum interval of 1 hour on any selected day; schedule follows the viewer's timezone while flight dates follow the ad account timezone — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `pacing_type` O: STANDARD (default), ACCELERATED — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- An ad squad whose dates fall outside the campaign dates is still created but returns a `sub_request_warnings` entry (`ADSQUAD_DATES_OUTSIDE_CAMPAIGN_WINDOW`), from 15 September 2026 — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

**Bids**
- `bid_strategy` R: AUTO_BID ("Drive the most efficient cost per action while spending your budget", no extra setting), LOWEST_COST_WITH_MAX_BID ("use bid_micro to set bid"), TARGET_COST ("use bid_micro to set bid"), MIN_ROAS (with `roas_value_micro` 10000 to 100000000; "deprecated 10 February 2025") — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Strategy to goal mapping: AUTO_BID supports APP_INSTALLS, IMPRESSIONS, STORY_OPENS, SWIPES, USES, VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, PIXEL_PURCHASE, PIXEL_SIGNUP, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, app goals, LANDING_PAGE_VIEW; LOWEST_COST_WITH_MAX_BID "No restrictions"; TARGET_COST supports APP_INSTALLS, SWIPES, USES, VIDEO_VIEWS_15_SEC, PIXEL_PURCHASE, PIXEL_SIGNUP, PIXEL_PAGE_VIEW, PIXEL_ADD_TO_CART, app goals, STORY_OPENS, LANDING_PAGE_VIEW — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `bid_micro` limits depend on the ad account currency: minimum 10,000 for every listed currency; maximum 100,000,000 for AUD, BAM, CAD, CHF, EUR, GBP, KWD and 500,000,000 for AED, CNY, DKK, HKD, ILS, INR, NOK, QAR, SAR, SEK, USD — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `bid_micro` is "R" in the main ad squad table; the editable-attributes table marks it "R/O": "required if bid_strategy is lowest_cost_with_max_bid or target_cost, if AUTO_BID this value is optional", and AUTO_BID examples omit it (conflict between the two tables; the editable table matches the examples) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Bid interpretation depends on the optimization goal: IMPRESSIONS = "Cost Per 1000 Impressions (CPM)", "bid_micro will not be exceeded"; SWIPES ("Target Cost Per Swipe"), VIDEO_VIEWS, VIDEO_VIEWS_15_SEC, LANDING_PAGE_VIEW, LEAD_FORM_SUBMISSIONS, pixel and app goals = "bid_micro is treated as a goal, not a maximum, and can be exceeded" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- `billing_event` R: IMPRESSION (the only value for auction ad squads regardless of goal) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Suggested bids: `GET /v1/adaccounts/{ad_account_id}/spend_guidance/?signal_type=PIXEL&signal_id={pixel_id}&optimization_goal={goal}` and `POST /v1/adaccounts/{id}/bid_estimate` (see section 5) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

**Campaign level**
- Campaign `daily_budget_micro` ("Daily Spend Cap") O and `lifetime_spend_cap_micro` O in the creation table; the editable-attributes table gives both as "Integer ≥ 20,000,000 (i.e., ≥ $20.00)" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- "Campaign daily budgets need to be at least 0.25 times sum of all the budgets of their ad squads" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- "lifetime_spend_cap_micro can be increased and removed. Reducing the limit is allowed as long as the new limit is 1.1 times the amount already spent. daily_budget_micro set at the campaign level & the new lifetime_spend_cap_micro are evaluated independently. Delivery stops when either the Ad Account spend cap or the Campaign Lifetime spend cap is reached" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Campaign `start_time` R, `end_time` O — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Smart Budgets (campaign-level budget): campaign `pacing_level` R = CAMPAIGN, `shared_properties` R, `buy_model` R = AUCTION, and "Optional but one of daily_budget_micro or lifetime_spend_cap_micro is required"; ad squads under it get `daily_budget_micro` / `lifetime_budget_micro` / `delivery_constraint` "Set by API", their `bid_strategy` must match `shared_properties.shared_ad_squad_bid_strategy` (documented values "AUTOBID, LOWEST_COST_WITH_MAX_BID, TARGET_COST*"; TARGET_COST needs the eligibility check `GET /v1/adaccounts/{id}/sbo_tcpa_eligibility?optimization_goal=...` and `target_cost_in_micro`), `pacing_type` cannot be ACCELERATED, and ad squad `start_time`/`end_time` are "Only required if the Ad Squad uses lifetime_budget_micro" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Optional per-ad-squad constraints under Smart Budgets (`campaign_budget_optimization_properties`): `daily_min_spend_micro`, `daily_max_spend_micro`, `lifetime_min_spend_micro`, `lifetime_max_spend_micro`; a minimum "must NOT exceed 90%" of the campaign budget and the sum of minimums must not exceed it; daily and lifetime constraints cannot be mixed — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

**Ad account level**
- Ad account `lifetime_spend_cap_micro` is "Required if billing_type is set to IO"; too many increases within 24 hours return error E38301 — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- Funding sources expose `daily_spend_limit_micro` (credit card), `available_credit_micro` (line of credit), `total_budget_micro` and `budget_spent_micro` — [Source](https://developers.snap.com/marketing-api/Ads-API/funding-sources)
- Budget exhaustion shows up as delivery statuses such as `INVALID_OVER_BUDGET_AD_SQUAD_DAILY_SPEND`, `INVALID_OVER_BUDGET_CAMPAIGN_DAILY_SPEND`, `INVALID_CAMPAIGN_LIFETIME_SPEND_CAP`, `INVALID_AD_ACCOUNT_LIFETIME_SPEND_CAP`, `INVALID_REMAINING_AD_ACCOUNT_BUDGET` — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)

### Inferences
- Canonical form mapping: "daily budget" -> ad squad `daily_budget_micro` = round(amount * 1,000,000) with `delivery_constraint: "DAILY_BUDGET"`; "lifetime budget" -> `lifetime_budget_micro` with `delivery_constraint: "LIFETIME_BUDGET"` and both dates set; form validation minimum 5.00 in account currency for daily budgets.
- Do not set campaign-level `daily_budget_micro` or `lifetime_spend_cap_micro` unless the user asks for a campaign cap; if set, validate at least 20.00 and at least 0.25 x the sum of ad squad budgets.
- With one ad squad per campaign there is no benefit in Smart Budgets; standard ad squad budgets keep the payload simple.
- Default to `bid_strategy: "AUTO_BID"` and hide the bid field; if a max bid or target cost is exposed, validate 0.01 to 100 (or 500) units per the currency table.
- A lifetime budget with no end date is not shown anywhere in the docs; treat `end_time` as required in the form when lifetime budget is chosen.

### Gaps
- No minimum for `lifetime_budget_micro` is documented, and no rule relating lifetime budget to flight length (for example a per-day minimum).
- The 5,000,000 daily minimum is stated "across all supported currencies" with no per-currency table, so 5 SEK and 5 USD are treated alike in the docs; real-world enforcement per currency was not tested.
- Whether a lifetime-budget ad squad strictly requires `end_time` is only stated for Smart Budget ad squads; the standard ad squad table marks `end_time` O.
- The campaign minimum of 20,000,000 appears only in the PATCH/editable table, not in the creation table; whether creation enforces it is unconfirmed.
- The AUTO_BID goal mapping table does not list LEAD_FORM_SUBMISSIONS although lead examples exist; supported bid strategies for lead goals are not explicit.
- The ad account currency list on the ad accounts page (AUD, DKK, CAD, EUR, GBP, NOK, SEK, USD) is shorter than the bid table (18 currencies); which list is current is not stated.
- Daily budget overspend tolerance (how far daily spend may exceed the daily budget) is not documented in the API reference.

## Snapchat — 7. Validation or dry-run options before publish

### Takeaway
The Ads API documents no `validate_only` / dry-run flag: validation happens only when the real POST/PUT/PATCH is sent. The documented substitutes are (a) creating every entity with `status: PAUSED`, (b) a test ad account (`"test": true`) that can never serve, (c) pre-flight read endpoints (pixel goal eligibility, audience size, bid estimate, targeting options), and (d) creative preview links. Errors come back per item inside a 200-style envelope (`sub_request_status: ERROR` plus `sub_request_error_reason`) or as a top-level `request_status: ERROR` with `error_code`.

### Cited Findings

**No dry-run; what exists instead**
- None of the Ads API pages read (api-patterns, campaigns, ad-squads, creatives, ads, media, errors, FAQ) describes a validate-only, dry-run or sandbox parameter for write calls; the only "test" switches documented are the test ad account and `test=true` on stats requests — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Test ad account: ad account attribute `test` O, value true; test ad accounts "can never serve live ads"; the stated intention is "to be able to execute write requests without risking that ads will go live"; created with `POST /v1/organizations/{organization_id}/adaccounts` including `"test": true` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)
- Entities under a test account report delivery status `TEST_AD_ACCOUNT` ("Ad account is test account") — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)
- Fake reporting data: "you can get dummy data if you add test=true to any reporting API request" — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Paused creation: `status` accepts ACTIVE or PAUSED on campaign (R), ad squad (O) and ad (R), so the full chain can be created without delivery — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

**Pre-flight checks that are real endpoints**
- Pixel goal/conversion-window eligibility: `GET /v1/pixels/{pixel_id}/campaign_eligibilities` (optional `optimization_goal`, `conversion_window`, `ad_account_id`) returns `eligibility_status` ELIGIBLE, ELIGIBLE_WARNING or INELIGIBLE per combination; ineligible combinations are rejected at ad squad creation — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- TARGET_COST eligibility for Smart Budgets: `GET /v1/adaccounts/{ad_account_id}/sbo_tcpa_eligibility?optimization_goal=...` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Audience size from an unsaved ad squad spec: `POST /v1/adaccounts/{ad_account_id}/audience_size_v2` — [Source](https://developers.snap.com/marketing-api/Ads-API/audience-size)
- Bid estimate from an unsaved targeting spec: `POST /v1/adaccounts/{ad_account_id}/bid_estimate` — [Source](https://developers.snap.com/marketing-api/Ads-API/bid-estimate)
- Targeting availability per country: `GET /v1/targeting/v1/options?country_code={cc}` — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)
- Ad types already in an ad squad (mixing rules): `GET /v1/adsquads/{ad_squad_id}/ad_squad_ad_restrictions` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Pixel health: `GET /v1/pixels/{pixel-id}/domains/stats` and `GET /v1/pixels/{pixel-id}/stats` show whether the pixel fires on the destination domain — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)
- Creative preview after creation: `GET /v1/creatives/{creative_id}/creative_preview` returns a `creative_preview_link` from which a login-free page `https://ad-preview.snapchat.com/?creative_id={CREATIVE_ID}&expires_at={EXPIRES_AT}&signature={SIGNATURE}` is built (valid 90 days); `GET /v1/creatives/{creative_id}/snapcode` returns a Snapcode preview valid 7 days — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Media readiness: `media_status` READ-ONLY: PENDING_UPLOAD, READY — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- Creative processing is exposed as read-only `packaging_status` (example values PENDING, IN_PROGRESS, SUCCESS) — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

**How errors are returned**
- Per-item errors: each array element has `sub_request_status` (SUCCESS or ERROR) and, on failure, `sub_request_error_reason` formatted `Error code: <code>, message: <message> : [<context>]`; example `"Error code: E1165, message: The patch request does not follow the correct format for JSON Patches : [Patch must not modify the entity ID]"` — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Request-level errors: `{"request_status":"ERROR","request_id":"...","debug_message":"Resource can not be found","display_message":"We're sorry, but the requested resource is not available at this time","error_code":"E3003"}`; E3002 = not authorized for the action, E3003 = resource not found or no permission — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- HTTP status codes listed: 400, 401, 403, 404, 405, 406, 410, 418, 429, 500, 503 (generic descriptions only; no E-code catalogue) — [Source](https://developers.snap.com/marketing-api/Ads-API/errors)
- Expired token: HTTP 401 with `WWW-Authenticate: Bearer error="invalid_token"` — [Source](https://developers.snap.com/marketing-api/Ads-API/authentication)
- Non-fatal warnings (from 15 September 2026): ad squad creation can succeed with `sub_request_warnings: [{"code": "...", "message": "..."}]`, codes `CONVERSION_WINDOW_NULL_AUTO_SET` and `ADSQUAD_DATES_OUTSIDE_CAMPAIGN_WINDOW` (message variants include "the ad squad will never deliver") — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Example business-rule E-codes: E1165, E1166, E2023 (PATCH format / not applicable / immutable field changed) — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- E36149 (creative in use, cannot delete), E36151 (more than 50 creatives in a batch delete), E36150, E1004 — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- E7007 (media copy of media that is invalid or not uploaded) — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- E9001 (synchronous stats response too large, HTTP 400) — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- E38301 (ad account lifetime spend cap increased too many times in 24 hours) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)

**Batch semantics**
- Create and update endpoints are bulk: "you can create several objects at the same time as long as they share the same parent"; PATCH works on a single entity — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Partial success is possible and is signalled by `request_status: "PARTIAL"` with mixed per-item `sub_request_status` values (documented examples: media copy and bulk creative delete) — [Source](https://developers.snap.com/marketing-api/Ads-API/media)
- A PATCH is atomic for its entity: "If the patched entity violates any validation rule, the request fails and no changes are persisted" — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Entity request limits per call: Creative 10, Media 10, Campaign 30, Ad Squad 30, Ad 30 (Organization 15, Ad Account 15, Segments 15) — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Only the asynchronous creative-delete jobs take an `Idempotency-Key` header (missing key = E1004); no idempotency mechanism is documented for campaign, ad squad, creative or ad creation — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

### Inferences
- Recommended publish sequence: run local schema validation, call eligibility / audience size / bid estimate, then create campaign, ad squad and ad with `status: PAUSED`, check every `sub_request_status` and `sub_request_warnings`, and only then flip statuses to ACTIVE (campaign last or ad last). On any failure delete the entities already created, because there is no transaction across the five calls.
- Always inspect the body even on HTTP 200: `request_status` may be `PARTIAL` or the single item may be `ERROR`. Compare case-insensitively because older examples return lowercase `success`.
- Without idempotency keys, a timed-out create must be reconciled by listing children of the parent (`GET /v1/campaigns/{id}/adsquads`, sorted `created_at-desc`) before retrying, otherwise duplicates are possible.
- A per-customer test ad account is the closest thing to a sandbox, but creating one needs organization-level write permission and it lives in the customer's organization; it suits integration testing by the portal vendor rather than per-publish validation.

### Gaps
- No validate-only or dry-run parameter is documented for any write endpoint; absence was established by keyword search (validate_only, dry run, sandbox) across all downloaded Ads API pages, not by a statement from Snap.
- There is no published catalogue of E-codes with meanings; only scattered examples exist, so user-facing error mapping must rely on the returned message text.
- Whether a failed item in a bulk create rolls back the other items or yields `PARTIAL` is shown only for media copy and creative delete, not for campaign / ad squad / ad creation.
- Which HTTP status accompanies a body with `sub_request_status: ERROR` (200 versus 400) is not stated in the docs.
- The complete list of `sub_request_warnings` codes is not given beyond the two above.
- Whether test ad accounts run ad review (so that review outcomes can be tested) is not documented.

## Snapchat — 8. Publishing and status

### Takeaway
There is no separate publish call: an ad is live when the campaign, ad squad and ad all have `status: ACTIVE`, the ad's `review_status` is APPROVED, dates and budgets are valid, and the ad account/funding is healthy. The configured `status` (ACTIVE/PAUSED) is set by the client; `effective_status`, `review_status`, `review_status_reasons` and the `delivery_status` array are read-only and must be polled with GET calls, because no status webhooks are documented.

### Cited Findings

**Configured status**
- Campaign `status` R: ACTIVE, PAUSED — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Ad squad `status` O: ACTIVE, PAUSED (creation table); R in the editable table ("Configured delivery state") — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Ad `status` R: ACTIVE, PAUSED — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- Campaign and ad squad examples also carry `"creation_state": "PUBLISHED"` in request and response bodies; the attribute is not described in any attribute table — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Quick-start flow creates campaign, ad squad and ad directly with `"status": "ACTIVE"`; "The ad enters review_status: PENDING and goes live once approved" — [Source](https://developers.snap.com/marketing-api/Ads-API/quick-start)

**Review**
- Ad `review_status` READ ONLY: PENDING, APPROVED, REJECTED; `review_status_reasons` READ ONLY: "if rejected, list of reasons" (free-text strings, for example "Your Brand Name does not reflect the Paying Advertiser...") — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- Creative carries its own `review_status` (list filter values PENDING_REVIEW, APPROVED, DISAPPROVED), `review_status_details`, and `packaging_status`; "The review_status starts as PENDING_REVIEW" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "Is the updated_at attribute on Ad level affected by Ad Review? Yes it is, the updated_at attribute is updated when the review status of the Ad changes" — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Re-review triggers: "Making changes to a creative will impact all ads associated with the creative. These changes will trigger re-review of associated ads and the ads will be paused. Once the ads are re-approved, they will start delivering again" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "Updating the targeting of an Ad Squad will push the ads back into review and for live Ad Squads the delivery will be paused momentarily" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)

**Delivery status**
- `delivery_status` is a read-only array on campaign, ad squad and ad (also on ad account); `effective_status` (examples ACTIVE, PAUSED) is returned next to `status`; ad squads also return `targeting_reach_status` (example VALID) — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Delivery status values by entity — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)

| Entity | Values (selection, exact spelling) | Meaning |
|---|---|---|
| Common | `PENDING` | Default |
| Common | `VALID` | Entity is valid for delivery |
| Common | `INVALID_NOT_ACTIVE` | Entity status is not active |
| Common | `INVALID_NOT_EFFECTIVE_ACTIVE` | Entity is active but a parent prevents it becoming active |
| Common | `INVALID_START_TIME`, `INVALID_END_TIME`, `INVALID_EFFECTIVE_START_TIME`, `INVALID_EFFECTIVE_END_TIME`, `INVALID_START_TIME_AFTER_END_TIME` | Start in the future / end in the past / inconsistent dates |
| Common | `INVALID_EFFECTIVE_DELETED`, `INVALID_EFFECTIVE_INVALID` | Effectively deleted or invalid, often due to parent |
| Organization | `NOT_ACTIVE_ORGANIZATION`, `NOT_ENTERPRISE_ORGANIZATION` | Organization state/type |
| Ad Account | `TEST_AD_ACCOUNT`, `INVALID_REMAINING_AD_ACCOUNT_BUDGET`, `INVALID_AD_ACCOUNT_LIFETIME_SPEND_CAP`, `INVALID_OVER_BUDGET_AD_ACCOUNT_FINALIZED_LIFETIME_SPEND`, `INVALID_OVER_BUDGET_AD_ACCOUNT_REALTIME_LIFETIME_SPEND` | Test account or budget exhausted |
| Campaign | `INVALID_CAMPAIGN_LIFETIME_SPEND_CAP`, `INVALID_OVER_BUDGET_CAMPAIGN_FINALIZED_LIFETIME_SPEND`, `INVALID_OVER_BUDGET_CAMPAIGN_REALTIME_LIFETIME_SPEND`, `INVALID_OVER_BUDGET_CAMPAIGN_DAILY_SPEND`, `NO_VALID_AD_SQUAD`, `INVALID_CAMPAIGN_HAS_NO_ACTIVE_AD_SQUAD`, `INVALID_TEST_ACCOUNT` | Caps reached or no deliverable child |
| Ad Squad | `INVALID_TARGETING_REACH_STATUS`, `INVALID_PENDING_TARGETING_REACH_STATUS`, `INVALID_AD_SQUAD_HAS_NO_ACTIVE_ADS`, `INVALID_AD_SQUAD_HAS_UNSUPPORTED_AD_TYPE`, `INVALID_AD_SQUAD_LIFETIME_SPEND_CAP`, `INVALID_OVER_BUDGET_AD_SQUAD_FINALIZED_LIFETIME_SPEND`, `INVALID_OVER_BUDGET_AD_SQUAD_REALTIME_LIFETIME_SPEND`, `INVALID_AD_SQUAD_DAILY_SPEND_CAP`, `INVALID_OVER_BUDGET_AD_SQUAD_DAILY_SPEND`, `NOT_DELIVERING_AD_CONTAINS_INVALID_AUDIENCE`, `LEARNING PHASE` | Reach too small/pending, no active ad, budgets, deleted audience, learning |
| Ad | `NOT_APPROVED_AD`, `INVALID_NOT_APPROVED_REVIEW_STATUS` ("The Ad has failed Ad review"), `INVALID_PENDING_REVIEW_STATUS` ("Ad review is still pending"), `INVALID_NO_CREATIVE_EFFECTIVE_ACTIVE`, `INVALID_CREATIVE_PACKAGING_STATUS` ("Processsing of image/video asset failed"), `INVALID_UNSUPPORTED_AD_TYPE` | Review or creative processing state |

- A campaign response example shows `"delivery_status": ["DELIVERING"]` although `DELIVERING` is not in the delivery status table; another example shows `INVALID_UNKNOWN` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- Polling endpoints: `GET /v1/campaigns/{campaign_id}`, `GET /v1/adsquads/{ad_squad_id}`, `GET /v1/ads/{ad_id}`, and list forms `GET /v1/adaccounts/{id}/campaigns`, `GET /v1/campaigns/{id}/adsquads`, `GET /v1/adsquads/{id}/ads`, `GET /v1/campaigns/{id}/ads`, `GET /v1/adaccounts/{id}/ads` (`limit` 50-1000, `sort=updated_at-desc|created_at-desc`) — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- Bulk fetch by id: `POST .../get_{entities}_by_ids` for up to 2000 ids — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)

**What must be true for delivery (each mapped to a documented blocker)**
- Organization active and of type enterprise; ad account not a test account and with remaining budget / valid spend cap — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)
- Campaign ACTIVE, within start/end time, below daily and lifetime caps, with at least one active valid ad squad — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)
- Ad squad ACTIVE, within dates, budget not exhausted, `targeting_reach_status` valid (not pending/invalid), at least one active ad, audiences not deleted — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)
- Ad ACTIVE with approved review, an effectively active creative, and successful creative packaging — [Source](https://developers.snap.com/marketing-api/Ads-API/delivery-status)
- Ad accounts flagged for political/advocacy need `paying_advertiser_name`; Housing/Credit/Employment advertisers need `regulations.restricted_delivery_signals` on the ad account before the campaign can carry it — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-accounts)

### Inferences
- Portal status model: Draft (not sent) -> Created/Paused (`status: PAUSED`) -> In review (ad `review_status: PENDING` or delivery status `INVALID_PENDING_REVIEW_STATUS`) -> Rejected (`REJECTED` plus `review_status_reasons`) -> Scheduled (`INVALID_START_TIME`) -> Live (`delivery_status` contains `VALID` / `DELIVERING`, possibly `LEARNING PHASE`) -> Ended (`INVALID_END_TIME`) / Out of budget (`INVALID_OVER_BUDGET_*`).
- Poll the ad (not only the campaign) after publish: review outcome and reasons exist only on the ad; sort lists by `updated_at-desc` to detect review changes cheaply since review updates `updated_at`.
- Treat `delivery_status` as an open-ended list of strings (store raw values), since the docs' examples include values absent from the table.
- "Pause" in the portal = set `status: PAUSED` on the campaign (children become `INVALID_NOT_EFFECTIVE_ACTIVE`); "resume" = back to ACTIVE with no re-review, since status is not listed among re-review triggers.

### Gaps
- No documented review SLA or typical review duration in the API reference.
- No webhook/callback for review or delivery changes; polling frequency guidance is absent.
- `creation_state` values other than PUBLISHED (a draft state is implied by "No active, paused, or draft Ad" on the creatives page) are undocumented.
- `effective_status` values beyond ACTIVE and PAUSED seen in examples are not enumerated.
- The exact value that signals "currently delivering" is ambiguous: the table says `VALID`, one example shows `DELIVERING`.
- Whether an ad is reviewed while its `status` is PAUSED (so review can finish before activation) is not stated.
- Creative `review_status` (PENDING_REVIEW/APPROVED/DISAPPROVED) versus ad `review_status` (PENDING/APPROVED/REJECTED): the docs do not explain how the two relate; the ad-level value is the one tied to delivery statuses.

## Snapchat — 9. Editing

### Takeaway
Two update styles exist: bulk PUT on the parent collection, which requires the whole object (omitted defaulted attributes are reset), and single-entity PATCH with JSON Patch (RFC 6902), available for campaign, ad squad, ad and creative. Name, status, dates, budgets, bids and targeting are editable; objective-defining fields (ad squad `optimization_goal`, `billing_event`, `campaign_id`; creative `type`; ad `creative_id`) are not, and editing creative content or targeting sends ads back to review. DELETE is permanent.

### Cited Findings

**Methods**
- PUT pattern `PUT /v1/{PLURAL_PARENT_ENTITY_NAME}/{PARENT_ENTITY_ID}/{PLURAL_ENTITY_NAME}`, bulk for entities sharing a parent; "IMPORTANT! The API expects the entire object when updating any fields. Omitting attributes that have default values will reset those attributes to the default" — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- PATCH pattern `PATCH /v1/{PLURAL_PARENT_ENTITY_NAME}/{PARENT_ENTITY_ID}/{PLURAL_ENTITY_NAME}/{ENTITY_ID}`; body is a JSON array of operations; header `Content-Type: application/json-patch+json`; operations `replace`, `add`, `remove`, `test` (`move` and `copy` not supported); "supported for the entities Creative, Ad, Ad Squad and Campaign" — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- PATCH restrictions: `/id` cannot be modified; "Array index paths (e.g. /targeting/geos/0) are not supported. To update an array field, replace the entire array"; the patched entity is validated like a PUT and "If the patched entity violates any validation rule, the request fails and no changes are persisted" — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- PATCH error codes: E1165 (malformed patch / unsupported op / targets id / array index), E1166 (path does not exist, `test` mismatch, parent null), E2023 ("The resulting entity changed a field that is immutable once set") — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Example: `curl -X PATCH -H "Content-Type: application/json-patch+json" -d '[{"op": "replace", "path": "/name", "value": "Badger Tunneling Campaign V2"}]' https://adsapi.snapchat.com/v1/adaccounts/{ad_account_id}/campaigns/{campaign_id}` — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

**Endpoints per entity**

| Entity | PUT | PATCH | DELETE | Source |
|---|---|---|---|---|
| Campaign | `/v1/adaccounts/{ad_account_id}/campaigns` | `/v1/adaccounts/{ad_account_id}/campaigns/{campaign_id}` | `/v1/campaigns/{campaign_id}` | [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns) |
| Ad squad | `/v1/campaigns/{campaign_id}/adsquads` | `/v1/campaigns/{campaign_id}/adsquads/{ad_squad_id}` | `/v1/adsquads/{ad_squad_id}` | [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads) |
| Ad | `/v1/adsquads/{ad_squad_id}/ads` | `/v1/adsquads/{ad_squad_id}/ads/{ad_id}` | `/v1/ads/{ad_id}` | [Source](https://developers.snap.com/marketing-api/Ads-API/ads) |
| Creative | `/v1/adaccounts/{ad_account_id}/creatives` | `/v1/adaccounts/{ad_account_id}/creatives/{creative_id}` | `/v1/creatives/{creative_id}` | [Source](https://developers.snap.com/marketing-api/Ads-API/creatives) |

**Campaign**
- Editable (PUT and PATCH): `name` R, `status` R (ACTIVE, PAUSED), `start_time` R, `end_time` O ("must be after start_time"), `daily_budget_micro` O and `lifetime_spend_cap_micro` O (each "Integer ≥ 20,000,000"), `pacing_level` R, `measurement_spec` O, `objective_v2_properties` R (sub-fields `objective_v2_type`, `promotion_type`), `shared_properties.target_cost_in_micro` ("partially mutable") — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- `lifetime_spend_cap_micro` may be increased or removed; lowering is allowed only to at least 1.1 times the amount already spent — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)
- "campaigns with a RESERVED buy_model cannot be modified through the API" — [Source](https://developers.snap.com/marketing-api/Ads-API/campaigns)

**Ad squad**
- Editable: `name` R, `status` R, `bid_strategy` R, `bid_micro` R/O, `daily_budget_micro`, `lifetime_budget_micro`, `start_time` ("on update new value must be current time or forward in time"), `end_time` O, `targeting` R ("the country cannot be changed for ad squads with AD_TO_CALL or AD_TO_MESSAGE ads"), `pixel_id` O, `cap_and_exclusion_config` O, `included_content_types` / `excluded_content_types` O, `pacing_type` O, `placement_v2` O, `event_sources` O, `measurement_provider_names` O, `ad_scheduling_config` O — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Non-editable: `id`, `created_at`, `updated_at`, `delivery_status`, `effective_status` ("Server-managed or read-only"); `campaign_id` "Immutable on creation"; `billing_event` "Immutable on creation for auction products"; `optimization_goal` "Immutable on creation"; `child_ad_type` cannot change once set — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Deprecated `auto_bid` / `target_bid` are returned on read but must be stripped from update bodies — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- "Updating the targeting of an Ad Squad will push the ads back into review and for live Ad Squads the delivery will be paused momentarily" — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Reads may return expanded or compact targeting; request `targeting_v2=ENABLED` to always get compact form before editing — [Source](https://developers.snap.com/marketing-api/Ads-API/targeting)

**Ad**
- PUT-updatable attributes: `name` R, `status` R (ACTIVE, PAUSED), `third_party_on_swipe_tracking_urls` O, `third_party_paid_impression_tracking_urls` O; the PATCH editable table adds `start_time` R and `end_time` O; `creative_id`, `ad_squad_id` and `type` are in neither list — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)
- `paying_advertiser_name` on the ad "is inherited from the Ad Account entity and is immutable" — [Source](https://developers.snap.com/marketing-api/Ads-API/ads)

**Creative**
- Editable any time: `name` R (max 375), `brand_name` R (max 32), `headline` R (max 34), `call_to_action` R (enum per creative type), `shareable` O, `favorite_display_mode` O, `cta_color_display_mode` O, `profile_properties` R, `offer_disclaimer_id` O; `web_view_properties.url` R ("URL string, SSL hosted") and `block_preload` O are updatable — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "Updatable only before the Creative is part of an Ad that has started serving": `top_snap_media_id`, `preview_creative_id`, `forced_view_eligibility`, `ad_to_lens_properties.lens_media_id`, `composite_properties.creative_ids` — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Non-editable: `id`, `ad_account_id`, `type` ("type cannot change after creation"), `created_at`, `updated_at`, `packaging_status`, `review_status` — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- "Making changes to a creative will impact all ads associated with the creative. These changes will trigger re-review of associated ads and the ads will be paused. Once the ads are re-approved, they will start delivering again" — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)

**Delete**
- `DELETE /v1/{PLURAL_ENTITY_NAME}/{ENTITY_ID}`; "IMPORTANT! Deleted objects cannot be undeleted"; the response is an empty array, for example `{"request_status":"success","request_id":"...","campaigns":[]}` — [Source](https://developers.snap.com/marketing-api/Ads-API/api-patterns)
- Deleted campaigns, ad squads and ads can still be listed with the list-endpoint parameter `read_deleted_entities=true`, which returns the read-only `deleted` attribute ("only shown when using the parameter read_deleted_entities"); it cannot be combined with `sort` — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Conflict on the same page: the delete section says "deleted ad squads cannnot be retrieved via the API" while the list endpoint documents `read_deleted_entities` for deleted Ad Squad entities; the parameter description is the more specific statement — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- A creative can be deleted only when "No active, paused, or draft Ad uses it" (else E36149); "Deleting an Ad, Ad Squad, Campaign, or Ad Account releases a Creative from the associated Ad use"; deleted creatives remain retrievable with `read_deleted_entities=true` and "reporting data remains available for deleted creatives"; batch delete `DELETE /v1/adaccounts/{id}/creatives?ids=` up to 50 — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Audit logs exist for Campaigns/AdSquads/Ads/Creatives and record actions such as `"action": "DELETED"` — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)

### Inferences
- Prefer PATCH for every edit from the portal (rename, pause, budget, dates, URL, headline): it avoids the PUT hazard of resetting unspecified defaulted attributes and of echoing deprecated read-only fields.
- To change targeting with PATCH, send one `replace` on `/targeting` with the full targeting object (array index paths are rejected).
- Changing the image/video of a live ad means creating a new media + creative + ad and pausing or deleting the old ad, because `top_snap_media_id` is locked once the ad has served and `creative_id` on an ad is not updatable.
- Changing objective or optimization goal means creating a new ad squad (and usually campaign); the form should lock those fields after publish.
- Edits to headline, brand name, CTA or URL should be surfaced to the user as "will pause the ad until re-approved".
- Deleting a campaign cascades in effect to its children (`INVALID_EFFECTIVE_DELETED`), so the portal should archive locally and prefer PAUSED over DELETE unless the user explicitly deletes.

### Gaps
- Whether deleting a campaign also deletes (rather than only effectively disables) its ad squads and ads is not stated explicitly.
- Whether stats remain queryable for deleted campaigns / ad squads / ads is stated only for creatives.
- The ad's `creative_id` immutability is inferred from its absence in both editable lists; the docs do not say "immutable".
- The ad PATCH table lists `start_time`/`end_time`, which do not exist in the ad creation table; their behaviour is undocumented.
- Which specific creative edits trigger re-review (for example `name` only) is not differentiated; the docs say "Making changes to a creative".
- Whether budget or date edits on a live ad squad reset the learning phase is not documented in the API reference.
- The audit log endpoint itself was not read (page not among those downloaded); only its existence is confirmed via the FAQ.

## Snapchat — 10. Tracking

### Takeaway
All performance data comes from one pattern, `GET /v1/{adaccounts|campaigns|adsquads|ads}/{id}/stats`, with `fields`, `granularity`, `start_time`/`end_time` and optional `breakdown`; data refreshes about every 15 minutes and is final 48 hours after the end of the ad-account-timezone day. Snap returns raw counts only (spend in micro-currency, clicks are called `swipes`); CTR, CPC, CPM, CPA and ROAS must be computed by the portal, and conversion counts depend on the attribution windows passed in the request (defaults 28-day swipe, 1-day view).

### Cited Findings

**Endpoints and envelopes**
- "Measurement endpoints provides stats data that is updated approximately every 15 minutes"; request pattern `GET /v1/{PLURAL_ENTITY_NAME}/{ENTITY_ID}/stats` — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Endpoints: `GET /v1/adaccounts/{ad_account_id}/stats` ("the spend metric is the only metric available for the ad account entity" unless a `breakdown` is used), `GET /v1/campaigns/{campaign_id}/stats`, `GET /v1/adsquads/{ad_squad_id}/stats`, `GET /v1/ads/{ad_id}/stats`; creative and media: `GET /v1/creatives/{creative_id}/stats` and `GET /v1/media/{media_id}/stats`, DAY and LIFETIME granularity only, no reach metrics — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Response for TOTAL: `{"request_status":"SUCCESS","request_id":"...","total_stats":[{"sub_request_status":"SUCCESS","total_stat":{"id":"...","type":"CAMPAIGN","granularity":"TOTAL","stats":{"impressions":0,"swipes":0,"spend":0,...},"finalized_data_end_time":"..."}}]}`; for DAY/HOUR: `timeseries_stats[].timeseries_stat` with `start_time`, `end_time`, and `timeseries[]` of `{start_time,end_time,stats{}}`; with `breakdown` the stats are nested under `breakdown_stats.{ad|adsquad|campaign}[]` — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Request parameters — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)

| Parameter | Required | Possible values / rule |
|---|---|---|
| `granularity` | R | TOTAL, DAY, HOUR, LIFETIME |
| `start_time`, `end_time` | R ("required for DAY and HOUR granularity and they must be set to the start of an hour") | ISO 8601; for DAY they must be the day boundary in the ad account timezone; for TOTAL both or neither (neither = lifetime plus realtime) ; none allowed for LIFETIME |
| `fields` | O | comma-separated metric names; default `impressions,spend` |
| `breakdown` | O | `ad`, `adsquad` (campaign stats only), `campaign` (ad account stats only) |
| `swipe_up_attribution_window` | O | 1_DAY, 7_DAY, 28_DAY (default) |
| `view_attribution_window` | O | none, 1_HOUR, 3_HOUR, 6_HOUR, 1_DAY (default), 7_DAY, 28_DAY (deprecated; legacy data until 1 March 2021) |
| `action_report_time` | O | `conversion` (default, by time of conversion), `impression` (by time of the ad impression; available from 1 May 2020) |
| `conversion_source_types` | O | web, app, offline, total, total_off_platform, total_on_platform (mmp added automatically for Unified Attribution campaigns) |
| `report_dimension` (insights) | O | country, region, dma, gender, age, `age,gender`, os, `country,os`, make, lifestyle_category (one dimension at a time, age and gender combinable) |
| `omit_empty` | O | false (default), true |
| `position_stats` | O | true (story ad positions) |
| `limit` | O | pagination for breakdown queries, maximum 200; `paging.next_link` |
| `test` | O | true returns fake stats |
| `async`, `async_format` | O | true; csv (default), excel |

- Time-window limits for synchronous calls: HOUR "start_time and end_time within 7 days"; DAY "within 31 days"; TOTAL day-boundary with both or neither time; LIFETIME takes no times; reach metrics (`uniques`, `frequency`, `attachment_uniques`, `attachment_frequency`, `total_reach`, `earned_reach`) are not available at HOUR — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- The earliest queryable date is 2013-01-01; delivery insights (`report_dimension`) exist only from 1 January 2020, only on days with at least 30 impressions, and are estimates — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Oversized synchronous responses fail with HTTP 400 `{"request_status":"ERROR","error_code":"E9001",...}`; the remedy is a narrower query, pagination, or async — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)

**Metrics**
- Core fields: `impressions`, `swipes` (swipe-ups, Snap's click), `spend` (micro-currency), `video_views` ("at least 2 seconds of consecutive watch time or a swipe up action"), `screen_time_millis`, `quartile_1`, `quartile_2`, `quartile_3`, `view_completion`, `coupon_used_local`, `coupon_used_usd`; `view_time_millis` is superseded by `screen_time_millis` — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Additional fields: `uniques` (reach), `frequency`, `swipe_up_percent`, `avg_screen_time_millis`, `video_views_time_based`, `video_views_5s` (from 11 March 2025), `video_views_15s`, `engaged_views` (5 seconds or longer, from 10 February 2025), `landing_page_views` (from 10 December 2024), `profile_clicks`, `story_opens`, `story_completes`, `total_installs`, `ios_installs`, `android_installs`, `native_leads` (LEAD_GENERATION: submitted lead forms), `attachment_*` metrics — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Pixel conversion fields (each also has a `_value` variant in ad account micro-currency): `conversion_purchases`, `conversion_purchases_value`, `conversion_add_cart`, `conversion_start_checkout`, `conversion_view_content`, `conversion_add_billing`, `conversion_sign_ups`, `conversion_searches`, `conversion_page_views`, `conversion_subscribe`, `conversion_save`, `conversion_add_to_wishlist`, `conversion_start_trial`, `conversion_list_view`, `conversion_visit`, `custom_event_1` to `custom_event_5`, and others; "available for ads that have been setup to track conversions through Snap Pixel" — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Each conversion metric has attribution variants with suffixes `_swipe_up`, `_engaged_view`, `_view` (for example `conversion_purchases_swipe_up`) — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Ads Manager to API mapping: Spend = `spend`, Paid Impressions = `impressions`, Paid Reach = `uniques`, Paid Frequency = `frequency`, Swipe Ups = `swipes`, Video Views = `video_views`, Completions = `view_completion`, Purchases = `conversion_purchases`, Purchases Value = `conversion_purchases_value`; Paid eCPM, Swipe Up Rate, eCPSU, eCPV, Avg Screen Time and ROAS are "Calculated Metric" entries with no API field ("Calculated Metrics in the Snap Ads Manager do not directly map to fields in the Marketing API") — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Monetary stats are micro-currency in the ad account currency: "1.00 local currency unit = 1000000 Micro-currency" — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)

**Attribution**
- "By default, Snap's attribution windows are 28 days post-swipe, 2 day post-view for engaged views (5 seconds or longer) and 1 day post-view (views shorter than 5 seconds)"; engaged-view conversions always use a fixed two-day window and take no parameter — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Allowed window combinations: view `none`, 1_HOUR, 3_HOUR, 6_HOUR, 1_DAY with any swipe window; view 7_DAY only with swipe 7_DAY or 28_DAY; view 28_DAY only with swipe 28_DAY; `view_attribution_window=none` returns no view conversions — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- The reporting windows are query parameters and are independent of the ad squad's optimization `conversion_window` (`SWIPE_28DAY_VIEW_1DAY` (default), `SWIPE_7DAY`), which steers delivery optimisation — [Source](https://developers.snap.com/marketing-api/Ads-API/ad-squads)
- Pixel, iOS opted-out and Conversions API conversions (the "partially tracked group") are not supported for hourly conversions and for region, DMA, device make, lifestyle category and product breakdowns — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Conversions are only attributed to an ad squad when "the pixel_id parameter [is] set in the Ad Squad creation call" — [Source](https://developers.snap.com/marketing-api/Ads-API/snap-pixel)

**Freshness, finality, retention**
- "Metrics are finalized 48 hours after the end of the day in the timezone set by the Ad Account"; LIFETIME granularity "is only accessible as finalized data, available after 48-72 hours" — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Each response carries `finalized_data_end_time` (non-conversion metrics, including uniques and reach, are final before this time) and `conversion_data_processed_end_time` (conversion metrics by time of conversion are final before this time) — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Timings are stored in UTC, so DAY requests must offset `start_time`/`end_time` to the ad account timezone, and the offset changes with daylight saving (a common cause of failing daily jobs) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Stats of deleted creatives remain retrievable — [Source](https://developers.snap.com/marketing-api/Ads-API/creatives)
- Lead data: "Data collected via Lead Gen Ads is not stored for more than 30 days"; leads are exported with `POST /v1/adaccounts/{ad_account_id}/leads_report?async_format=csv&start_time=...&end_time=...` then `GET /v1/adaccounts/{ad_account_id}/leads_report?report_run_id=...`; the download URL is valid 48 hours — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)

**Async reports**
- Add `async=true` (R for async) and optional `async_format` (csv default, excel) to any of the four stats endpoints; the response is `async_stats_reports[].async_stats_report{report_run_id, async_status:"STARTED"}` — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Poll `GET /v1/{adaccounts|campaigns|adsquads|ads}/{id}/stats_report?report_run_id={id}`; `async_status` is RUNNING then COMPLETED, with the file URL in `result`; "The download url will be valid for seven days" — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Async requests do not enforce the synchronous per-granularity time caps (for example the 7-day HOUR limit) but still need hour alignment, day boundaries in the ad account timezone for DAY, and dates on or after 2013-01-01; TOTAL without times is treated as LIFETIME — [Source](https://developers.snap.com/marketing-api/Ads-API/measurement)
- Role needed for reporting: org member plus ad account role `reports` (or higher) — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)
- Dummy data for development: "add test=true to any reporting API request" — [Source](https://developers.snap.com/marketing-api/Ads-API/faq)

### Inferences
- Derived metrics to compute client-side: CTR (swipe-up rate) = `swipes / impressions`; CPM = `spend / impressions * 1000`; CPC (eCPSU) = `spend / swipes`; CPV = `spend / video_views`; CPA = `spend / conversion_purchases` (or the chosen conversion); ROAS = `conversion_purchases_value / spend`; all money values divided by 1,000,000 first. `swipe_up_percent` and `frequency` are the only ratios Snap returns.
- A dashboard sync job can use one call per ad account: `GET /v1/adaccounts/{id}/stats?granularity=DAY&breakdown=campaign&fields=impressions,swipes,spend,video_views,conversion_purchases,conversion_purchases_value&start_time=...&end_time=...&limit=200` in windows of at most 31 days, re-pulling the trailing 3 days (48-hour finalisation) and, for conversions, the trailing 28 days (longest swipe window) when `action_report_time=impression` is used.
- For cross-platform comparability the portal should pin the attribution windows explicitly in every request (for example `swipe_up_attribution_window=7_DAY&view_attribution_window=1_DAY`) rather than rely on Snap's 28-day default.
- Daily boundaries must be computed from the stored ad account `timezone` with a DST-aware library.

### Gaps
- No data-retention limit for stats is documented beyond "earliest queryable date 2013-01-01"; whether old stats are ever purged is not stated.
- The field for sign-ups is spelled `conversion_sign_ups` in the conversion metrics tables but `conversion_signups` in the "Metrics and supported granularities" table on the same page; the first spelling is used in the variants table and is the likelier one, but neither was tested.
- The 31-day DAY window comes from the granularity table only; whether it applies to every metric and to breakdown queries is not spelled out.
- The docs give no SLA for conversion finality beyond `conversion_data_processed_end_time`; late pixel/CAPI events inside the attribution window will keep changing historical days.
- Whether a `breakdown=ad` query from the ad account level is allowed with all conversion fields within the E9001 size limit is not quantified (no documented row limit).
- No webhook or push mechanism for stats or status changes is documented; polling is the only option.

