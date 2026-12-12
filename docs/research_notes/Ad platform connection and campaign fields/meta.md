# Meta (Facebook + Instagram): ad account connection and Marketing API campaign fields (as of December 2026, Marketing API v27.0)

Reading notes for this file:

- Scope: how a third-party app connects a customer's Meta ad account, and which fields the Marketing API needs to create and publish a campaign. App review, access tiers, MCP and rate limits are in `research_notes/Ad platform API and MCP access/meta.md` and are not repeated here.
- Field marking used throughout: **REQUIRED** (docs flag it or state it must be sent), **CONDITIONAL** (required only in the stated situation), **OPTIONAL**. Where the reference table and the guides disagree, both are recorded.
- "Doc lag" flags: Meta's reference pages show `v25.0` in example URLs and many validation tables are still keyed by pre-v17 legacy objective names, while the guides show `v27.0`. Items that rest only on such older-style content are flagged "legacy table".
- Pages fetched through a summarising fetch tool (Facebook Login pages other than the main Login for Business page, the Graph API `debug_token`/`user` reference, the creative sub-object reference pages, and all Meta Ads Guide pages) are close paraphrases, not verbatim quotes; they are marked "(via summariser)".

## Connection flow: login, scopes, tokens, and the objects to fetch and store once

### Takeaway

Use Facebook Login for Business with a saved *configuration* (`config_id`) that requests the ad account, Page and Instagram assets plus `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement` and `pages_manage_ads`; choose either a non-expiring Business Integration System User (BISU) token or a ~60-day long-lived user token. After login, list the granted ad accounts, Pages, Instagram accounts and pixels, let the user pick one of each, and store their IDs together with the account's currency, time zone, status and funding state.

### Cited Findings

**Login product and dialog**

- Facebook Login for Business is "the preferred authentication and authorization solution for tech providers building integrations with Meta's business tools"; the app saves a *configuration* (App Dashboard > Facebook Login for Business > Configurations) that fixes the token type, token expiration, assets and permissions, and receives a Configuration ID. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Requirements: a business-type app or an app with a use case that supports the product; "All permissions that your app asks for during login must be granted by your app user or your app won't be granted any permissions"; `email` and `public_profile` cannot be requested on their own; serving businesses you do not own needs Advanced Access via App Review. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- In the dialog, `config_id` replaces `scope` (for BISU configurations `scope` "should not be used"; for user-token configurations it "can still be included" but is not recommended). — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Manual dialog URL: `https://www.facebook.com/v27.0/dialog/oauth?client_id={app-id}&redirect_uri={redirect-uri}&state={state-param}`; optional `response_type` (`code`, `token`, `granted_scopes`), `scope`; `state` is for CSRF protection and is returned unchanged; with Login for Business add `config_id=<CONFIG_ID>`. (via summariser plus direct read) — [Source](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow)
- JS SDK call for a BISU configuration: `FB.login(cb, {config_id: '<CONFIG_ID>', response_type: 'code', override_default_response_type: true})`; for a user-token configuration: `FB.login(cb, {config_id: '<CONFIG_ID>'})`. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Code exchange (server to server): `GET https://graph.facebook.com/v27.0/oauth/access_token?client_id=<APP_ID>&client_secret=<APP_SECRET>&code=<CODE>`; in the manual flow `redirect_uri` "is required and must be the same as the original" one. — [Source](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow)
- The plain (non-configuration) alternative shown in the Marketing API docs: `https://www.facebook.com/v27.0/dialog/oauth?client_id=<YOUR_APP_ID>&redirect_uri=<YOUR_URL>&scope=ads_management`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)

**Scopes (permissions)**

- Permissions supported by Login for Business for both token types include `ads_management`, `ads_read`, `business_management`, `catalog_management`, `pages_show_list`, `pages_read_engagement`, `pages_manage_ads`, `instagram_basic`, `leads_retrieval`, `read_insights`; `email`, `public_profile`, `attribution_read` and `threads_business_basic` are user-token only (N/A for BISU). — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- "If your app is managing other people's ad accounts, you need advanced access to the `ads_read` and/or `ads_management` permissions." — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- `GET /act_{id}/promote_pages` requires `pages_show_list` and `pages_manage_ads`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/promote_pages)
- Lead ads need `ads_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list` and a Page access token from a person who can perform the `ADVERTISE` task on the Page. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create)
- Insights need `ads_read`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights)
- Listing a business's ad accounts through the Business Management API needs `business_management` "at app and user level". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/reels-ads)

**Token types, lifetime, refresh**

- User access token: access is "inherited from your app user's current account access", tied to the personal Facebook account, "short-lived", implicit grant by default (authorization code supported). BISU token: access is "explicitly delegated" to only the assets the client selected in the flow, tied to the client's business portfolio, "Defaults to never expire", authorization-code grant only. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- BISU requirements: logins only from web surfaces; the client must have or create a business portfolio; your app must belong to a business portfolio you fully control, separate from the client's. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Meta recommends BISU tokens when the app "performs programmatic, automated actions on your business clients' assets without having to rely on input from an app user, or require re-authentication at a future date" (example given: "Automated retrieval of ads insights"); user tokens when the app acts in real time on user input or needs an API that requires admin permissions on a business portfolio. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- With a BISU token, `GET /v27.0/me?fields=client_business_id` returns the client's Business ID; `POST /<CLIENT_BUSINESS_ID>/system_user_access_tokens` (required `access_token` with `business_management`, required `appsecret_proof`; optional `asset`, `scope`, `system_user_id`, `fetch_only`, `set_token_expires_in_60_days`) fetches or mints granular tokens. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Clients revoke BISU tokens in Business Settings > Integrations > Connected apps; user tokens in Facebook Settings > Security and login > Business Integrations. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Long-lived user token exchange: `GET /oauth/access_token?grant_type=fb_exchange_token&client_id&client_secret&fb_exchange_token=<short-lived token>`; default user and Page tokens expire "in hours"; a long-lived token "generally lasts about 60 days"; an expired token cannot be exchanged; the call must be server-side; Page tokens obtained from a long-lived user token have no expiration date; there is no silent refresh, so after expiry the user must log in again. (via summariser) — [Source](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
- Marketing API authentication guide: the server-side code flow yields a "persistent token"; the client-side flow yields a token valid about 1-2 hours that can be exchanged; a system user token "does not expire" and is less likely to be invalidated than a long-lived user token; tokens can be invalidated by a password change or by the user removing the app, so apps must check validity and offer re-authorisation. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authentication)
- Token inspection: `GET /v27.0/debug_token?input_token={token}` returns `is_valid`, `expires_at`, `data_access_expires_at`, `scopes`, `granular_scopes`, `app_id`, `user_id`. (via summariser) — [Source](https://developers.facebook.com/docs/graph-api/reference/debug_token/)
- Error code `190` = invalid OAuth access token. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference)
- Limitation that affects the token choice: in the resumable video upload flow the user token needs `ads_read` and `ads_management`, and "uploading videos to business accounts is not yet supported" with a business system user; the uploader needs the `CREATE_CONTENT` task on the ad account. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/videoads/fbvideoads)

**Objects to list, let the user select, and store**

- Ad accounts shared with the app: `GET https://graph.facebook.com/v27.0/me/adaccounts` (documented with a BISU token). — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/ig-accounts-without-pages)
- Ad accounts of a business: `GET /<BUSINESS_ID>/owned_ad_accounts` ("returns all ad accounts owned by a business"), `GET /<BUSINESS_ID>/client_ad_accounts` ("This business can access all these client-owned ad accounts"), `GET /<BUSINESS_SCOPED_USER_ID>/assigned_ad_accounts`. — [Source](https://developers.facebook.com/docs/marketing-api/business-asset-management/guides/ad-accounts) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/client_ad_accounts)
- Businesses of the user: `businesses` edge on User ("Businesses associated with the user"). (via summariser) — [Source](https://developers.facebook.com/docs/graph-api/reference/user/)
- Ad account fields to read once with `GET /act_{id}?fields=...`: `id` (`act_<n>`), `account_id`, `name`, `account_status` (1 ACTIVE, 2 DISABLED, 3 UNSETTLED, 7 PENDING_RISK_REVIEW, 8 PENDING_SETTLEMENT, 9 IN_GRACE_PERIOD, 100 PENDING_CLOSURE, 101 CLOSED), `disable_reason`, `currency`, `timezone_id`, `timezone_name`, `timezone_offset_hours_utc`, `business`, `business_country_code`, `funding_source`, `funding_source_details`, `is_prepay_account`, `min_daily_budget`, `spend_cap`, `amount_spent`, `balance`, `tos_accepted`, `user_tos_accepted` (not valid for system users), `user_tasks`, `capabilities`, `default_dsa_beneficiary`, `default_dsa_payor`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account)
- Pages: `GET /v27.0/{user-id}/accounts` returns Page nodes the user has a role on, with `tasks` (via summariser); `GET /act_{id}/promote_pages` lists Pages that can be promoted from the ad account; `GET /<BUSINESS_ID>/owned_pages` lists Pages owned by the business. — [Source](https://developers.facebook.com/docs/graph-api/reference/user/accounts/), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/promote_pages), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/owned_pages)
- Instagram account: `GET /{PAGE_ID}/instagram_accounts?fields=id,username,profile_pic` with a Page token for the Page-connected account; `GET /act_{id}/instagram_accounts` and `GET /act_{id}/connected_instagram_accounts`; `GET /<BUSINESS_ID>/instagram_accounts`; with a BISU token `GET /me/assigned_instagram_accounts`. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/connected_instagram_accounts), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/instagram_accounts), [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/ig-accounts-without-pages)
- If the Page has no Instagram account, a Page-backed Instagram account can be created or fetched with `POST` / `GET /{PAGE_ID}/page_backed_instagram_accounts`; the creative then carries `instagram_user_id` plus the matching `page_id`; the caller needs at least the `ADVERTISER` role on the Page. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account)
- Pixel / dataset: `GET /act_{id}/adspixels` lists pixels, `POST /act_{id}/adspixels` creates one; `GET /<BUSINESS_ID>/owned_pixels` lists pixels the business owns. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adspixels) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/business/owned_pixels)
- Payment state: `funding_source` is "ID of the payment method. If the account does not have a payment method it will still be possible to create ads but these ads will get no delivery." — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account)
- Budget floor: `GET /act_{id}/minimum_budgets` (optional `bid_amount`) and the account field `min_daily_budget`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/minimum_budgets)
- EU transparency defaults: `GET /act_{id}/dsa_recommendations` and the account fields `default_dsa_beneficiary` / `default_dsa_payor`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/dsa_recommendations)
- Webhook connection (optional, per ad account, once): `POST /act_<ID>/subscribed_apps` with an ad-account admin token (user or system user). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/setup/get-started)

### Inferences

- Recommended onboarding record per connected customer: token (type, expiry, granted scopes), `client_business_id` (BISU) or user ID, `act_` ad account ID, `currency`, `timezone_name`, `account_status`, `funding_source` present yes/no, `min_daily_budget`, Page ID, Instagram user ID (or "use Page-backed account"), pixel ID plus the conversion events the user wants, `business_country_code`, and default DSA beneficiary/payor if the customer targets the EU.
- A BISU token is the better fit for a "connect once, publish and report later" portal because it does not expire and survives staff changes, but the documented video-upload limitation for business system users means video creatives may need the `file_url` route, a classic `/advideos` upload, or a user token. This must be tested before committing to BISU-only.
- With a user-token design, schedule a re-login prompt before day 60 and check `debug_token` on every publish, because there is no refresh-token grant.
- All money amounts sent later (budgets, bids) are in the account currency's minimum unit, so `currency` must be stored at onboarding to render and validate the budget field correctly.

### Gaps

- The Login for Business page lists "Facebook Pages, ad accounts or Instagram accounts" as selectable assets; whether pixels/datasets can be selected in the configuration, and how pixel access is granted to a BISU, was not confirmed.
- The page does not document a refresh procedure for BISU tokens created with a 60-day expiry.
- The dedicated reference page for `GET /{user-id}/adaccounts` could not be fetched (the URL returned a shell/404); `/me/adaccounts` is confirmed only from the Instagram-without-Pages guide. Required permission for that edge is not stated there.
- The permissions needed for `GET /{user-id}/accounts` are not stated in its Reading section (only in an error description that names `pages_read_engagement`, `pages_manage_ads` and others).
- No documented endpoint was found that returns the card/payment-method details in a customer-safe form beyond `funding_source` / `funding_source_details`; exact sub-fields of `funding_source_details` were not captured.
- System-user documentation pages (`marketing-api/system-users`) could not be fetched; the classic (own-business) system user flow is therefore not documented here.

## One-time prerequisites the API cannot create

### Takeaway

The customer must already have a Facebook Page, an ad account in good standing with a payment method, and (for full Instagram control) a professional Instagram account; the API can create a pixel and a Page-backed Instagram account but not a Page or, as far as the fetched docs show, a payment method.

### Cited Findings

- Pages: "Cannot create Pages through the API" at both access tiers. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- A Page is mandatory for ordinary ads: `object_story_spec.page_id` is the Page on which "An unpublished page post will be created"; the user must have an Admin or Editor role on that Page. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-object-story-spec/)
- Exception: with the Instagram API with Unified Login a client can connect an Instagram professional account without a Page; such ads "can only run in Instagram placements", the ad set must use `instagram` as the only `publisher_platforms` value, and the creative carries the Instagram account ID and no Page ID. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/ig-accounts-without-pages)
- Payment method: ads can be created without one but "will get no delivery"; `account_status` 3 = UNSETTLED; ad `effective_status` can be `PENDING_BILLING_INFO`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- Terms: the ad account exposes `tos_accepted` and `user_tos_accepted` (the latter "not valid for system users"). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account)
- Instagram via Business Manager: claiming an Instagram account into a business needs the account's username and password in the Business Manager UI; after that ad accounts are authorised with `POST /{IG_USER_ID}/authorized_adaccounts` (`business`, `account_id`). — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/ig-accounts-with-business-manager)
- Instagram account conditions: must be a Business account with a profile image and not private; a Page has only one connected Instagram account and one Page-backed account. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account)
- Business portfolio: required on the client side for a BISU token. — [Source](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)
- Pixel: can be created by API (`POST /act_{id}/adspixels`), so it is not a hard manual prerequisite; conversion ads additionally need `conversion_domain` on the ad (first plus second level domain, for example `facebook.com`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adspixels) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads)
- App ads: "the app developer must complete the steps" of the mobile app ads tutorial and the advertiser must have a Page; `object_store_url` "MUST be associated with that app" in the app settings. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/mobile-app-ads) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-promoted-object)
- EU targeting: `dsa_beneficiary` and `dsa_payor` must be supplied per ad set unless the ad-account defaults are set (error code 100, subcodes 3858079 / 3858081). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- Special ad categories (housing, employment, credit/financial products, politics, online gambling) must be declared on the campaign and add `special_ad_category_country`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category)
- Account object limits to respect: 25 ad accounts per person; 6,000 non-archived non-deleted ads, ad sets and campaigns per regular account according to the ad account reference; 50 ads per ad set and 200 ad sets per campaign. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)

### Inferences

- An onboarding health check can be fully automated: `account_status == 1`, `funding_source` not null, at least one promotable Page, an Instagram account or Page-backed account, and (for conversion campaigns) at least one pixel. Each failed check maps to a manual step the customer performs in Meta's own UI.
- Because a payment method cannot be confirmed as API-creatable, the portal should deep-link the customer to Ads Manager billing settings when `funding_source` is empty.

### Gaps

- No fetched page states explicitly that a payment method cannot be added through the API; this is inferred from the absence of any such endpoint in the pages read.
- Whether lead-generation terms and custom-audience terms must be accepted in the UI before the first lead form or customer-file audience is created was not researched.
- Domain verification and aggregated-event configuration requirements for conversion campaigns were not researched.
- Conflict: the ad account reference says 6,000 non-archived non-deleted objects per regular account, while the ad set and ad reference pages say 5,000 non-deleted ad sets and 5,000 non-deleted ads. Which number is enforced in v27.0 is not resolved.

## Campaign creation call chain: endpoints and required vs optional fields

### Takeaway

Five calls in order: `POST /act_{id}/campaigns`, `POST /act_{id}/adsets`, media upload (`/adimages` or `/advideos`), `POST /act_{id}/adcreatives`, `POST /act_{id}/ads`. Meta's reference tables flag very few parameters as required (`special_ad_categories` on the campaign, `name` on the ad set, `name` and `creative` on the ad); the real required set comes from prose rules and the objective/optimization-goal mapping, so the form must send more than the tables suggest.

### Cited Findings

**Common to all create calls**

- Host and version: `https://graph.facebook.com/v27.0/...`; v27.0 was released on November 4, 2026. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- Safe retries: header `X-Client-Idempotent-Key: <uuid>` on `POST /act_{id}/campaigns|adsets|adcreatives|ads`; a retry with the same key within 7 days returns the first result; the same key with different parameters is rejected; updates, deletes, batch and async request sets ignore or do not support it. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests)
- Each create returns `{id, success}`-style JSON with the new object ID. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)

**Step 1. Campaign: `POST /act_{AD_ACCOUNT_ID}/campaigns`**

- `special_ad_categories`: **REQUIRED** (the only parameter flagged `[required]` in the reference). Array of {NONE, EMPLOYMENT, HOUSING, CREDIT, ISSUES_ELECTIONS_POLITICS, ONLINE_GAMBLING_AND_GAMING, FINANCIAL_PRODUCTS_SERVICES}; send `[]` (or `["NONE"]`) when none applies. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- `name`, `objective`, `status`: listed as the required parameters in the get-started guide (not flagged in the reference table). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/basic-ad-creation/create-an-ad-campaign)
- `objective` values to use: `OUTCOME_TRAFFIC`, `OUTCOME_SALES`, `OUTCOME_LEADS`, `OUTCOME_AWARENESS`, `OUTCOME_ENGAGEMENT`, `OUTCOME_APP_PROMOTION`; the legacy objectives are "deprecated with the release of Marketing API v17.0" although the enum still lists them. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group)
- `status`: only `ACTIVE` or `PAUSED` are valid at creation. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- `special_ad_category_country`: **CONDITIONAL**, must be set when any special ad category is selected. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category)
- `buying_type`: OPTIONAL, default `AUCTION`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- `daily_budget` / `lifetime_budget` on the campaign: OPTIONAL; setting one turns on Advantage campaign budget. "either set budget at the campaign level or at the adset level, not both". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/advantage-campaign-budget)
- `bid_strategy`: OPTIONAL at campaign level, only when the campaign holds the budget; values {LOWEST_COST_WITHOUT_CAP, LOWEST_COST_WITH_BID_CAP, COST_CAP, LOWEST_COST_WITH_MIN_ROAS}. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- `promoted_object`: **CONDITIONAL**, required at campaign level for iOS 14+ app campaigns. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- Other OPTIONAL parameters: `spend_cap` (minimum about 100 USD equivalent), `start_time`, `stop_time`, `is_skadnetwork_attribution`, `budget_schedule_specs`, `adlabels`, `is_adset_budget_sharing_enabled`, `execution_options`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- Reference example body: `name=My campaign&objective=OUTCOME_TRAFFIC&status=PAUSED&special_ad_categories=[]&is_adset_budget_sharing_enabled=0`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)

**Step 2. Ad set: `POST /act_{AD_ACCOUNT_ID}/adsets`**

- `name`: **REQUIRED** (the only parameter flagged `[required]`; maximum 400 characters). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- `campaign_id`: required per the get-started guide (alternative: inline `campaign_spec`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/basic-ad-creation/create-an-ad-set)
- `daily_budget` or `lifetime_budget`: **CONDITIONAL**. "Either `daily_budget` or `lifetime_budget` must be greater than 0" unless the budget is on the campaign; integer in the account currency's minimum unit (cents for USD). `daily_budget` is "allowed only for ad sets with a duration ... longer than 24 hours". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets)
- `end_time`: **CONDITIONAL**, "required when `lifetime_budget` is specified"; with a daily budget it is optional and `end_time=0` means ongoing. `start_time`: OPTIONAL. Datetime example format in a v27 guide: `2024-07-10T10:00:00-0700`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/reels-ads)
- `targeting`: required per the get-started guide; "You must specify at least one country in targeting, unless you use a Custom Audience". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- `targeting.targeting_automation.advantage_audience` (1 or 0): **CONDITIONAL**. Since v23.0 it defaults to 1 only when the targeting is the default/"relaxed" set; otherwise the API returns an error until an explicit 1 or 0 is sent. With value 1, `age_min` may only be 18-25 and `age_max` is fixed at 65. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-audience)
- `optimization_goal`: not flagged required; "defaults to a goal associated with your `objective`". Valid goals per objective (ODAX table): Traffic/Website {LANDING_PAGE_VIEWS, LINK_CLICKS, IMPRESSIONS, REACH}; Sales/Website {OFFSITE_CONVERSIONS, VALUE, LANDING_PAGE_VIEWS, LINK_CLICKS, IMPRESSIONS, REACH}; Leads/Website {OFFSITE_CONVERSIONS, ...}; Leads/Instant forms {LEAD_GENERATION, QUALITY_LEAD}; Awareness {AD_RECALL_LIFT, REACH, IMPRESSIONS}; App promotion {LINK_CLICKS, APP_INSTALLS, APP_INSTALLS_AND_OFFSITE_CONVERSIONS, VALUE}. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- `billing_event`: not flagged required in the reference; every guide example sends it and the lead ads guide lists it under "Your request must include". Valid pairs: `LINK_CLICKS` goal allows `LINK_CLICKS` or `IMPRESSIONS`; `THRUPLAY` allows `IMPRESSIONS` or `THRUPLAY`; all other goals listed allow only `IMPRESSIONS`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/billing-events) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create)
- `bid_strategy`: OPTIONAL at ad set level (when the ad set holds the budget). If only `bid_amount` is sent the strategy becomes `LOWEST_COST_WITH_BID_CAP`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/bid-strategy)
- `bid_amount`: **CONDITIONAL**, required if `bid_strategy` is `LOWEST_COST_WITH_BID_CAP` or `COST_CAP` (integer, minimum unit of the currency). `bid_constraints.roas_average_floor`: **CONDITIONAL**, required for `LOWEST_COST_WITH_MIN_ROAS` (which also needs `optimization_goal=VALUE`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/bid-strategy)
- `promoted_object`: **CONDITIONAL**, "Required with certain campaign objectives". From the ODAX mapping: Traffic to website with `LANDING_PAGE_VIEWS`/`LINK_CLICKS`/`IMPRESSIONS`/`REACH` needs none; Sales or Leads with `OFFSITE_CONVERSIONS` need `{pixel_id, custom_event_type}`; Leads with instant forms need `{page_id}`; Awareness needs `{page_id}`; App promotion needs `{application_id, object_store_url}`. Rule: "If you use `pixel_id`, you must provide `custom_event_type`". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-promoted-object)
- `custom_event_type` enum includes PURCHASE, LEAD, COMPLETE_REGISTRATION, ADD_TO_CART, INITIATED_CHECKOUT, ADD_PAYMENT_INFO, CONTENT_VIEW, SEARCH, CONTACT, SUBSCRIBE, START_TRIAL, SCHEDULE, SUBMIT_APPLICATION, DONATE, FIND_LOCATION, OTHER (with `custom_event_str`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-promoted-object)
- `destination_type`: OPTIONAL in the table; enum includes WEBSITE, APP, MESSENGER, WHATSAPP, INSTAGRAM_DIRECT, ON_AD, ON_POST, ON_VIDEO, ON_PAGE; the lead ads guide lists `destination_type=ON_AD` under "must include" for instant-form lead ads. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create)
- `dsa_beneficiary`, `dsa_payor` (strings, max 512 characters): **CONDITIONAL**, required when the ad set targets the EU or associated territories unless ad-account defaults exist. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- `status`: `ACTIVE` or `PAUSED` only at creation. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- `attribution_spec`: OPTIONAL list of `{event_type: CLICK_THROUGH|VIEW_THROUGH|ENGAGED_VIDEO_VIEW, window_days}`. Allowed combinations (legacy table): conversion optimisation allows 1-day click, 7-day click, 1-day click + 1-day view, 7-day click + 1-day view; all other combinations only 1-day click. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- Other OPTIONAL parameters: `pacing_type`, `adset_schedule` (only with lifetime budgets), `frequency_control_specs`, `is_dynamic_creative`, `daily_min_spend_target` / `daily_spend_cap` (campaign-budget campaigns), `regional_regulated_categories` + `regional_regulation_identities` (CONDITIONAL for regulated categories in Taiwan, Australia, India, Singapore, Thailand, Malaysia, Brazil, US securities), `execution_options`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- Placement fields inside `targeting` are all OPTIONAL; omitting them gives Advantage+ (automatic) placements, which is the API default. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/placement-targeting) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- v27.0 default change: for eligible Sales ad sets whose targeting includes `user_device` or `user_os`, "Reach more people across other mobile devices" is on unless `targeting.targeting_automation.individual_setting.device` is set to `0`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- Minimum budgets (documented as illustrative and subject to change): with `LOWEST_COST_WITHOUT_CAP`, impressions-billed 0.50 USD/day, clicks/likes/video views 2.50 USD/day, low-frequency actions such as app installs 40 USD/day; doubled for accounts in a listed set of countries; lifetime minimum = daily minimum x days. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)

**Step 3. Media upload**

- Image: `POST /act_{id}/adimages` with `bytes` (Base64) or a multipart file whose filename includes the extension, or `copy_from {source_account_id, hash}`; response `images.<name>.{hash, url, width, height, ...}`; use the `hash` in creatives. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adimages)
- Image by URL instead of upload: creative `link_data.picture` (URL; "saved to the ad account's image library"); provide `image_hash` or `picture`, not both. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/)
- Video (classic): `POST /act_{id}/advideos` with `source` (file) or `file_url`, optional `name`, `title`; chunked upload through `upload_phase` {start, transfer, finish, cancel} with `upload_session_id`, `start_offset`, `end_offset`, `video_file_chunk`, `file_size`; returns the video `id`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/advideos)
- Video (resumable, v27 guide): `POST /act_{id}/video_ads?upload_phase=start` returns `{video_id, upload_url}`; upload to `https://rupload.facebook.com/video-ads-upload/v27.0/<VIDEO_ID>` with headers `Authorization: OAuth <token>`, `offset`, `file_size` (or a `file_url` header for a hosted file); poll `GET /<VIDEO_ID>?fields=status` until `status.video_status` is `ready` (other values: processing, expired, error); finish with `POST /act_{id}/video_ads` `upload_phase=finish`, `video_id`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/videoads/fbvideoads)

**Step 4. Ad creative: `POST /act_{AD_ACCOUNT_ID}/adcreatives`**

- The reference table flags no parameter as required; the get-started guide lists `name` and `object_story_spec` as required. The alternative to `object_story_spec` is `object_story_id` (an existing Page post). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/basic-ad-creation/create-an-ad-creative) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives)
- `object_story_spec` fields: `page_id`, `instagram_user_id`, and one of `link_data`, `photo_data`, `video_data`, `text_data`, `template_data`. No field is flagged required on the reference page. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-object-story-spec/)
- Single image link ad, `link_data` fields: `link` (destination URL, "must match the CTA link URL"), `message` (main body text), `name` (overrides the link title, i.e. the headline), `description` (overrides the link description; not used for Instagram), `caption` (display URL under the title; not used for Instagram), `image_hash` or `picture` (one, not both), `call_to_action` (optional; Instagram shows a default `LEARN_MORE` if omitted). No field is flagged universally required; `link`, `message` and `child_attachments` are stated as required for carousel ads. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/)
- Documented single-image example: `object_story_spec={"page_id":"<PAGE_ID>","link_data":{"image_hash":"<IMAGE_HASH>","link":"<URL>","message":"try it out","call_to_action":{"type":"SIGN_UP","value":{"link":"<URL>"}}}}`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives)
- Single video ad, `video_data` fields: `video_id`, `image_url` or `image_hash` (thumbnail), `title` (headline of the video), `message` (main body), `link_description` (requires a call to action), `call_to_action` ("An optional call to action" on this page). No field flagged required. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-video-data/)
- Stricter Instagram rule for video: "If you use `video_data`, the `call_to_action` is required" for link-click and conversion ads, and `video_data` needs a thumbnail (`image_hash` or `image_url`). — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/data-cta-requirements)
- `call_to_action`: `type` is flagged `[required]` inside the object; `value.link` carries the destination. Enum includes LEARN_MORE, SHOP_NOW, SIGN_UP, SUBSCRIBE, DOWNLOAD, BOOK_NOW, BOOK_TRAVEL, CONTACT_US, GET_QUOTE, GET_OFFER, APPLY_NOW, BUY_NOW, ORDER_NOW, DONATE_NOW, WATCH_MORE, SEE_MENU, INSTALL_MOBILE_APP, USE_MOBILE_APP, NO_BUTTON and many more; "Not all types can be used for all ads. Check Ads Product Guide". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives)
- `instagram_user_id`: **CONDITIONAL** in practice; set on `object_story_spec` (or top level) to choose the Instagram identity, together with the matching `page_id`. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account)
- Defaults that are ON unless opted out: multi-advertiser ads (`contextual_multi_ads.enroll_status`: "must be provided with either an `OPT_IN` or `OPT_OUT` value"; ads that omit it are opted in); Advantage+ creative `adapt_to_placement` ("Default is opt-in"); from v27.0 `product_extensions` may be enabled automatically on high-confidence catalog matches unless `degrees_of_freedom_spec.creative_features_spec.product_extensions.enroll_status=OPT_OUT`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/multi-advertiser-ads), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- Other OPTIONAL creative parameters: `url_tags`, `degrees_of_freedom_spec`, `asset_feed_spec`, `image_crops`, `platform_customizations`, `authorization_category`, `execution_options`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives)
- Multiple text or media variants in one ad use `asset_feed_spec`: `ad_formats` REQUIRED, `link_urls` REQUIRED, `images` required for `SINGLE_IMAGE`, `videos` required for `SINGLE_VIDEO`, `call_to_action_types` "Required for all objectives, except `OUTCOME_AWARENESS`", `bodies` / `titles` / `descriptions` optional. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/asset-feed-spec/options)
- De-duplication: if the creative is not unique, or the `object_story_id` is already in use, the API returns the existing creative ID. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative)

**Step 5. Ad: `POST /act_{AD_ACCOUNT_ID}/ads`**

- `name`: **REQUIRED** (flagged). `creative`: **REQUIRED** (flagged), as `{"creative_id":"<ID>"}` or an inline creative spec. `adset_id`: "required on creation" unless `adset_spec` is used. `status`: listed as required in the guide; `ACTIVE` or `PAUSED` only. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/basic-ad-creation/create-an-ad)
- `conversion_domain`: **CONDITIONAL**, "Required to create or update an ad in a campaign that shares data with a pixel"; first and second level domain only. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads)
- `tracking_specs`: OPTIONAL in the table, but "Tracking pixels are not applied by default, and you must specify it explicitly when your objective is CONVERSIONS" (legacy objective wording); format `[{"action.type":"offsite_conversion","fb_pixel":<PIXEL_ID>}]`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/tracking-specs)
- OPTIONAL: `ad_schedule_start_time` / `ad_schedule_end_time` (sales and app promotion only), `adlabels`, `execution_options` {validate_only, synchronous_ad_review, include_recommendations}. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads)
- v26.0 change: `applink_treatment=web_only` is deprecated for Web and App campaigns. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version26.0)

**How the required set changes by objective**

- Conversions to a website (`OUTCOME_SALES`): ad set `optimization_goal=OFFSITE_CONVERSIONS` (or `VALUE`), `promoted_object={pixel_id, custom_event_type}`; ad `conversion_domain`; pixel tracking spec. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group)
- Awareness (`OUTCOME_AWARENESS`): goals `REACH`, `IMPRESSIONS`, `AD_RECALL_LIFT` (video: `THRUPLAY`); `promoted_object={page_id}`; no destination URL or CTA is required by the mapping (`call_to_action_types` is not required for this objective in asset feeds). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/asset-feed-spec/options)
- Lead generation with instant forms (`OUTCOME_LEADS`): ad set `optimization_goal=LEAD_GENERATION` or `QUALITY_LEAD`, `destination_type=ON_AD`, `promoted_object` = the Page ID, `billing_event=IMPRESSIONS`; an extra call `POST /{PAGE_ID}/leadgen_forms` (`name`, `questions`, Page token); creative `link_data.call_to_action={type, value:{lead_gen_form_id}}` with type one of APPLY_NOW, DOWNLOAD, GET_QUOTE, LEARN_MORE, SIGN_UP, SUBSCRIBE, and `link` "can only be `https://fb.me/`". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create)
- Lead generation on a website (`OUTCOME_LEADS` + `OFFSITE_CONVERSIONS`): `promoted_object={pixel_id, custom_event_type}` with a lead-type event (Lead, CompleteRegistration, Contact, Schedule, SubmitApplication, Subscribe, StartTrial, FindLocation). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- App installs (`OUTCOME_APP_PROMOTION`): ad set `promoted_object={application_id, object_store_url}` "must be set"; mobile targeting must use `user_os` and `device_platforms=["mobile"]`; creative CTA `type` such as `INSTALL_MOBILE_APP` with `value.link` = the app store URL (and `link_data.link` = the same store URL); iOS 14+ campaigns also need the campaign-level `promoted_object`. Low-frequency-action minimum budget applies (40 USD/day illustrative). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/mobile-app-ads) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns)
- Lead form option new in v27.0: `phone_otp_verification_type` {NOT_ENABLED, OTP_REQUIRED, OTP_OPTIONAL} on `POST /{page-id}/leadgen_forms`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)

### Inferences

- Minimum payload set for the canonical traffic case, assembled from the rules above: campaign {`name`, `objective=OUTCOME_TRAFFIC`, `status=PAUSED`, `special_ad_categories=[]`}; ad set {`name`, `campaign_id`, `daily_budget`, `billing_event=IMPRESSIONS`, `optimization_goal=LINK_CLICKS` or `LANDING_PAGE_VIEWS`, `bid_strategy=LOWEST_COST_WITHOUT_CAP`, `start_time`, `end_time`, `targeting={geo_locations:{countries:[..]}, age_min, age_max, genders, flexible_spec:[{interests:[{id}]}], targeting_automation:{advantage_audience:0}}`, `status`, plus `dsa_beneficiary`/`dsa_payor` for EU}; image via `/adimages`; creative {`name`, `object_story_spec:{page_id, instagram_user_id, link_data:{link, message, name, description, image_hash, call_to_action:{type, value:{link}}}}`}; ad {`name`, `adset_id`, `creative:{creative_id}`, `status`}.
- Send `bid_strategy=LOWEST_COST_WITHOUT_CAP` explicitly: the campaign reference describes `LOWEST_COST_WITH_BID_CAP` as the default when none is specified, which would then demand a `bid_amount`.
- Because the form promises hard age, gender and interest targeting, `advantage_audience` should be sent as `0`; with `1` the age limits become suggestions and `age_max` is forced to 65.
- Create everything as `PAUSED`, then flip the campaign, ad set and ad to `ACTIVE` as the "publish" action; this avoids half-created live objects if a later step fails.
- To keep the user's creative exactly as entered, the portal should decide deliberately on `contextual_multi_ads` and the Advantage+ creative features rather than rely on defaults that Meta turns on.

### Gaps

- The reference tables do not flag `objective`, `status`, `campaign_id`, `billing_event`, `optimization_goal`, `targeting`, `adset_id` or `object_story_spec` as required even though guides and prose treat them as mandatory; the exact server-side behaviour when each is omitted was not tested.
- Whether `is_adset_budget_sharing_enabled` must be sent when budgets are at ad set level (it appears in the reference example) is not stated in the pages read.
- Default `start_time` when omitted, and the minimum allowed gap between `start_time` and `end_time` beyond the 24-hour rule for daily budgets, were not captured.
- Whether `destination_type=WEBSITE` must be sent explicitly for website traffic/sales ad sets is not stated.
- The get-started campaign guide's example still uses the legacy `objective=LINK_CLICKS`; the reference says legacy objectives are deprecated since v17.0. Whether v27.0 rejects legacy values outright is confirmed only by a third-party claim in the earlier notes, not by a Meta page read here.
- The per-objective list of allowed call-to-action types is only referenced as "Check Ads Product Guide"; no API table was found.
- Whether a BISU token can perform every step (notably video upload) is unresolved; see the connection section.
- The `tracking_specs` requirement text uses the legacy `CONVERSIONS` objective name; whether `OUTCOME_SALES` ad sets with a pixel `promoted_object` still need explicit tracking specs is not confirmed (the promoted-object page says conversion specs are inferred automatically).

## Creative constraints the form must validate

### Takeaway

The API enforces few hard text limits (Instagram caption 2,200 characters, creative name 100 characters, URL 1,000 characters); the practical limits are Meta Ads Guide recommendations per placement (primary text about 125 characters, headline 27-40 characters, 4:5 or 9:16 media at 1440 px wide) and should be implemented as warnings, with only file type, minimum size and aspect ratio as hard checks.

### Cited Findings

**Text**

- Instagram: `message` in `link_data`, `description` in `video_data` and `caption` in `photo_data` "cannot be longer than 2200 characters"; maximum 30 hashtags; links in the text are not clickable; other title/caption fields are used only by Facebook; Stories do not show message or title. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/data-cta-requirements)
- An over-length caption makes an Instagram-only ad fail; in a mixed-placement ad the ad is created but not delivered on Instagram. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/media-requirements)
- Creative `name` (library name): 100 characters. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative)
- Legacy limits table on the creative reference: title maximum 25 characters "recommended", body maximum 90 characters "recommended", URL maximum 1,000 characters, word maximum 30 characters; text cannot start with punctuation, no consecutive punctuation except "...", and a set of disallowed special characters. (legacy table) — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative)
- Carousel card `name` is truncated at about 35 characters and `description` at about 30. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative)
- Ads Guide, Facebook Feed image (traffic): primary text 50-150 characters, headline 27 characters. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic)
- Ads Guide, Instagram Feed image (traffic): primary text 125 characters, headline 40 characters, maximum 30 hashtags. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/instagram-feed/traffic)
- Ads Guide, Instagram Stories image: primary text 125 characters. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/instagram-story/traffic)

**Call to action and links**

- With `link_data` and no `call_to_action`, Instagram shows a default `LEARN_MORE` using `link`; an explicit CTA `link` must equal `link_data.link`; `caption` is the display URL. Story placements do not support the Donate, Donate Now, Save, Call Now and Get Directions CTAs. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/data-cta-requirements)
- `link_data.link` "must match the CTA link URL". (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/)

**Images**

- Upload: creative `image_file` "Not to exceed 8MB"; filename must include the extension. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives)
- Instagram stream: 1:1 recommended, 1.91:1 to 4:5 supported, minimum width 600 px; Stories recommend 9:16 with minimum width 600 px; crop keys `90x160`, `100x100`, `191x100`. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/media-requirements)
- Ads Guide, Facebook Feed image: JPG or PNG; ratio 4:5; resolution 1440 x 1800 px; maximum file size 30 MB; minimum width 600 px; minimum height 750 px at 4:5; aspect ratio tolerance 3%. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic)
- Ads Guide, Instagram Feed image: JPG or PNG; ratio 4:5; 1440 x 1800 px; 30 MB; minimum width 500 px; tolerance 1%. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/instagram-feed/traffic)
- Ads Guide, Instagram Stories image: JPG or PNG; 9:16; 1440 x 2560 px; 30 MB; minimum width 500 px; tolerance 1%; keep about 14% of the top, 35% of the bottom and 6% of each side free of text and logos. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/image/instagram-story/traffic)
- `use_flexible_image_aspect_ratio` defaults to true for single image ads without a crop spec. (via summariser) — [Source](https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data/)

**Video**

- Upload guide specs: MP4 recommended; aspect ratio 16:9 to 9:16; up to 10 GB recommended; minimum width 1200 px, 1280 x 720 recommended; 24-60 fps; H.264/H.265 (VP9, AV1 supported); AAC audio 128 kbps or more, stereo, 48 kHz. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/videoads/fbvideoads)
- Instagram media requirements: `video_data` needs a thumbnail with the same aspect ratio as the video and width of at least 600 px; file at most 2.3 GB; stream video length 3-60 seconds (looks dated); videos cannot be cropped; check `is_instagram_eligible` on the video. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/media-requirements)
- Ads Guide, Facebook Feed video: MP4, MOV or GIF; ratio 4:5; 1440 x 1800 px; duration 1 second to 241 minutes; maximum 4 GB; minimum 120 x 120 px; primary text 50-150 characters; headline 27 characters. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/video/facebook-feed/traffic)
- Ads Guide, Instagram Reels video: MP4 or MOV; 9:16; 1440 x 2560 px; duration up to 15 minutes; maximum 4 GB; minimum width 250 px under 30 seconds and 500 px at 30 seconds or longer; primary text 44 characters as returned by the fetch; safe zones 14% top, 35% bottom, 6% sides. (via summariser) — [Source](https://www.facebook.com/business/ads-guide/update/video/instagram-reels/traffic)
- Video `title` on upload must be under 255 characters. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/advideos)
- Video in Instagram search results is restricted (error code 100, subcode 5234001). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/placement-targeting)

**Preview**

- `GET /act_{id}/generatepreviews?creative=<spec>&ad_format=<AD_FORMAT>` (`creative` is flagged required; `ad_format` enum includes `DESKTOP_FEED_STANDARD`, `INSTAGRAM_STANDARD`, `INSTAGRAM_STORY`, `INSTAGRAM_REELS`, `FACEBOOK_REELS_MOBILE`, `FACEBOOK_STORY_MOBILE`) returns an iframe valid for 24 hours. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/generatepreviews) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative)

### Inferences

- Practical form rules for one creative that runs on automatic placements: primary text warn above 125 characters and block above 2,200; headline warn above 27 (Facebook) / 40 (Instagram); image JPG/PNG, at least 600 px wide, ratio between 1.91:1 and 4:5 for feeds, with an optional 9:16 variant; video MP4/MOV with a thumbnail of the same ratio.
- Use the 8 MB figure as the safe ceiling for direct image upload through the creative endpoint and treat the Ads Guide's 30 MB as the Ads Manager limit; for videos treat 4 GB as the safe ceiling.
- Showing Meta's own `generatepreviews` iframes for two or three formats is the most reliable way to let the user see truncation instead of re-implementing truncation rules.

### Gaps

- Conflicts between sources: image size 8 MB (creative reference `image_file`) vs 30 MB (Ads Guide); video size "up to 10 GB recommended" (upload guide) vs 4 GB (Ads Guide) vs 2.3 GB (Instagram media requirements); Instagram video length 3-60 seconds (Instagram media requirements, apparently outdated) vs up to 15 minutes for Reels (Ads Guide). Hard limits enforced by v27.0 were not tested.
- The Ads Guide pages were read through a summariser; the Reels primary-text value (44 characters) and the absence of a "description" length should be re-checked on the live page.
- Hard API maximum lengths for `link_data.name` (headline) and `link_data.description` are not stated in any page read; only recommendations exist.
- Minimum image pixel dimensions enforced by `/adimages` at upload time are not stated in the pages read.
- Facebook Stories/Reels, Messenger, Audience Network and Threads placement specs were not fetched.

## Targeting inputs

### Takeaway

Countries go in as ISO codes; regions, cities, interests and locales need IDs obtained from the Targeting Search endpoints; age is 13/18-65, gender is `[1]` or `[2]`; interests go in `flexible_spec`; audience size comes from `/reachestimate` and expected results from `/delivery_estimate`.

### Cited Findings

- `geo_locations.countries`: array of ISO country codes; also `regions` [{key}] (limit 200), `cities` [{key, radius, distance_unit}] (limit 250; radius 10-50 miles or 17-80 km), `zips` [{key}] (limit 50,000), `custom_locations`, `geo_markets`, `country_groups`, `location_types` (only `["home","recent"]`), and `excluded_geo_locations`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/basic-targeting)
- At least one country (or a custom audience) is REQUIRED in `targeting`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- `age_min`: default 18, must be 13 or higher; `age_max`: at most 65 (65 means 65+); `genders`: `[1]` male, `[2]` female, omit for all. All OPTIONAL. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/basic-targeting)
- With Advantage+ audience on, `age_min` can only be 18-25 and `age_max` is fixed at 65; tighter ages go in `age_range` as a suggestion. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-audience)
- Interests: `interests` [{id, name?}] directly or inside `flexible_spec` (an array of objects; objects are ANDed, limit 25; items inside an object are ORed, limit 1,000; keys include `interests`, `behaviors`, `custom_audiences`, education/work/life-event fields). OPTIONAL. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/flexible-targeting) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/detailed-targeting)
- Custom audiences: `custom_audiences` and `excluded_custom_audiences` as `[{"id": <ID>}]`, up to 500 each; list with `GET /act_{id}/customaudiences`. OPTIONAL. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/advanced-targeting) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/customaudiences)
- Locales: `locales` array of IDs (limit 50) from `type=adlocale`. OPTIONAL. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/advanced-targeting)
- Expansion switches: Advantage detailed targeting is off by default (`targeting_optimization`: `expansion_all` / `none`); Advantage custom audience is on by default for supported objectives (`targeting_relaxation_types.custom_audience`: 1 / 0). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-detailed-targeting) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-custom-audience)
- Lookalike expansion cannot be disabled for conversion-, value- and app-event-optimised ad sets. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- Placements (all OPTIONAL, default all): `publisher_platforms` {facebook, instagram, threads, messenger, audience_network}, `facebook_positions` {feed, right_hand_column, marketplace, video_feeds, story, search, instream_video, facebook_reels, profile_feed, ...}, `instagram_positions` {stream, story, explore, explore_home, reels, profile_feed, ig_search, profile_reels}, `device_platforms` {mobile, desktop}. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/placement-targeting)
- Targeting Search: `GET https://graph.facebook.com/v27.0/search?type=adgeolocation&location_types=["country"|"region"|"city"|"zip"|"geo_market"]&q=<text>` (optional `country_code` filter; results carry `key`, `name`, `supports_region`, `supports_city`); `type=adinterest&q=` (returns `id`, `name`, `path`, audience size); `type=adinterestsuggestion&interest_list=[...]`; `type=adinterestvalid`; `type=adTargetingCategory&class=interests|behaviors`; `type=adlocale`; `type=targetingoptionstatus&targeting_option_list=[ids]`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search)
- Account-scoped Detailed Targeting API: `GET /act_{id}/targetingsearch?q=`, `/targetingsuggestions?targeting_list=[{type,id}]`, `/targetingbrowse`, `/targetingvalidation`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/detailed-targeting)
- Audience size: `GET /act_{id}/reachestimate?targeting_spec={...}` (`targeting_spec` flagged required, "`countries` is required"; optional `object_store_url` for app campaigns) returns `users_lower_bound` and `users_upper_bound`; returns -1 for some custom-audience cases. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/reachestimate)
- Result forecast: `GET /act_{id}/delivery_estimate` with `targeting_spec` (required), `optimization_goal`, `promoted_object`; also `GET /{adset-id}/delivery_estimate`. v26.0 removed `daily_outcomes_curve`, `budget_guardrail` and `estimate_dau`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/delivery_estimate) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version26.0)
- With Advantage detailed targeting on, API reach estimates include the expanded audience and may differ from Ads Manager. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-detailed-targeting)
- Special ad categories restrict targeting: age options are "generally fixed to include ages 18 through 65+" for housing, employment and financial products; "Specific gender cannot be chosen"; "Location exclusion is not supported" and selected locations must cover at least a 15 mile / 25 km radius (US, Canada) or 15 km (Europe). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category)
- v26.0: Instagram Explore feed placement removed as an explicit placement; campaigns in housing/employment/financial categories must set `advantage_audience` explicitly. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version26.0)

### Inferences

- A cross-platform form can store countries as ISO codes and map directly, but interests must be stored as Meta IDs chosen through a live type-ahead against `type=adinterest` (or `/act_{id}/targetingsearch`); free-text interests cannot be submitted.
- Interest IDs get deprecated, so re-validate saved interests with `type=targetingoptionstatus` or `/targetingvalidation` just before publishing a saved draft.
- Show the reach range from `/reachestimate` next to the targeting controls; it uses the same `targeting_spec` object the ad set will receive.

### Gaps

- Conflict: the placement reference says "If provided, `publisher_platforms` must include `facebook`", while the Instagram guides create Instagram-only ad sets with `publisher_platforms=["instagram"]`. The Instagram-only form is used in v27.0-dated guides, so the placement-reference sentence is probably stale, but this was not tested.
- Minimum audience size rules for publishing were not found.
- The exact response fields of `/delivery_estimate` after the v26.0 removals were not captured.
- Age targeting below 18 and regional restrictions (for example EU youth limits) were only seen as a brief note, not as a full rule table.

## Validation before publish

### Takeaway

Every create and update call accepts `execution_options=["validate_only"]`, which runs Meta's validation rules without creating anything and returns either `{"success": true}` or the normal error object; the error object names the offending field in `error_data.blame_field_specs` and carries user-displayable text.

### Cited Findings

- `execution_options` on campaign, ad set, creative and ad create/update: `validate_only` "the API call will not perform the mutation but will run through the validation rules against values of each field"; `include_recommendations` adds recommendations to the response. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- On ads, `synchronous_ad_review` may be added but "should not be used alone" (it must be combined with `validate_only`); it runs integrity checks such as language and image text, and does not represent the final review decision. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads)
- Error format example: `{"error":{"message":"Invalid parameter","type":"FacebookApiException","code":100,"error_data":"{\"blame_field_specs\":[[\"dsa_payor\"]]}","error_subcode":3858079,"is_transient":false,"error_user_title":"...","error_user_msg":"...","fbtrace_id":"..."}}`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- Common codes: 100 invalid parameter, 190 invalid access token, 200 permission error, 613 and 80004 rate limits, 2635 deprecated API version, 368 blocked for policy, 1487033 end date must be in the future, 1815946 radius with multiple locations. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference)
- Missing explicit Advantage+ audience flag returns an error until `advantage_audience` is set. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-audience)
- Targeting can be validated separately with `GET /act_{id}/targetingvalidation` and `type=adinterestvalid`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/detailed-targeting) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search)
- Post-creation validation is asynchronous: objects can enter `IN_PROCESS` and then `WITH_ISSUES` with `issues_info` (`level`, `error_code`, `error_summary`, `error_message`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/using-the-api/post-processing)

### Inferences

- `validate_only` cannot validate the whole chain in one go, because the ad set needs a real `campaign_id` and the ad needs a real `adset_id` and creative. A workable pre-flight is: validate the campaign, then create campaign and ad set as `PAUSED`, validate creative and ad, and delete or archive on failure. Alternatively validate the ad with inline `adset_spec` / creative spec; that path is documented only as parameters and was not tested.
- Map `error_data.blame_field_specs` back to the portal's form field and show `error_user_title` / `error_user_msg` to the user; log `fbtrace_id` for support.
- Local validation should cover the documented conditional rules first (budget above minimum, `end_time` in the future, EU DSA fields, explicit `advantage_audience`, CTA link equals destination link) to avoid round trips.

### Gaps

- No page states whether `validate_only` checks budget minimums, payment status, or policy; its coverage is described only as "the validation rules".
- No complete catalogue of error subcodes exists in the pages read; only examples were collected.
- Whether `validate_only` requests count against rate limits like normal writes was not confirmed.

## Publishing and status

### Takeaway

Objects are created `PAUSED` or `ACTIVE`; a new or edited ad goes through `PENDING_REVIEW` and then returns to its configured state or becomes `DISAPPROVED`. Read `effective_status` (plus `ad_review_feedback` and `issues_info`) to detect the outcome, either by polling or by subscribing to the `ad_account` webhook, which only tells you that something changed and still requires a read.

### Cited Findings

- `status` / `configured_status` values: ACTIVE, PAUSED, DELETED, ARCHIVED; only ACTIVE and PAUSED can be set at creation. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- Ad `effective_status` values: ACTIVE, PAUSED, DELETED, PENDING_REVIEW, DISAPPROVED, PREAPPROVED, PENDING_BILLING_INFO, CAMPAIGN_PAUSED, ARCHIVED, ADSET_PAUSED, IN_PROCESS, WITH_ISSUES. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- Ad set `effective_status` values: ACTIVE, PAUSED, DELETED, CAMPAIGN_PAUSED, ARCHIVED, IN_PROCESS, WITH_ISSUES. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- "New ads are in pending state and do not run until Facebook approves or rejects them"; the lead ads guide: the status "will be `PENDING_REVIEW`. Once approved, the status will be `ACTIVE`". — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/create)
- A paused parent shows on children as `CAMPAIGN_PAUSED` / `ADSET_PAUSED`; an ad only delivers when campaign, ad set and ad are all active. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status)
- Rejection details: ad fields `ad_review_feedback`, `issues_info`, `failed_delivery_checks`, `recommendations`; also `preview_shareable_link`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- Post-processing: after create or edit an object may be `IN_PROCESS`; failure gives `WITH_ISSUES` with `issues_info`; creatives expose their own `status`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/using-the-api/post-processing)
- Publishing = setting `status=ACTIVE` with `POST /{object_id}`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/manage-campaigns)
- Webhooks: object `ad_account`; subscribe once per app with `POST /<APP_ID>/subscriptions` (`object=ad_account`, `callback_url`, `fields`, `verify_token`, app access token) and once per ad account with `POST /act_<ID>/subscribed_apps` (ad-account admin token). The callback must echo `hub.challenge`; payloads are signed with `X-Hub-Signature-256`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/setup/get-started)
- Available webhook fields: `effective_status`, `in_process_ad_objects`, `with_issues_ad_objects`, `subscriptions`, `creative_fatigue`, `ad_recommendations`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/ads-webhooks-overview)
- The `effective_status` payload carries `object_id`, `object_type` (campaign, adset, ad) and `changed_fields`, not the new value; the app must then call `GET /<OBJECT_ID>?fields=effective_status,configured_status,...`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/effective-status)
- The `with_issues_ad_objects` payload carries `id`, `level` (CAMPAIGN, AD_SET, AD, CREATIVE), `error_code`, `error_summary`, `error_message`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/with-issues-ad-objects)
- Webhook connections are removed when the ad account is closed or disabled and must be re-created; `DELETE /act_<ID>/subscribed_apps` unsubscribes. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/setup/get-started)
- Resubmitting after disapproval: `POST /<AD_ID>` with a new `creative={"creative_id":...}` and `status=ACTIVE`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/effective-status)
- Archiving and deleting: archive limit 100,000 objects per type per account; deleted objects remain readable by ID; Meta suggests deleting ads 28 days after last delivery. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status)

### Inferences

- Portal status mapping: `PENDING_REVIEW` / `IN_PROCESS` = "In review", `ACTIVE` = "Live", `DISAPPROVED` / `WITH_ISSUES` = "Rejected / needs attention" (show `ad_review_feedback` or `issues_info`), `PENDING_BILLING_INFO` = "Payment method needed", `CAMPAIGN_PAUSED` / `ADSET_PAUSED` / `PAUSED` = "Paused".
- Subscribe to `effective_status` and `with_issues_ad_objects` for every connected account at onboarding, and keep a low-frequency poll as a fallback because subscriptions are dropped when an account is disabled.

### Gaps

- Field name inconsistency: the ad reference names the rejection field `ad_review_feedback`, while the webhook guides poll with `review_feedback`. Which name is accepted on v27.0 reads was not tested.
- Typical review duration is not stated in the pages read.
- The full structure of `ad_review_feedback` (per-placement or global reasons) was not captured.
- The campaign-level `effective_status` enum was not separately captured; the ad-level and ad set-level lists are recorded.

## Editing after publish

### Takeaway

Updates are `POST /{object_id}` with only the changed fields; names, status, budget, schedule, bid and targeting are editable in place, but the ad's ad set, an ad set's `promoted_object` (mostly) and a creative's content are fixed, so changing the creative means creating a new creative and pointing the ad at it, which sends the ad back to review.

### Cited Findings

- Update endpoints: `POST /{campaign_id}`, `POST /{ad_set_id}`, `POST /{ad_id}`, `POST /{ad_creative_id}`; the manage guide says a campaign update can "change various settings, including the campaign's objective, budget, and targeting attributes", and shows `status=ACTIVE`, `PAUSED` and `ARCHIVED` updates (an archived campaign can be restored by setting `ACTIVE`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/manage-campaigns)
- Ad: "only fields used at creation can be updated"; `adset_id` cannot be changed; archived ads can only change `name` and move to deleted. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/adgroup)
- Ad set: lowering a budget requires the new value to be at least 10% above what has already been spent; archived ad sets can only change `name` and status; deleted ones only `name`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- `promoted_object` is "immutable in most cases"; exceptions: adding `application_id` or `product_catalog_id`, and changing `pixel_id`, `pixel_rule` or `custom_event_type` on conversion-optimised ad sets. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-promoted-object)
- Campaign: switching between campaign budget and ad set budgets needs `adset_budgets`; a campaign with more than 70 ad sets on campaign budget cannot change bid strategy or turn the campaign budget off. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/guides/advantage-campaign-budget)
- Creative: the update example only changes `name`; asset-feed creatives are edited by "provid[ing] another creative with the new `asset_feed_spec`", and ad formats cannot be changed. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/asset-feed-spec)
- Replacing the creative on an ad: `POST /<AD_ID>` with `creative={"creative_id":"<NEW_ID>"}`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ads-webhooks/effective-status)
- Edits trigger post-processing (`IN_PROCESS`) and can end in `WITH_ISSUES`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/using-the-api/post-processing)
- The explicit `advantage_audience` requirement applies on creation, not on update. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-expansion/advantage-audience)
- Learning state is readable on the ad set as `learning_stage_info`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign)
- Dynamic creative ads cannot be deleted or archived individually; delete or archive the parent ad set. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/asset-feed-spec/dynamic-creative)
- Idempotency keys are ignored on update requests. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/idempotent-requests)

### Inferences

- Portal edit model: (a) in-place edits for name, status, daily budget, start/end time, bid and targeting through the ad set; (b) "edit creative" implemented as create new creative, then update the ad's `creative`, then expect `PENDING_REVIEW`; (c) changes of objective, conversion location or (for non-conversion ad sets) promoted object implemented as a new campaign or ad set.
- Budget edits must respect the limits in the earlier notes (4 budget changes per hour per ad set, one edit per object every 30 seconds), so the UI should debounce saves.

### Gaps

- Meta's list of "significant edits" that reset the learning phase could not be fetched (the Business Help Centre article returned only its title), so which edits reset learning is not documented here.
- The manage guide states that a campaign's objective can be changed by update, but no reference page confirms which objective changes are accepted once ad sets exist; treat objective as fixed until tested.
- Which specific edits send an ad back to `PENDING_REVIEW` (for example targeting-only changes) is not stated in the pages read.
- The parameter table for `POST /{ad_creative_id}` was empty in the extracted reference, so the exact list of updatable creative fields is unconfirmed.

## Tracking: Insights endpoint, metrics, levels, dates, breakdowns, attribution, freshness

### Takeaway

One endpoint family serves all reporting: `GET /{act_id|campaign_id|adset_id|ad_id}/insights` with `fields`, `level`, `date_preset` or `time_range`, `time_increment` and `breakdowns`. Defaults are last 30 days, impressions and spend only, and an attribution window of 7-day click plus 1-day view; data refreshes about every 15 minutes and is reported in the ad account's time zone.

### Cited Findings

- Edges: `/act_{id}/insights`, `/{campaign-id}/insights`, `/{ad-set-id}/insights`, `/{ad-id}/insights`; permission `ads_read`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights)
- Parameters and defaults: `fields` (default `impressions` and `spend`); `level` {ad, adset, campaign, account}; `date_preset` default `last_30d`; `time_range={"since":"YYYY-MM-DD","until":"YYYY-MM-DD"}`; `time_increment` default `all_days` (integer 1-90 or `monthly`); `filtering`, `sort`, `summary`, `limit`. — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- `date_preset` values: today, yesterday, this_month, last_month, this_quarter, maximum, data_maximum, last_3d, last_7d, last_14d, last_28d, last_30d, last_90d, last_week_mon_sun, last_week_sun_sat, last_quarter, last_year, this_week_mon_today, this_week_sun_today, this_year; `maximum` covers 37 months. — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- Core fields: `impressions`, `reach`, `frequency`, `clicks`, `spend`, `ctr`, `cpc`, `cpm`, `cpp`, `inline_link_clicks`, `inline_link_click_ctr`, `cost_per_inline_link_click`, `outbound_clicks`, `actions`, `action_values`, `conversions`, `conversion_values`, `cost_per_action_type`, `cost_per_conversion`, `purchase_roas`, `website_purchase_roas`, `results`, `cost_per_result`, `video_play_actions`, `video_p100_watched_actions`, `attribution_setting`, `objective`, `optimization_goal`, `account_currency`, `date_start`, `date_stop`, `campaign_id`, `adset_id`, `ad_id`. — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- `reach` and `spend` are estimated metrics; `inline_link_clicks` uses a fixed 1-day-click attribution. — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- Attribution: `action_attribution_windows` default value `default`, which "means [\"7d_click\",\"1d_view\"]"; `use_account_attribution_setting` (default false) and `use_unified_attribution_setting` switch to the account or ad-set setting. — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- Conversions are returned inside `actions` keyed by `action_type` (`action_breakdowns` default `["action_type"]`). — [Source](https://developers.facebook.com/documentation/ads-commerce/graph-api/reference/adgroup/insights)
- Breakdowns: `age`, `gender`, `country`, `region`, `dma`, `publisher_platform`, `platform_position`, `device_platform`, `impression_device`, hourly breakdowns by advertiser or audience time zone, and asset breakdowns (`image_asset`, `video_asset`, `title_asset`, `body_asset`, `call_to_action_asset`, `link_url_asset`). — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns)
- Since August 6, 2026 the `impression_device` and `frequency_value` breakdowns "may be unavailable for some ad accounts" in synchronous requests; an asynchronous report or an opt-in in Ads Manager is the stated alternative. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns)
- Freshness: "Insights refresh every 15 minutes and do not change after 28 days of being reported"; metrics may keep updating for a couple of days after an ad has finished; data is in the ad account's time zone. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices)
- Large reports: `POST /<AD_OBJECT>/insights` returns `report_run_id` (expires after 30 days); poll until `async_status` is "Job Completed" and `async_percent_completion` is 100; then `GET /<REPORT_RUN_ID>/insights`. Too much data in one synchronous call gives error 100 subcode 1487534. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices)
- Reach with breakdowns older than 13 months is not returned in synchronous queries. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices)
- URL parameters for site analytics: creative `url_tags`. — [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/url-tags-for-tracking)

### Inferences

- A cross-platform metrics table can be filled with one call per connected account: `GET /act_{id}/insights?level=campaign&fields=campaign_id,impressions,reach,clicks,inline_link_clicks,spend,ctr,cpc,cpm,actions,action_values,purchase_roas&time_range=...&time_increment=1`, then store `account_currency` and the account time zone alongside.
- "Conversions" for the portal should be derived from the `actions` entry whose `action_type` matches the ad set's `custom_event_type`, or from `results`, and labelled with the attribution setting returned in `attribution_setting`.
- Poll no more often than every 15 minutes and re-pull the trailing 28 days daily, because values can change during that period.
- Per the earlier notes, `7d_view` and `28d_view` windows return no data since January 12, 2026, so only `1d_click`, `7d_click`, `28d_click`(if still offered) and `1d_view` style windows should be exposed; the precise current enum was not re-read here.

### Gaps

- The complete current `action_attribution_windows` enum for v27.0 was not captured in these notes.
- The mapping between `custom_event_type` values and `action_type` strings (for example `offsite_conversion.fb_pixel_purchase`) was not captured.
- Whether `results` / `cost_per_result` are available at every level and for every objective was not verified.
- Instagram-vs-Facebook split requires the `publisher_platform` breakdown; limits on combining it with other breakdowns were not captured in detail.

## Discovering required fields and allowed values dynamically

### Takeaway

Meta has no single "describe required fields for this objective" endpoint in the pages read; the portal must hard-code the objective-to-goal-to-promoted-object mapping from the docs and use a set of narrower lookup and validation endpoints for values that vary by account.

### Cited Findings

- The authoritative mapping of objective to `destination_type`, `optimization_goal` and `promoted_object` is a documentation table (ODAX mapping), not an API. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group)
- Dry-run validation of any payload: `execution_options=["validate_only"]`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets)
- Account-specific minimum budgets: `GET /act_{id}/minimum_budgets` and the `min_daily_budget` account field. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/minimum_budgets)
- Account capabilities and limits: `capabilities`, `user_tasks`, `GET /act_{id}/ads_volume`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account)
- Targeting values and their validity: `search?type=adgeolocation|adinterest|adlocale|adTargetingCategory|targetingoptionstatus`, `/act_{id}/targetingsearch`, `/targetingbrowse`, `/targetingvalidation`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/detailed-targeting)
- DSA suggestions for EU ad sets: `GET /act_{id}/dsa_recommendations`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/dsa_recommendations)
- Creative checks: read back `degrees_of_freedom_spec.creative_features_spec` to see which Advantage+ features were actually applied (ineligible opt-ins are silently removed); `is_instagram_eligible` on videos; `GET /act_{id}/generatepreviews` to render a spec; `GET /{ad-account-id}/product_extensions/catalog_suggestions_preview` to see the product set Meta may attach. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started), [Source](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/media-requirements), [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0)
- Effective placements after creation: `effective_*` placement fields on the ad set. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/placement-targeting)
- Advantage+ state of a campaign: `GET /{CAMPAIGN_ID}?fields=advantage_state_info`. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns)
- Change tracking: versioned changelogs (v27.0 on November 4, 2026; v26.0 on July 29, 2026) and the out-of-cycle changes page list behaviour changes that alter defaults between versions. — [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version27.0) and [Source](https://developers.facebook.com/documentation/ads-commerce/marketing-api/out-of-cycle-changes/occ-2026)
- Machine-readable documentation index for keeping a schema up to date: `https://developers.facebook.com/documentation/ads-commerce/llms.txt` (each documentation page is also served as markdown by appending `.md`). — [Source](https://developers.facebook.com/documentation/ads-commerce/llms.txt)

### Inferences

- Build the form schema as static configuration per objective (allowed goals, required promoted object, required creative parts), versioned by API version, and refresh it by diffing the changelog pages on each Meta release (roughly three per year in 2026: February, July, November).
- Use `validate_only` as the runtime safety net for anything the static schema misses, and surface `error_user_msg` directly.

### Gaps

- Whether the Graph API `metadata=1` introspection parameter still returns field lists for Marketing API nodes in v27.0 was not checked.
- No API was found that returns the allowed call-to-action types per objective and placement.
- No API was found that returns the allowed `optimization_goal` values for a given campaign; `validate_only` is the only documented runtime check.
- The official Meta Business SDKs' field enums could serve as a machine-readable schema source, but this was not verified.
