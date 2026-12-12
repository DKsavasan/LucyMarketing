# X Ads, Reddit Ads, Pinterest Ads: connection flow and campaign-creation fields (state as of December 2026)

Research date: 2026-12-12. Scope: field-level integration detail only (approvals, MCP, rate limits and policy are in the earlier notes and were not re-researched).

Evidence labels:
- **[Primary]** = read from the platform's own documentation or machine-readable API description during this research.
- **[Secondary]** = third-party guide, vendor blog or connector documentation.
- **[Snippet]** = seen only in a search-result summary; the page itself was not opened.

How the primary sources were obtained (matters for trust):
- **X**: X's docs are served as markdown (`https://docs.x.com/x-ads-api/<page>.md`); the campaign-management, creatives, analytics and fundamentals pages were downloaded and read directly.
- **Reddit**: the docs host that the earlier round could not open is reachable. Reddit publishes its full OpenAPI 3.1 description at `https://ads-api.reddit.com/api/v3/openapi.json` (82 paths, fetched 2026-12-12) and server-rendered guides under `https://ads-api.reddit.com/docs/v3/guides/...`. Every Reddit finding below is **[Primary]** unless labelled otherwise. Reddit's business help centre (`business.reddithelp.com`) is a JavaScript-only site and could not be read, so creative file specs for Reddit are secondary.
- **Pinterest**: Pinterest's official OpenAPI description, `pinterest/api-description` on GitHub, version **5.32.0** (release commit dated 2026-11-19), plus the developer auth guide and the business help centre spec page.

Requirement markers used in tables: **R** = required, **C** = conditionally required (condition stated), **O** = optional. "Schema" means the marker comes from the API description's `required` list; "doc text" means it comes from a description or guide sentence rather than the schema.

Important version note found during this research: Reddit moved to quarterly versioning in Q4 2026. **v3 is Stable** (supported through the end of Q3 2027, then `410 Gone`); **v4 is in Preview** in Q4 2026 and becomes Stable in Q1 2027. Notes below describe v3 and flag v4 differences where seen — [Reddit versioning (v4 docs)](https://ads-api.reddit.com/docs/v4/guides/versioning); [Introducing Versioning, 2026-10-20](https://ads-api.reddit.com/docs/blog/introducing-versioning)

---

## 1. Connection flow: OAuth, token lifetime, and what to fetch and store once at onboarding

### Takeaway
X now requires OAuth 2.0 (authorization code with PKCE) for newly created apps, with scopes `ads.read`, `ads.write`, `offline.access` and `media`; access tokens last 2 hours and refresh tokens are single-use and rotate, and OAuth 1.0a is retired on 2027-03-31. After consent the app lists ad accounts, then per account reads the user's permissions, funding instruments and promotable users.
Reddit uses an OAuth 2.0 authorization-code flow with four ads scopes, one-hour or one-day access tokens and a refresh token; after consent the app walks `me → businesses → ad accounts` and then, per ad account, lists funding instruments, Pixels and profiles. Pinterest uses OAuth 2.0 authorization code with 30-day access tokens and a 60-day continuously renewable refresh token; after consent the app lists ad accounts (ID, currency, time zone, permissions) and conversion tags.

### Cited Findings

#### X
- Auth method changed: "**OAuth 1.0a is disabled for newly created apps** and is scheduled to be retired on **March 31, 2027**. Newly created apps must authenticate Ads API requests with OAuth 2.0 (`Authorization: Bearer <access_token>`) using the `ads.read` and `ads.write` scopes." Existing OAuth 1.0a apps can continue until that date — [X Ads API: Making authenticated requests](https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests)
- [Stale-doc flag] The rest of that page and the "Accessing Ads accounts" page still describe 3-legged OAuth 1.0a ("These tokens do not expire"), Twurl, and `/5/`–`/9/` example paths. Treat those passages as legacy; the banner above and the OAuth 2.0 pages are the current rule — [Making authenticated requests](https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests); [Accessing Ads accounts](https://docs.x.com/x-ads-api/fundamentals/accessing-ads-accounts)
- OAuth 2.0 flow: Authorization Code with PKCE. Authorize URL `https://x.com/i/oauth2/authorize` with `response_type=code`, `client_id`, `redirect_uri` (exact match with a registered callback), `scope` (space-separated), `state` (up to 500 chars), `code_challenge`, `code_challenge_method` (`S256` or `plain`) — [X OAuth 2.0 Authorization Code Flow with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)
- Token endpoint `POST https://api.x.com/2/oauth2/token`, `application/x-www-form-urlencoded`, with `code`, `grant_type=authorization_code`, `redirect_uri`, `code_verifier` (and `client_id` in the body for public clients; confidential clients send HTTP Basic with client ID and secret). The authorization code must be exchanged "within 30 seconds" — [X OAuth 2.0 user access token steps](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token); [X OAuth 2.0 Authorization Code Flow with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)
- Token lifetime: access token "will only stay valid for two hours"; a refresh token is issued only if the `offline.access` scope is requested. "Refresh token: about 6 months, single-use"; "Refresh tokens are single-use: save the new refresh_token from every response" and "allow only one refresh per user at a time". Refresh with `grant_type=refresh_token` at the same token endpoint; revoke at `POST https://api.x.com/2/oauth2/revoke` — [X OAuth 2.0 Authorization Code Flow with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code); [X OAuth 1.0a to OAuth 2.0 token exchange](https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange)
- Scopes: `ads.read` (read and analytics), `ads.write` (campaign and creative writes), `offline.access` (refresh), `media` ("Upload and access media", replaces `media.write`) — [X Ads MCP setup, "Choosing scopes"](https://docs.x.com/x-ads-api/mcp); [X OAuth 2.0 Authorization Code Flow with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)
- One grant per app and user: "X keeps a single live OAuth grant per (app, user): signing in from a second client revokes the first client's tokens" — [X Ads MCP setup](https://docs.x.com/x-ads-api/mcp)
- Existing OAuth 1.0a tokens can be converted without user interaction through a token-exchange grant (`grant_type=urn:ietf:params:oauth:grant-type:token-exchange`) on the same token endpoint; exchanged tokens carry `ads.read`/`ads.write` when the original authorization had Ads permissions — [X OAuth 1.0a to OAuth 2.0 token exchange](https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange)
- Base URL `https://ads-api.x.com/12/...`. Version 12 was introduced 2022-10-27 and has no deprecation or end-of-life date listed; responses carry an `x-current-api-version` header — [X Ads API versioning](https://docs.x.com/x-ads-api/fundamentals/versioning)
- Two ways to reach an advertiser's account: (1) the advertiser authorizes the app (recommended), or (2) the advertiser grants the developer's own @handle access in the X Ads UI. With (2), promoted-only Posts can be created only if the handle also holds the Post composer permission (`TWEET_COMPOSER`) — [Accessing Ads accounts](https://docs.x.com/x-ads-api/fundamentals/accessing-ads-accounts)
- Onboarding fetch chain — [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference):

| Step | Endpoint | Store / show to user |
|---|---|---|
| Ad accounts (user picks) | `GET /12/accounts` (params `account_ids`, `q`, `count` ≤1000, `cursor`) | `id` (string, e.g. `18ce54d4x5t`), `name`, `business_name`, `timezone` (IANA), `timezone_switch_at`, `approval_status` (example `ACCEPTED`), `deleted` |
| Permissions of the connected user | `GET /12/accounts/:account_id/authenticated_user_access` | `user_id`, `permissions`: `ACCOUNT_ADMIN`, `AD_MANAGER`, `CREATIVE_MANAGER`, `CAMPAIGN_ANALYST`, `ANALYST`, `PARTNER_AUDIENCE_MANAGER`, plus `TWEET_COMPOSER` |
| Funding instrument (user picks) | `GET /12/accounts/:account_id/funding_instruments` | `id`, `type` (e.g. `CREDIT_CARD`, `CREDIT_LINE`, `INSERTION_ORDER`), `description`, `currency` (ISO 4217), `able_to_fund`, `reasons_not_able_to_fund`, `entity_status`, `credit_limit_local_micro`, `funded_amount_local_micro`, `credit_remaining_local_micro`, `start_time`, `end_time` |
| Handle the ads post as | `GET /12/accounts/:account_id/promotable_users` | `user_id`, `promotable_user_type` (`FULL` or `RETWEETS_ONLY`); the `FULL` user's `user_id` is the `as_user_id` for Post creation |

- Currency is not on the account object in the example response; it comes from the funding instrument ("The currency associated with the specified funding instrument will be used") — [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference)
- The account time zone defines the advertiser's "day" for daily budgets and `DAY`-granularity analytics; datetimes are returned in UTC — [X Ads API timezones](https://docs.x.com/x-ads-api/fundamentals/timezones); [X Ads campaign management, Budget Pacing](https://docs.x.com/x-ads-api/campaign-management)

#### Reddit
- OAuth 2.0 authorization-code flow. Authorize URL: `https://www.reddit.com/api/v1/authorize?client_id=&response_type=code&state=&redirect_uri=&duration=&scope=`. Token and refresh URL: `https://www.reddit.com/api/v1/access_token` — [Reddit OpenAPI v3, securitySchemes](https://ads-api.reddit.com/api/v3/openapi.json); [Authenticate your developer application](https://ads-api.reddit.com/docs/v3/guides/quick-start/authenticate)
- Scopes (comma-separated). "Only the following scopes are accepted: `adsread`, `adsconversions`, `adsedit`, and `adsdatadeletion`." `adsread` = read advertising data; `adsedit` = write; `adsconversions` = post conversion events; `adsdatadeletion` = delete advertising data. This settles the earlier round's conflict: Data API scopes such as `read`/`history` are not accepted on the Ads flow — [Authenticate guide](https://ads-api.reddit.com/docs/v3/guides/quick-start/authenticate)
- `duration` must be `permanent` for production; `temporary` yields a one-hour token that cannot be refreshed. The authorization `code` "should be used within the next ten minutes and only once"; strip a trailing `#_` from it — [Authenticate guide](https://ads-api.reddit.com/docs/v3/guides/quick-start/authenticate)
- Token exchange: `POST https://www.reddit.com/api/v1/access_token`, HTTP Basic auth with app ID and secret, form body `grant_type=authorization_code&code=...&redirect_uri=...`, and a custom `User-Agent`. Response: `access_token`, `token_type: bearer`, `expires_in`, `refresh_token`, `scope` — [Authenticate guide](https://ads-api.reddit.com/docs/v3/guides/quick-start/authenticate)
- Access token lifetime: "either one hour (3600) or one day (86400), whichever is listed for the value for `expires_in`". Refresh: same endpoint with `grant_type=refresh_token&refresh_token=...`; the refresh response also contains a `refresh_token` field, so the app must store whatever comes back — [Authenticate guide](https://ads-api.reddit.com/docs/v3/guides/quick-start/authenticate)
- What the grant covers: "The app will be able to access all the accounts this user has permission to manage, even as this user's permissions change over time." — [Fetch ad accounts guide](https://ads-api.reddit.com/docs/v3/guides/programs/business/fetch-accounts)
- Alternative, business-owned authorization ("System Users", Open Beta since 2026-09-03): change only the authorize URL to `https://ads.reddit.com/oauth?client_id=...&response_type=code&state=...&redirect_uri=...&duration=permanent&scope=...`; the advertiser can then choose a normal user or a System User (a non-human identity tied to one developer app and one Business, set up by a Business Admin). Token exchange is unchanged; the old URL keeps working — [System Users guide](https://ads-api.reddit.com/docs/v3/guides/programs/business/system-users); [System Users open beta, 2026-09-03](https://ads-api.reddit.com/docs/blog/system-users-open-beta)
- A descriptive `User-Agent` is expected on every call: `{platform}:{app ID}:{version} (by /u/{username})`; default agents are "drastically limited" — [Reddit OpenAPI v3, info.description](https://ads-api.reddit.com/api/v3/openapi.json)
- Base URL for all calls below: `https://ads-api.reddit.com/api/v3` — [Reddit OpenAPI v3, servers](https://ads-api.reddit.com/api/v3/openapi.json)
- Onboarding fetch chain (all `adsread`), with the fields worth storing — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Fetch ad accounts guide](https://ads-api.reddit.com/docs/v3/guides/programs/business/fetch-accounts):

| Step | Endpoint | Store / show to user |
|---|---|---|
| Who authorized | `GET /me` | `type` (`MEMBER` or `SYSTEM_USER`), `id`, `reddit_username`, `reddit_user_id`, `email` (absent for System Users) |
| Business | `GET /me/businesses` (optional filters `ad_account_id`, `role`) | `id` (UUID), `name`, `industry`, `country` |
| Ad account (user picks) | `GET /businesses/{business_id}/ad_accounts` | `id` (pattern `^(t2\|a2)_`), `name`, `currency`, `time_zone_id` (IANA), `type` (`MANAGED`/`SELF_SERVE`), `admin_approval`, `suspension_reason`, `click_attribution_window`, `view_attribution_window` (`DAY`/`WEEK`/`MONTH`), `business_id` |
| Funding instrument | `GET /ad_accounts/{ad_account_id}/funding_instruments` (use `mode=SELECTABLE`) | `id`, `name`, `currency`, `credit_limit`, `billable_amount`, `start_time`, `end_time`, `is_servable`, `reasons_not_servable`, `authorize_status` |
| Pixel (user picks) | `GET /ad_accounts/{ad_account_id}/pixels` | `id`, `name`, `business_id`; check freshness with `GET /pixels/{pixel_id}/last_fired_at` (per-event timestamps) |
| Profile the ads post from (user picks) | `GET /ad_accounts/{ad_account_id}/profiles` (or `GET /businesses/{business_id}/profiles`) | `id`, `name` (the Reddit username), `reddit_user_id` |
| Time zones | `GET /time_zones` | `id`, `offset`, `dst_offset`, `is_dst_active` |

- Caveat on the account list: "Ad accounts shared with the business won't be returned" by `List Ad Accounts By Business`; a `POST /businesses/{business_id}/ad_accounts/query` endpoint also exists — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Pixel ID is not the ad account ID. Reddit will stop auto-creating a Pixel per new ad account on 2027-02-08; from then an account may have zero, one or several Pixels, new Pixel IDs use a `p2_` prefix (do not validate only `a2_`/`t2_`), and a `Create Pixel` endpoint (scope `adsedit`) launches the same day — [Changes to Pixel creation, 2026-11-12](https://ads-api.reddit.com/docs/blog/pixel-creation-changes)
- The OpenAPI description states: "The Reddit Ads API is open to all developers and **does not require allowlisting or approval from Reddit to access**." This contradicts the secondary claim in the earlier notes that campaign-management writes need allowlisting. A developer app is created by a business admin with a verified account in Business > Developer Portal (up to 10 apps) — [Reddit OpenAPI v3, info.description](https://ads-api.reddit.com/api/v3/openapi.json); [Create a developer application](https://ads-api.reddit.com/docs/v3/guides/quick-start/create-dev-app)

#### Pinterest
- OAuth 2.0 authorization code. Authorize at `https://www.pinterest.com/oauth/` with `client_id`, `redirect_uri` (exact match), `response_type=code`, `scope` (comma- or space-separated), optional `state`. Token endpoint `POST https://api.pinterest.com/v5/oauth/token`, form-encoded, HTTP Basic auth with `client_id:client_secret` — [Pinterest auth guide](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/); [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Token lifetimes: access token `expires_in: 2592000` (30 days). Refresh token is "continuous": 60-day expiry (`refresh_token_expires_in: 5184000`), each refresh returns a new access token and a new refresh token, "refreshable indefinitely" if refreshed within the 60 days. The legacy 365-day refresh token is no longer supported; apps created before 2025-09-25 must send `continuous_refresh=true` — [Pinterest auth guide](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/); [Pinterest OpenAPI 5.32.0, POST /oauth/token](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Scopes the canonical flow needs, per endpoint security in the spec: `ads:read` (list accounts, analytics, targeting, conversion tags), `ads:write` (campaigns, ad groups, ads), and for creating the Pin behind the ad `boards:read`, `boards:write`, `pins:read`, `pins:write`; `user_accounts:read` for the user profile; `billing:read` for billing profiles — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Onboarding fetches: `GET /user_account` (`username`, `account_type`, `business_name`, `id`); `GET /ad_accounts?include_shared_accounts=true` returning `id`, `name`, `country`, `currency`, `time_zone` (IANA), `permissions` (e.g. `OWNER`, `ADMIN`, `CAMPAIGN_MANAGER`, `ANALYST`), `owner`; `GET /ad_accounts/{ad_account_id}/conversion_tags` returning `id`, `name`, `status`, `last_fired_time_ms`, `code_snippet` (also `/conversion_tags/ocpm_eligible`) — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- `GET /ad_accounts/{ad_account_id}/billing_profiles` exists but "might not be available to all apps" — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: store per connection the OAuth 2.0 `access_token`, `refresh_token`, expiry and scopes, plus `account_id`, account `timezone`, chosen `funding_instrument_id` and its `currency`, the `FULL` promotable `user_id`, and the permission list. Refresh must be serialized per user because refresh tokens are single-use; a lost race invalidates the connection.
- X: request `ads.read ads.write offline.access media` at first consent. Whether Post creation through the Ads API additionally needs `tweet.write` is not stated (see Gaps), so test before fixing the scope list.
- X: because one app-and-user pair holds a single live grant, the portal should use one X app for the product and avoid parallel sign-ins of the same user from other clients of that app.
- Reddit: store per connection `refresh_token`, granted scopes, actor type, `business_id`, `ad_account_id`, account `currency` and `time_zone_id`, chosen `funding_instrument_id` (optional on campaigns), chosen `conversion_pixel_id` and chosen `profile_id`. Ask for `adsread,adsedit` (plus `adsconversions` if the product sends conversion events) up front, because adding a scope later means re-authorization.
- Reddit: offering the `ads.reddit.com/oauth` URL is the safer default for a multi-tenant SaaS because a System User survives staff changes; the flow is otherwise identical.
- Pinterest: a background job must refresh each connection at least every 60 days (in practice before the 30-day access token expires), or the customer must reconnect.

### Gaps
- X: the pages read do not state which OAuth 2.0 scopes `POST accounts/:account_id/tweet` needs beyond `ads.write` (for example `tweet.write`), nor whether `users.read` is needed.
- X: no endpoint was found in the v12 reference for listing web event tags (the ID needed for `primary_web_event_tag`); see section 2.
- X: the full `approval_status` enum for accounts is not listed on the pages read.
- Reddit: refresh-token lifetime and whether it rotates on every refresh are not stated in the docs read.
- Reddit: which of one hour or one day a given app receives for `expires_in` is not explained.
- Pinterest: authorization-code lifetime is not stated on the auth page.

---

## 2. One-time prerequisites the user must already have (things the API cannot do)

### Takeaway
On X the advertiser must already have an ads account with a working funding instrument (these cannot be created through the API), a role of account administrator or ad manager for the connecting user, a fully promotable handle, and, for conversion optimization, an X Pixel event set up in Events Manager.
On Reddit the advertiser needs an ads account with billing in good standing, a Reddit profile to post from, and a conversion Pixel attached to the ad account, because every ad group (and every campaign-budget campaign) must carry `conversion_pixel_id` since 2026-07-13. On Pinterest the advertiser needs a business account with an ad account and billing set up, and a Pinterest tag only if optimizing for conversions.

### Cited Findings

#### X
- "Funding Instruments can not be created via the Ads API, they have to be already established by the advertiser's account manager at X (for credit lines) or via ads.x.com (for credit cards)" — [X Ads campaign management, Funding Instruments](https://docs.x.com/x-ads-api/campaign-management)
- `funding_instrument_id` is a required parameter of campaign creation, so no campaign can be created without one — [X Ads campaign-management reference, POST campaigns](https://docs.x.com/x-ads-api/campaign-management/reference)
- Role needed: `ACCOUNT_ADMIN` or `AD_MANAGER` can modify campaigns; `CREATIVE_MANAGER` can modify creatives only; `CAMPAIGN_ANALYST` is read-only. `TWEET_COMPOSER` (available only to those three writing roles) is needed to create promoted-only Posts on behalf of the advertiser — [X Ads campaign-management reference, Authenticated User Access](https://docs.x.com/x-ads-api/campaign-management/reference)
- Promotable handle: Posts are created "for the account's full promotable user"; other handles must be added by X as `RETWEETS_ONLY` promotable users — [X Ads creatives reference, POST tweet](https://docs.x.com/x-ads-api/creatives/reference); [X Ads campaign-management reference, Promotable Users](https://docs.x.com/x-ads-api/campaign-management/reference)
- Conversion optimization: `primary_web_event_tag` is "Required when the line item's goal is set to `WEBSITE_CONVERSIONS`"; the Conversion API guide says an Event Source (X Pixel) must be created in Events Manager before events are created — [X Ads campaign-management reference, POST line_items](https://docs.x.com/x-ads-api/campaign-management/reference); [X Conversion API for Web](https://docs.x.com/x-ads-api/measurement/web-conversions)
- Video size depends on the authenticated user's subscription: "up to 20 minutes and 512 MB by default, or up to 6 hours and 16 GB for X Premium / verified accounts" — [X Ads creatives overview](https://docs.x.com/x-ads-api/creatives)
- Account limits: default 200 active campaigns per account (can be raised by the X account manager); up to 100 line items per campaign — [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference)

#### Reddit
- "Starting July 13th, 2026, `conversion_pixel_id` is required for all ad groups" and "for all campaign budget optimization campaigns"; if no Pixel is associated with the ad account, set one up in Events Manager — [Reddit OpenAPI v3, Create Ad Group / Create Campaign / List Pixels](https://ads-api.reddit.com/api/v3/openapi.json); [Conversion Pixel ID requirement notice, 2026-04-13](https://ads-api.reddit.com/docs/blog/conversion-pixel-id-requirement-notice)
- The Pixel must exist, but it does not have to be firing for a traffic campaign: "When neither the Reddit Pixel or CAPI are set up, `CLICKS` is the only eligible goal. CBO still requires `conversion_pixel_id`"; `LANDING_PAGE_VISIT` "does not require the Reddit Pixel" — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Until 2027-02-08 the v3 API has no Pixel-creation endpoint; a business admin creates Pixels in Business Manager > Assets > Pixels and grants the ad account access — [Changes to Pixel creation](https://ads-api.reddit.com/docs/blog/pixel-creation-changes)
- Funding instruments are read-only in v3 (list, query, allocations; no create). Billing problems surface as funding-instrument `reasons_not_servable` (`DATES_OUT_OF_RANGE`, `CREDIT_LINE_EXHAUSTED`, `CREDIT_CARD_NOT_APPROVED`, `NOT_ACTIVE`, `TEST`), `authorize_status` (`PENDING`, `APPROVED`, `DECLINE_RETRYABLE`, `DECLINE_TERMINAL`) and entity `effective_status: PENDING_BILLING_INFO` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Account standing is Reddit-controlled: ad account `admin_approval` (`ADMIN`, `BANNED`, `NEEDS_ID_VERIFICATION`, `PENDING`, `SUSPENDED`, `SUSPICIOUS`, `TRUSTED`, `VALID`) "can only be changed by Reddit"; entities can sit in `PENDING_ID_VERIFICATION` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- A profile is required to author the ad's post (`/profiles/{profile_id}/structured_posts/jobs`); no profile-creation endpoint exists in the v3 path list — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Some options need Reddit-side enablement: `TARGET_CPX` and Landing Page Optimization "only available for select advertisers"; `VIDEO_VIEW_15S` select advertisers; CBO for catalog and app installs needs `cbo_shopping` / `cbo_app_installs` access; `supplementary_text` select advertisers; "alpha or beta products aren't supported" unless stated — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix); [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)

#### Pinterest
- The API can create an ad account (`POST /ad_accounts`), but billing is not creatable through the endpoints listed; billing profiles are read-only and restricted — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- The connected user must be Owner of the ad account or hold a Business Access role (Admin, Analyst, Campaign Manager for analytics) — [Pinterest OpenAPI 5.32.0, analytics endpoints](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- A conversion tag is needed only for conversion optimization: `optimization_goal_metadata` is "REQUIRED when campaign's `objective_type` is set to `WEB_CONVERSION`" and carries `conversion_tag_id`. Tags can be created by API (`POST /ad_accounts/{ad_account_id}/conversion_tags`) but must still be installed on the site by the advertiser — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: onboarding should refuse to proceed when no funding instrument has `able_to_fund: true`, or when the user's permissions lack `ACCOUNT_ADMIN`/`AD_MANAGER`, and should send the user to ads.x.com to fix it.
- Reddit: the onboarding screen should block campaign creation until the Pixel list is non-empty and a profile exists, and should show billing state from `funding_instruments?mode=SELECTABLE`.

### Gaps
- X: how a third-party app obtains the web event tag ID for `primary_web_event_tag` (API listing versus copying from Events Manager) is not documented on the v12 pages read.
- X: X's docs disagree on limits: the reference says 256 active line items per account and a campaign limit raisable to 8,000, while the hierarchy and overview pages say 4,000 line items and 4,000 campaigns.
- Reddit: whether a brand-new self-serve account with no payment method can create paused entities through the API (and only fails at delivery) was not stated.
- Pinterest: the exact billing prerequisite for activating a campaign via API was not found in the spec.

---

## 3. Creation call chain, in order, with required and optional fields

### Takeaway
X's chain is upload media → (website card) → promoted-only Post → campaign → line item → one targeting criterion per value → attach the Post to the line item → activate; objective, bid, schedule and placement sit on the line item, and targeting is a set of separate objects.
Reddit's chain is campaign → ad group → asynchronous structured-post job (the creative) → ad that links the post to the ad group; for a non-CBO campaign the budget, schedule, bid, targeting and Pixel all sit on the ad group. Pinterest's chain is campaign → ad group → Pin (video needs a media upload first) → ad, and each create call takes an array of 1–30 objects.

### Cited Findings

#### X
Order for the canonical website-traffic ad — [X Ads campaign management, step-by-step](https://docs.x.com/x-ads-api/campaign-management); [X Ads creatives overview](https://docs.x.com/x-ads-api/creatives):
1. Upload media through the X API v2 media endpoints (not the Ads API host): images with `POST https://api.x.com/2/media/upload`; videos with chunked upload `POST /2/media/upload/initialize` → `POST /2/media/upload/{id}/append` → `POST /2/media/upload/{id}/finalize` → poll `GET /2/media/upload?command=STATUS&media_id=...` until `processing_info.state` is `succeeded`. For promoted video set `media_category` to `amplify_video`. The response carries `media_id` and `media_key` — [X chunked media upload](https://docs.x.com/x-api/media/quickstart/media-upload-chunked); [X Ads creatives overview](https://docs.x.com/x-ads-api/creatives)
2. Optionally register it in the account's library: `POST /12/accounts/:account_id/media_library` — R: `media_key`; O: `name` (≤100), `file_name` (≤255), and for video `title` (≤70), `description` (≤200), `poster_media_key` — [X Ads creatives reference, Media Library](https://docs.x.com/x-ads-api/creatives/reference)
3. Website card (carries the destination URL): `POST /12/accounts/:account_id/cards`, JSON body. R: `name` (≤80 chars) and `components` — one media component (`MEDIA` with `media_key`, or `SWIPEABLE_MEDIA` with 2–6 `media_keys`) plus one `DETAILS` component with `title` and `destination: {"type": "WEBSITE", "url": "..."}`. "Website destinations can only be used with `DETAILS` components and app destinations can only be used with `BUTTON` components"; button labels (`BOOK`, `CONNECT`, `INSTALL`, `OPEN`, `ORDER`, `PLAY`, `SHOP`) apply to `BUTTON` only — [X Ads creatives reference, Cards](https://docs.x.com/x-ads-api/creatives/reference)
4. Post: `POST /12/accounts/:account_id/tweet` — [X Ads creatives reference, POST tweet](https://docs.x.com/x-ads-api/creatives/reference)

| Field | Req. | Notes |
|---|---|---|
| `as_user_id` | R | User ID of the advertiser handle the Post is created for |
| `text` | C | "Required if no `media_keys` are specified" |
| `card_uri` | C | Attach the card from step 3 (this is how a website card and its URL get onto the Post) |
| `media_keys` | C | Alternative to a card: up to 4 images, 1 GIF or 1 video |
| `nullcast` | O | Default `true` = promoted-only Post, not shown on the public timeline |
| `name` | O | ≤80 chars |
| `video_title`, `video_description`, `video_cta`, `video_cta_value` | O | Video only: title ≤70, description ≤200, CTA `VISIT_SITE` or `WATCH_NOW` with its URL value |
| `conversation_settings` | O | `EVERYONE` (default), `FOLLOWING`, `MENTIONED_USERS` |

5. Campaign: `POST /12/accounts/:account_id/campaigns` — [X Ads campaign-management reference, POST campaigns](https://docs.x.com/x-ads-api/campaign-management/reference)

| Field | Req. | Notes |
|---|---|---|
| `funding_instrument_id` | R | |
| `name` | R | ≤255 chars |
| `daily_budget_amount_local_micro` | C | "required for most Funding Instrument types"; must be ≤ total budget |
| `total_budget_amount_local_micro` | O | |
| `entity_status` | O | `ACTIVE` (default), `DRAFT`, `PAUSED` |
| `budget_optimization` | O | Only possible value `LINE_ITEM` (default) |
| `purchase_order_number` | O | ≤50 chars |
| `standard_delivery` | O | Deprecated at campaign level; set on the line item |

6. Line item (ad group): `POST /12/accounts/:account_id/line_items` — [X Ads campaign-management reference, POST line_items](https://docs.x.com/x-ads-api/campaign-management/reference)

| Field | Req. | Notes |
|---|---|---|
| `campaign_id` | R | |
| `objective` | R | `APP_ENGAGEMENTS`, `APP_INSTALLS`, `REACH`, `FOLLOWERS`, `ENGAGEMENTS`, `VIDEO_VIEWS`, `PREROLL_VIEWS`, `WEBSITE_CLICKS`. All line items in a campaign must share objective and product type |
| `product_type` | R | `PROMOTED_TWEETS` for the canonical ad (also `MEDIA`, `PROMOTED_ACCOUNT`) |
| `placements` | R | Comma-separated; e.g. `ALL_ON_TWITTER`, `TWITTER_TIMELINE`, `TWITTER_SEARCH`, `TWITTER_PROFILE`, `PUBLISHER_NETWORK` |
| `start_time` | R (marked required) | ISO 8601 |
| `end_time` | R (marked required) | ISO 8601. The page's own example request omits it and its response shows `end_time: null`, and the fundamentals page describes un-setting "any already specified `end_time`", so the "required" marker is inconsistent |
| `bid_strategy` | O | `AUTO`, `MAX`, `TARGET`; default depends on objective. `MAX` not available for `REACH`/`FOLLOWERS`; `TARGET` available for `REACH`, `FOLLOWERS`, `WEBSITE_CLICKS` |
| `bid_amount_local_micro` | C | "Required if `bid_strategy` is set to either `MAX` or `TARGET`"; ignored for `AUTO` |
| `goal` | O | "Default based on objective". Enum includes `LINK_CLICKS`, `SITE_VISITS` ("only available with the `WEBSITE_CLICKS` objective"), `WEBSITE_CONVERSIONS`, `VIDEO_VIEW`, `VIEW_3S_100PCT`, `VIEW_6S`, `VIEW_15S`, `MAX_REACH`, `REACH_WITH_ENGAGEMENT`, `ENGAGEMENT`, `FOLLOWERS`, app goals. The page does not give a full objective-to-goal table |
| `primary_web_event_tag` | C | "Required when the line item's goal is set to `WEBSITE_CONVERSIONS`" |
| `daily_budget_amount_local_micro` | O | Line-item daily budget; if absent the line item spends evenly from the total across its flight |
| `total_budget_amount_local_micro` | O | Cannot exceed the campaign total |
| `pay_by` | O | Default set by objective; `LINK_CLICKS` goal supports `LINK_CLICK` or `IMPRESSION` (default) |
| `entity_status` | O | `ACTIVE`, `DRAFT`, `PAUSED` |
| `name` | O | 1–255 chars |
| `standard_delivery` | O | `true` = even pacing, `false` = accelerated |
| `audience_expansion` | O | `BROAD`, `DEFINED`, `EXPANDED` |
| `frequency_cap`, `duration_in_days` | O | Only for `REACH`, `ENGAGEMENTS`, `VIDEO_VIEWS`, `PREROLL_VIEWS` |
| `advertiser_domain`, `categories` | C | Required only for `PUBLISHER_NETWORK` placement |
| `android_app_store_identifier`, `ios_app_store_identifier` | C | App objectives only |

7. Targeting, one object per value: `POST /12/accounts/:account_id/targeting_criteria` — R: `line_item_id`, `operator_type` (`EQ`, `NE`, `GTE`, `LT`), `targeting_type`, `targeting_value`. Types used by the canonical form: `LOCATION` (value from the locations lookup), `AGE` ("only possible to target a single `AGE` bucket per line item"), `GENDER` (1 = male, 2 = female; omit for all), `INTEREST` (up to 100), `LANGUAGE`; also keywords (`BROAD_KEYWORD`, `PHRASE_KEYWORD`, `EXACT_KEYWORD`), `FOLLOWERS_OF_USER`, `CUSTOM_AUDIENCE`, `PLATFORM`, `DEVICE`. A batch form `POST /12/batch/accounts/:account_id/targeting_criteria` takes up to 500 items as JSON and succeeds or fails as a group — [X Ads campaign-management reference, Targeting Criteria](https://docs.x.com/x-ads-api/campaign-management/reference); [X Ads campaign management, Targeting](https://docs.x.com/x-ads-api/campaign-management)
8. Attach the creative: `POST /12/accounts/:account_id/promoted_tweets` — R: `line_item_id`, `tweet_ids` (up to 50). Response items carry `id`, `tweet_id`, `entity_status`, `approval_status` — [X Ads campaign-management reference, Promoted Tweets](https://docs.x.com/x-ads-api/campaign-management/reference)
9. Activate: `PUT /12/accounts/:account_id/line_items/:line_item_id?entity_status=ACTIVE` (and the campaign likewise) — [X Ads campaign management, step-by-step](https://docs.x.com/x-ads-api/campaign-management)

- Request format: most Ads API writes take parameters as query or form parameters; cards and batch endpoints require a JSON body with `Content-Type: application/json`. All identifiers are strings — [X Ads creatives reference, Cards](https://docs.x.com/x-ads-api/creatives/reference); [Making authenticated requests](https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests)
- Objective rules for creatives: `WEBSITE_CLICKS` — "Website card recommended, but not required. Tweet must have either a website card or a website link (not both)", priced per link click; `VIDEO_VIEWS` — "Video conversation card, video, or GIF required", priced per view; `REACH` — no media restriction, priced CPM — [X Ads campaign management, Objective Based Campaigns](https://docs.x.com/x-ads-api/campaign-management)
- Awareness and video differences: `REACH` "must include `TWITTER_TIMELINE` placement" and cannot use `bid_strategy: MAX`; `TWITTER_SEARCH` placement requires keyword targeting; it is not possible to specify only `TWITTER_PROFILE` — [X Ads campaign management, Placements](https://docs.x.com/x-ads-api/campaign-management)
- `WEBSITE_CONVERSIONS` is not in the v12 `objective` list; it appears as a `goal` value that requires `primary_web_event_tag`, and the analytics page groups "`WEBSITE_CLICKS` and `WEBSITE_CONVERSIONS`" together — [X Ads campaign-management reference, POST line_items](https://docs.x.com/x-ads-api/campaign-management/reference)

#### Reddit

Order — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup): (1) `POST /ad_accounts/{ad_account_id}/campaigns`; (2) `POST /ad_accounts/{ad_account_id}/ad_groups`; (3) `POST /profiles/{profile_id}/structured_posts/jobs`, then poll `GET /structured_posts/jobs/{post_creation_job_id}` until `status: SUCCESS` and read `post_id`; (4) `POST /ad_accounts/{ad_account_id}/ads`. All bodies are JSON wrapped in `{"data": {...}}`; all four writes need scope `adsedit` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)

**Step 1 — Campaign** (`POST /ad_accounts/{ad_account_id}/campaigns`, standard "manual" campaign) — [Reddit OpenAPI v3, Create Campaign](https://ads-api.reddit.com/api/v3/openapi.json); conditional rules from [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)

| Field | Req. | Notes |
|---|---|---|
| `name` | R (schema) | 3–500 chars |
| `configured_status` | R (schema) | `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED`; schema default `ACTIVE` |
| `objective` | R (schema) | `APP_INSTALLS`, `BRAND_AWARENESS`, `CATALOG_SALES`, `CLICKS`, `CONVERSIONS`, `IMPRESSIONS`, `LEAD_GENERATION`, `SALES`, `VIDEO_VIEWABLE_IMPRESSIONS` |
| `is_campaign_budget_optimization` | O | Cannot be changed after publishing. When `false`, budget/bid/schedule live on ad groups |
| `funding_instrument_id` | O | Campaign-level funding instrument |
| `spend_cap` | O | Lifetime cap, microcurrency; non-CBO, or CBO with `DAILY_SPEND` |
| `special_ad_categories` | O | `HOUSING_EMPLOYMENT_CREDIT` or `NONE`; cannot change after publishing. Marked read-only in the v3 schema; in v4 it becomes writable with at least 1 item |
| `use_catalog` | C | Only with `objective: SALES` |
| `app_id` | C | `APP_INSTALLS` |
| `start_time` | C | CBO only: "Required and only available when `is_campaign_budget_optimization` is `true`" |
| `end_time` | C | CBO: non-null required if `goal_type` is `LIFETIME_SPEND` |
| `goal_type`, `goal_value` | C | CBO only; `DAILY_SPEND` or `LIFETIME_SPEND`; value in microcurrency |
| `bid_strategy`, `bid_type` | C | "Required when `is_campaign_budget_optimization` is `true`"; strategy `BIDLESS`, `MAXIMIZE_VOLUME`, `TARGET_CPX`; type `CPC`, `CPM`, `CPV6`, `CPV15` |
| `bid_value` | C | Per bid strategy (see below) |
| `optimization_goal` | C | CBO conversions or video-view campaigns; cannot change later |
| `view_through_conversion_type` | C | CBO only; `SEVEN_DAY_CLICKS` or `SEVEN_DAY_CLICKS_ONE_DAY_VIEW`; cannot change after publishing |
| `conversion_pixel_id` | C | Required for all CBO campaigns since 2026-07-13; only works with CBO; cannot change after publishing |
| `schedule` | O | CBO only; weekly windows |
| `invoice_label` | O | ≤80 chars; non-credit-card funding only |

- Minimal non-CBO campaign per the guide: `{"data": {"name", "configured_status", "objective", "is_campaign_budget_optimization": false}}` — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup)
- Objective naming is mid-migration: `IMPRESSIONS` and `VIDEO_VIEWABLE_IMPRESSIONS` map to the new `BRAND_AWARENESS`; `CONVERSIONS` and `CATALOG_SALES` map to `SALES` (`use_catalog` false/true); `CLICKS` (Traffic), `LEAD_GENERATION`, `APP_INSTALLS` keep their enums. "Legacy enums will continue to be supported for the foreseeable future"; "Check account access before using `BRAND_AWARENESS`, `SALES`, or `use_catalog`" — [Campaign objective migration](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-migration); [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- CBO eligibility conflict inside Reddit's docs: the setup guide says "App installs, conversions, and catalog sales objectives aren't eligible for CBO", while the objective matrix lists CBO as "Supported (in beta)" for `CONVERSIONS` and access-gated for catalog and app installs — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup); contradicted by [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)

**Step 2 — Ad group** (`POST /ad_accounts/{ad_account_id}/ad_groups`) — [Reddit OpenAPI v3, Create Ad Group](https://ads-api.reddit.com/api/v3/openapi.json); conditional rules from [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix) and [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup)

| Field | Req. | Notes |
|---|---|---|
| `campaign_id` | R (schema) | |
| `name` | R (schema) | 3–500 chars |
| `bid_strategy` | R (schema) | `BIDLESS` (lowest cost), `MANUAL_BIDDING` (non-CBO only), `MAXIMIZE_VOLUME` (cost cap), `TARGET_CPX` (target cost, eligibility-gated). For CBO the guide sets it to `null` to inherit |
| `bid_type` | R (schema) | `CPC`, `CPM`, `CPV`, `CPV6`, `CPV15`; must fit objective and goal (table below) |
| `conversion_pixel_id` | R (doc text) | "required for all ad groups starting July 13th, 2026"; not in the schema `required` list |
| `configured_status` | O | `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED` |
| `bid_value` | C | Microcurrency. Required for `MANUAL_BIDDING`, `MAXIMIZE_VOLUME` ("a positive value is required"), `TARGET_CPX`; omit or `null` for `BIDLESS`. "Must be between $3.50 and $100 USD when `bid_type` is `CPM`" |
| `goal_type` | C | `DAILY_SPEND` or `LIFETIME_SPEND`; non-CBO budget type (must match campaign for CBO) |
| `goal_value` | C | Budget in microcurrency for non-CBO; "Set to `null` for campaign budget optimization" |
| `start_time` | C | ISO 8601. "Required if `end_time` is set. If `null`, the ad group will run continuously starting today" |
| `end_time` | O | ISO 8601; `null` = run continuously |
| `optimization_goal` | C | "required for conversion, video views, catalog sales, and app install campaign objectives"; cannot be changed later. Conversions: `PAGE_VISIT`, `ADD_TO_CART`, `PURCHASE`, `LEAD`, `SIGN_UP`, `CLICKS` (`CLICKS` only if neither Pixel nor CAPI is set up). Video views: `VIDEO_VIEW_6S`, `VIDEO_VIEW_15S` (`NULL` not supported since 2026-03-31) |
| `view_through_conversion_type` | C | Conversion objectives: `SEVEN_DAY_CLICKS_ONE_DAY_VIEW` for conversion-event goals, `SEVEN_DAY_CLICKS` for `CLICKS` |
| `targeting` | O (schema) | Object, see below |
| `schedule` | O | Weekly windows, day 0 (Sunday)–6, hour 0–23, in the ad group's time zone |
| `app_id`, `product_set_id`, `shopping_type`, `shopping_targeting`, `saved_audience_id` | C | App-install and catalog cases only |

- `targeting` object fields (all optional in the schema): `geolocations` (IDs, max 20,000), `excluded_geolocations`, `communities` (subreddit names), `excluded_communities`, `interests` (IDs, max 200), `keywords` (max 1,000), `excluded_keywords` (max 2,000), `gender` (`FEMALE`, `MALE`, or `null`), `languages` (21 ISO 639-1 codes), `devices` (objects: `type` `DESKTOP`/`MOBILE`, `os` `ANDROID`/`IOS`, `min_version`, `max_version`), `platforms` (`ALL`, `DESKTOP`, `MOBILE_NATIVE`, `MOBILE_WEB`, ...), `locations` — the placement field — (`FEED`, `COMMENTS_PAGE`), `carriers`, `custom_audience_ids`, `excluded_custom_audience_ids`, `expand_targeting` (boolean, automated targeting), `view_modes`. `excluded_interests` is deprecated — [Reddit OpenAPI v3, components_schema_targeting](https://ads-api.reddit.com/api/v3/openapi.json)
- **No age field exists in the v3 ad-group `targeting` schema.** An `age` object (`min_age`, `max_age`) appears only in the Forecasting API's targeting schema, and `AGE` only as a report field — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Valid combinations for the canonical cases — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix):

| Objective | Goal (`optimization_goal`) | Bid strategies | `bid_type` |
|---|---|---|---|
| `CLICKS` (Traffic) | `CLICKS` | non-CBO: `MANUAL_BIDDING`, `BIDLESS`, `MAXIMIZE_VOLUME`; CBO: `BIDLESS`, `MAXIMIZE_VOLUME` | `CPC` |
| `CLICKS` (Traffic) | `LANDING_PAGE_VISIT` (select advertisers) | `BIDLESS`; `MANUAL_BIDDING` for non-CBO | `CPM` when landing-page oCPM is enabled, else `CPC`; `CPC` for manual |
| `CONVERSIONS` | `PURCHASE`, `ADD_TO_CART`, `SIGN_UP`, `LEAD` | non-CBO: `MANUAL_BIDDING`, `BIDLESS`, `MAXIMIZE_VOLUME`, eligible `TARGET_CPX` | `CPM` for `BIDLESS`/`TARGET_CPX`; `CPC` for `MAXIMIZE_VOLUME`/`MANUAL_BIDDING` |
| `CONVERSIONS` | `PAGE_VISIT` | as above | `CPM` when Page Visit oCPM is enabled, else `CPC` |
| `CONVERSIONS` | `CLICKS` (no Pixel/CAPI data) | as above | `CPC` |
| `IMPRESSIONS` (Awareness) | `null` | non-CBO: `MANUAL_BIDDING`, `BIDLESS`, `MAXIMIZE_VOLUME`; CBO: `BIDLESS`, `MAXIMIZE_VOLUME` | `CPM` |
| `VIDEO_VIEWABLE_IMPRESSIONS` | `VIDEO_VIEW_6S` / `VIDEO_VIEW_15S` (must not be `null`) | same as awareness | `CPV6` / `CPV15`; only video ads can serve |

- Upcoming rule: "Starting February 10th, 2027, `MAXIMIZE_VOLUME` will be unavailable for new `CONVERSIONS` campaigns. Use `TARGET_CPX` if eligible, or `BIDLESS` otherwise." `VIEW_CONTENT`, `SEARCH`, `ADD_TO_WISHLIST` goals are not supported for new campaigns — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Guide example, non-CBO traffic ad group: `bid_strategy`, `bid_type: "CPC"`, `start_time`, `goal_value`, `bid_value`, `campaign_id`, `configured_status`, `name`, `conversion_pixel_id`. Non-CBO conversions ad group adds `optimization_goal` and `view_through_conversion_type: "SEVEN_DAY_CLICKS_ONE_DAY_VIEW"` (and uses `bid_type: "CPM"`) — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup)

**Step 3 — Creative: structured post job** (`POST /profiles/{profile_id}/structured_posts/jobs`; the path's `profile_id` is the profile the ad posts from) — [Reddit OpenAPI v3, Create Structured Post Creation Job](https://ads-api.reddit.com/api/v3/openapi.json)

| Field | Image (`creative.type: IMAGE`) | Video (`creative.type: VIDEO`) | Notes |
|---|---|---|---|
| `creative.type` | R | R | Also `TEXT`, `CAROUSEL`, `PROMOTED_POST` |
| `creative.headline` | R | R | The post title |
| `creative.image.media` `{type: "URL", url}` | R | — | "this will be used to download the media before being set to the Reddit-hosted media URL". `URL` is the only media type in the schema |
| `creative.video.media` `{type: "URL", url}` | — | R | Optional `video.gifify` (default false) |
| `creative.thumbnail.media` `{type: "URL", url}` | O | R | Image asset |
| `creative.destination` `{type: "URL", url, call_to_action, display_url}` | R | O (schema) | `url` and `type` required inside it; `call_to_action` optional enum; `display_url` "must match the destination URL domain" |
| `creative.body`, `creative.text_format` | O | O | Body ≤40,000 chars; `PLAIN_TEXT` (default) or `RICH_TEXT_JSON` |
| `allow_comments` | O | O | Default `false` |
| `creative.image.crop`, `name`, `supplementary_text`, `event`, `enhancements` | O | O | `supplementary_text` select advertisers only |

- `call_to_action` enum (24 values): "Apply Now", "Contact Us", "Download", "Get a Quote", "Get Showtimes", "Install", "Learn More", "Order Now", "Play Now", "Pre-order Now", "See Menu", "Shop Now", "Sign Up", "View More", "Watch Now", "Book Now", "Buy Tickets", "Get Directions", "Listen Now", "Read More", "Subscribe", "Visit Store", "Donate Now", "Remind Me" — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- The job is asynchronous. Create returns `201` with job `id` and `status` (`QUEUED`, `PROCESSING`, `SUCCESS`, `CLIENT_ERROR`, `SERVER_ERROR`). `GET /structured_posts/jobs/{post_creation_job_id}` adds `post_id` (e.g. `t3_1a2b3c`) and `error_message`. `CLIENT_ERROR`: fix the creative and create a new job; `SERVER_ERROR`: retry later — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup)
- The older `POST /profiles/{profile_id}/posts` is "deprecated and is removed in v4"; build on structured posts — [Reddit OpenAPI v3, Create Post](https://ads-api.reddit.com/api/v3/openapi.json)

**Step 4 — Ad** (`POST /ad_accounts/{ad_account_id}/ads`) — [Reddit OpenAPI v3, Create Ad](https://ads-api.reddit.com/api/v3/openapi.json)

| Field | Req. | Notes |
|---|---|---|
| `ad_group_id` | R (schema) | |
| `name` | R (schema) | 3–500 chars |
| `configured_status` | R (schema) | `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED` |
| `post_id` | R in practice (doc text) | Pattern `^t3_`; the guide's standard ad always sends it; not in schema `required` |
| `click_url` | C (doc text) | ≤5,000 chars. "For ads using image, video, or carousel formats, `click_url` must be present. Typically, this value defaults to `destination_url` if not provided." |
| `click_url_query_parameters` | O | ≤14 name/value pairs; values support macros |
| `event_trackers` | O | `{type: CLICK\|VIEW, url}`; approved measurement providers only |
| `preview_expiry` | O | Needed to obtain `preview_url` |
| `profile_id`, `products`, `shopping_creative` | C | Catalog ads only |

- The click URL does not follow later creative changes: "Updating the post referenced by the ad will not reapply this defaulting"; re-set `click_url` with `PATCH /ads/{ad_id}` — [Match destination and click URL](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/match-destination-and-click-url)
- Reddit Max (automated) is a parallel path with different required fields: campaign `type: AUTOMATED`; ad group `type: AUTOMATED` with at least one of `communities`/`interests`/`keywords`/`custom_audience_ids` as seed signals; ad `type: DYNAMIC_CREATIVE_AD_TEMPLATE` with 5–45 `asset_identifiers` (at least 3 headlines and 2 media assets) from the creative asset library — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- v4 (Preview) keeps the same create requirements for manual ad groups (`bid_strategy`, `bid_type`, `campaign_id`, `name`) but restructures responses into `oneOf` shapes and removes `profile_username` — [Upgrading from v3](https://ads-api.reddit.com/docs/v4/guides/versioning/upgrading-from-v3)

#### Pinterest (compact)

All create calls take a JSON **array of 1–30 objects** and need `ads:write` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

- **Campaign** `POST /ad_accounts/{ad_account_id}/campaigns`. R (schema): `name` (≤255), `objective_type` (`AWARENESS`, `CONSIDERATION`, `WEB_CONVERSION`, `CATALOG_SALES`, `VIDEO_COMPLETION`, `APP_INSTALL`, `SALES`, `LEADS`, `CTV_CONSIDERATION`). C: `daily_spend_cap` or `lifetime_spend_cap` (microcurrency) — "For campaign budget optimization, a daily or lifetime spend cap must be set, but not both. For ad group level budgets, this field must be 0 or unset"; `end_time` required for CBO with a lifetime cap. O: `status` (default `ACTIVE`; also `PAUSED`, `ARCHIVED`, `DRAFT`, `DELETED_DRAFT`), `is_campaign_budget_optimization` (**default `true`**), `start_time`/`end_time` (Unix timestamps; start defaults to now), `is_performance_plus`, `is_flexible_daily_budgets`, `intended_promotion_type`, `tracking_urls`, `order_line_id` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Objective change in progress: `WEB_CONVERSION` and `CATALOG_SALES` "are being deprecated and replaced by `SALES` and `LEADS`"; "Legacy objectives remain available until **February 1, 2027**". `WEB_SESSIONS` and `VIDEO_VIEW` are already deprecated (use `VIDEO_COMPLETION`) — [Pinterest OpenAPI 5.32.0, Create campaigns](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- **Ad group** `POST /ad_accounts/{ad_account_id}/ad_groups`. R (schema): `campaign_id`, `name`, `billable_event` (`CLICKTHROUGH`, `IMPRESSION`, `VIDEO_V_50_MRC`). C: `budget_in_micro_currency` ("REQUIRED for non-CBO"); `budget_type` (default `DAILY`; `LIFETIME` requires `end_time`; CBO campaigns allow only `CBO_ADGROUP`); `bid_in_micro_currency` ("REQUIRED for ... AWARENESS/IMPRESSION, CONSIDERATION/CLICKTHROUGH, CATALOG_SALES/CLICKTHROUGH, VIDEO_VIEW/VIDEO_V_50_MRC"); `optimization_goal_metadata.conversion_tag_v3_goal_metadata` (`conversion_tag_id`, `conversion_event` in `CHECKOUT`, `ADD_TO_CART`, `LEAD`, `SIGNUP`, ..., `attribution_windows`, `cpa_goal_value_in_micro_currency`) required for `WEB_CONVERSION`. O: `bid_strategy_type` (`AUTOMATIC_BID`, `MAX_BID`, `TARGET_AVG`), `start_time`/`end_time` (Unix; for non-CBO campaigns for all organizations, CBO only in closed beta), `status`, `placement_group` (default `ALL`; `SEARCH`, `BROWSE`, `OTHER`), `pacing_delivery_type`, `auto_targeting_enabled` (default true), `targeting_spec`, `tracking_urls` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- `targeting_spec` keys: `LOCATION` (ISO country codes and metro codes) and `GEO` (region codes like `US-CA` or postal codes like `US:94103`) — "For each ad group, specify at least one `GEO` or `LOCATION` code"; `MINIMUM_AGE`/`MAXIMUM_AGE` ("18"…"65", max may be "65+"; must be used together; cannot combine with legacy `AGE_BUCKET`); `GENDER` (`male`, `female`, `unknown`); `INTEREST` (interest IDs); `LOCALE`; `APPTYPE`; `AUDIENCE_INCLUDE`/`AUDIENCE_EXCLUDE`. Missing keys mean "all" — [Pinterest OpenAPI 5.32.0, TargetingSpec](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- **Pin (the creative)** `POST /pins` (scopes `boards:read`, `boards:write`, `pins:read`, `pins:write`; pass `?ad_account_id=` when acting through Business Access). Fields: `title` (≤100), `description` (≤800), `link` (≤2,048), `alt_text` (≤500), `board_id`, `media_source`, `is_removable` — "If you set it to `true`, the Pin becomes ad-only and is automatically added to an 'Ad-only Pins' board; so, you do not have to specify a `board_id`". The schema lists no `required` fields for the Pin body; `media_source` variants: `image_url` (R: `url`), `image_base64` (R: `content_type` `image/jpeg` or `image/png`, `data`), `video_id` (R: `media_id`; plus `cover_image_url` or `cover_image_key_frame_time`) — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Video upload: `POST /media` with `media_type: "video"` returns `media_id`, `upload_url`, `upload_parameters`; POST the file to `upload_url` with those parameters; poll `GET /media/{media_id}` until `status` is `succeeded` (`registered`, `processing`, `succeeded`, `failed`); then create the Pin with `source_type: video_id` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- **Ad** `POST /ad_accounts/{ad_account_id}/ads`. R (schema): `ad_group_id`, `creative_type` (`REGULAR` for image, `VIDEO`, `MAX_VIDEO`, `CAROUSEL`, ...), `pin_id`. O: `destination_url`, `cta_types` (enum incl. `LEARN_MORE`, `SHOP_NOW`, `SIGN_UP`, `VISIT_SITE`, ...), `name` (≤255), `status`, `click_tracking_url`, `view_tracking_url`, `tracking_urls` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Keywords are separate entities attached after the ad group exists: `POST /ad_accounts/{ad_account_id}/keywords` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X canonical mapping: headline/post text → Post `text` (and card `DETAILS.title` for the headline under the image); destination URL → card `destination.url`; daily budget → campaign `daily_budget_amount_local_micro` (and optionally the line item's); start/end → line item `start_time`/`end_time`; country, age, gender, interests → one targeting criterion each.
- X: a conversion-optimized website campaign is most likely `objective=WEBSITE_CLICKS` with `goal=WEBSITE_CONVERSIONS` and `primary_web_event_tag`; the docs imply this pairing but never state it in one place, so confirm in the sandbox.
- X: the unified form's CTA button has no equivalent on an X website card (button labels exist only for app cards; video Posts have `video_cta` of `VISIT_SITE`/`WATCH_NOW`). Hide or map the CTA for X.
- X: the unified age range must be snapped to one of X's predefined age buckets, because only a single bucket can be set per line item.
- X: a publish is roughly eight sequential calls plus one call per targeting value (or one batch call); there is no transaction, so the portal needs cleanup on partial failure.
- Reddit canonical mapping (non-CBO, daily budget): campaign `{name, configured_status: PAUSED, objective: CLICKS or CONVERSIONS, is_campaign_budget_optimization: false}`; ad group `{campaign_id, name, bid_strategy, bid_type, bid_value (if not BIDLESS), goal_type: DAILY_SPEND, goal_value, start_time, end_time, conversion_pixel_id, optimization_goal + view_through_conversion_type (conversions), targeting: {geolocations, gender, interests, communities}}`; structured post job with headline, media URL, destination URL and CTA; ad `{ad_group_id, name, post_id, click_url, configured_status}`.
- Reddit: the portal must host creative files at a public URL that Reddit can download, because the structured-post API takes media by URL only.
- Reddit: the unified form's age-range control has no v3 ad-group field to map to; hide or disable it for Reddit.
- Pinterest: for a daily ad-group budget with ad-group dates, send `is_campaign_budget_optimization: false` explicitly, because the default is `true` and ad-group scheduling under CBO is closed beta. Alternatively use CBO with `daily_spend_cap` and campaign-level dates.
- Pinterest: traffic maps to `CONSIDERATION` + `billable_event: CLICKTHROUGH`; conversions currently to `WEB_CONVERSION` with `optimization_goal_metadata`, which must move to `SALES`/`LEADS` before 2027-02-01.

### Gaps
- X: the list of valid `AGE` bucket values is on an "Enumerations" page that the current docs link to but that resolved to the introduction page; only the example value `AGE_21_TO_34` was seen.
- X: the docs describe both a campaign-level and a line-item-level `daily_budget_amount_local_micro` and do not say which one governs when both are set; the earlier notes' statement that budget lives on the line item is only partly reflected in the v12 reference.
- X: whether `end_time` is truly mandatory on line items (marked required, but omitted in the page's own example) needs a sandbox test.
- X: whether the media-library registration step is mandatory before a `media_key` can be used in a card or Post is not stated.
- X: no table maps each `objective` to its allowed `goal`, `bid_strategy` and `pay_by` values; the valid `WEBSITE_CLICKS` + `WEBSITE_CONVERSIONS` pairing is inferred.
- X: character limit for the card `DETAILS.title` and for Post `text` is not given on the pages read.
- Reddit: the schema does not mark `goal_type`, `goal_value`, `start_time`, `conversion_pixel_id` or `post_id` as required; the guides always send them. Whether the API rejects a non-CBO ad group without `goal_type`/`goal_value` was not stated.
- Reddit: whether `targeting.geolocations` is mandatory is not stated (schema: optional).
- Reddit: the Max campaign setup guide was not read in detail.
- Pinterest: which fields `SALES`/`LEADS` campaigns require on the ad group (the replacement for `WEB_CONVERSION` metadata) was not read; the objective-simplification guide page was not opened.
- Pinterest: the spec gives no `required` list for Pin creation; in practice a media source and either a board or `is_removable: true` are needed, but that is inferred from descriptions.

---

## 4. Creative constraints the form must validate

### Takeaway
X's documented limits are: card images at most 3 MB, at least 800 px wide, 1:1 or 1.91:1, in BMP, JPEG or PNG; video in MP4 or MOV, 16:9 or 1:1 for website cards, up to 512 MB and 20 minutes for non-Premium accounts; video title 70 and description 200 characters.
Reddit's API description gives text limits for body, captions and names but no headline length and no file specs, and the help-centre spec pages could not be read, so Reddit file limits here are secondary and conflicting. Pinterest's limits are confirmed from the spec and the help centre: title 100, description 800, link 2,048 characters; PNG/JPEG images; MP4/MOV/M4V video of 4 seconds to 15 minutes up to 2 GB.

### Cited Findings

#### X
- Card images: "Images must be 3MB or less and have a width of at least 800px"; website cards support 1:1 and 1.91:1; formats ".bmp, .jpeg, and .png" — [X Ads creatives overview, Cards](https://docs.x.com/x-ads-api/creatives)
- Card video aspect ratios: Video Website 16:9 and 1:1 — [X Ads creatives overview, Cards](https://docs.x.com/x-ads-api/creatives)
- Promoted video: "Uploaded video should be either mp4 or mov"; limits "up to 20 minutes and 512 MB by default, or up to 6 hours and 16 GB for X Premium / verified accounts"; minimum duration 0.5 seconds; poster images PNG or JPG — [X Ads creatives overview, Promoted Video](https://docs.x.com/x-ads-api/creatives); [X media size and duration limits](https://docs.x.com/x-api/media/introduction)
- Images attached directly to a Post (not a card): 5 MB maximum; JPG, PNG, GIF, WEBP; animated GIF 15 MB — [X media size and duration limits](https://docs.x.com/x-api/media/introduction)
- Recommended video encoding: H264 High Profile, 30 or 60 FPS, 1280×720 / 720×1280 / 720×720, AAC LC audio, aspect ratio 16:9 or 1:1; hard limits include aspect ratio between 1:3 and 3:1 and 60 FPS or less — [X media best practices](https://docs.x.com/x-api/media/quickstart/best-practices)
- Text limits: card `name` ≤80; Post `name` ≤80; `video_title` ≤70; `video_description` ≤200; campaign `name` ≤255; line item `name` 1–255 — [X Ads creatives reference](https://docs.x.com/x-ads-api/creatives/reference); [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference)
- A Post can hold "up to 4 images, 1 animated GIF, or 1 video", never a mix; card details become publicly visible once posted — [X Ads creatives reference, POST tweet](https://docs.x.com/x-ads-api/creatives/reference); [X Ads creatives overview](https://docs.x.com/x-ads-api/creatives)

#### Reddit
- From the API description: entity `name` 3–500 chars; post `body` ≤40,000 chars; carousel `caption` ≤180 chars; `click_url` ≤5,000 chars; ≤14 click-URL query parameters; `supplementary_text` tip "Limit to 100 characters"; `display_url` must match the destination domain; CTA must be one of the 24 enum strings; `headline` has **no** `maxLength` for image, video, text or carousel creatives (promoted-post `headline` has `maxLength: 2000`) — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Carousel: the setup guide says "Between 2–7 creatives must be added", while the schema allows 1–40 `carousel` items — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup); [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Video is mandatory for video-view campaigns: "Only video ads can serve in video view campaigns" — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- The API description points to Reddit's own spec pages for files: image `https://business.reddithelp.com/s/article/image-ad-specifications`, video `https://business.reddithelp.com/s/article/video-ad-specifications`, carousel and free-form equivalents — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- [Snippet, conflicting] Third-party guides: image max 3 MB (one says 10 MB); recommended sizes 1080×1080 (1:1), 1080×1350 (4:5), 1440×1080 (4:3), 1920×1080 (16:9); video `.mp4`/`.mov`, max 1 GB, duration "up to 30 seconds" in one guide and "up to 15 min" in another — [moda.app Reddit ad specs](https://moda.app/resources/sizes/reddit-ad-specs); [Dribbble Reddit ad specs](https://dribbble.com/resources/guides/reddit-ad-specs); [admakeai Reddit ads specs](https://admakeai.com/blog/reddit-ads-specs)
- AI disclosure: from v4 (date TBD, "by the end of 2026") structured posts and creative assets gain a `self_discloser` field; on v3 Reddit "may still detect AI-generated or AI-edited ad assets and show an 'AI Info' label" — [AI disclosure tools, 2026-11-12](https://ads-api.reddit.com/docs/blog/ai-disclosure-tools-announcement)

#### Pinterest
- Pin text limits from the spec: `title` ≤100, `description` ≤800, `alt_text` ≤500, `link` ≤2,048; campaign and ad `name` ≤255; tracking URLs up to three per event type, each ≤2,000 chars — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Standard image ad: ".PNG or .JPEG"; max file size 20 MB (desktop) / 32 MB (in-app); recommended 2:3 aspect ratio (1000×1500 px), taller may be cropped; title up to 100 chars (first 40 may show), description up to 800 — [Pinterest product specs](https://help.pinterest.com/en/business/article/pinterest-product-specs)
- Standard-width video ad: .MP4, .MOV or .M4V; H.264 or H.265; up to 2 GB; 4 seconds to 15 minutes (6–15 seconds recommended); aspect ratio "shorter than 1:2 (width:height), taller than 1.91:1", with 1:1, 2:3, 4:5 or 9:16 recommended. Max-width video cannot be taller than 1:1 — [Pinterest product specs](https://help.pinterest.com/en/business/article/pinterest-product-specs)
- Pins can carry AI declarations: `ai_disclosures.values` of `AI_MODIFIED`, `SYNTHETIC_PERFORMER` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: validate against the stricter card limits (3 MB, 800 px wide, 1:1 or 1.91:1) when the ad uses a website card, since the 5 MB limit applies only to media attached straight to a Post.
- Reddit: until the help-centre numbers are confirmed, validate headline at the commonly cited 300 characters only as a soft warning and rely on the structured-post job's `CLIENT_ERROR` / `error_message` for hard failures.

### Gaps
- X: Post text length and website-card title length are not stated on the pages read (the well-known 280-character Post limit was not confirmed from a source in this research).
- Reddit: headline character limit, image and video file types, sizes, aspect ratios and durations could not be confirmed from a primary source (help centre is JavaScript-only; the API description has no limits). This is the largest open item for the Reddit form schema.
- Pinterest: whether the 100/800 limits differ for ads versus organic Pins was not checked beyond the help page.

---

## 5. Targeting lookup endpoints and audience-size estimation

### Takeaway
X provides lookup endpoints per targeting type (locations, interests, languages, platforms, devices, conversations, events), a keyword and handle suggestion endpoint, and an audience-size estimate that returns a min–max range.
Reddit exposes lookup endpoints for communities (list, search, suggestions), geolocations, interests, keywords (suggestions and validation), devices, carriers and languages, plus an audience-and-delivery estimate and a bid suggestion. Pinterest exposes one generic targeting-options endpoint per targeting type plus audience sizing, delivery estimates and bid floors.

### Cited Findings

#### X
- Lookups (all under `https://ads-api.x.com/12/targeting_criteria/`): `locations` (params `location_type` in `COUNTRIES`, `REGIONS`, `METROS`, `CITIES`, `POSTAL_CODES`; `country_code`; `q`; returns `name`, `country_code`, `location_type`, `targeting_value`), `interests` (param `q`; returns `name`, `targeting_value`), `languages`, `platforms`, `platform_versions`, `devices`, `network_operators`, `conversations`, `events`, `app_store_categories`, `tv_markets`, `tv_shows` — [X Ads campaign-management reference, Targeting Options](https://docs.x.com/x-ads-api/campaign-management/reference)
- "We recommend that you refresh all data weekly" because targeting values change — [X Ads campaign-management reference, Targeting Criteria](https://docs.x.com/x-ads-api/campaign-management/reference)
- Suggestions: `GET /12/accounts/:account_id/targeting_suggestions` with `suggestion_type` (`KEYWORD` or `USER_ID`) and `targeting_values` (seed), up to 50 results — [X Ads campaign-management reference, Targeting Suggestions](https://docs.x.com/x-ads-api/campaign-management/reference)
- Audience size: `POST /12/accounts/:account_id/audience_estimate`, JSON body with a `targeting_criteria` array (same fields as targeting criteria; at least one primary criterion); returns `audience_size: {min, max}` — [X Ads campaign-management reference, Audience Estimate](https://docs.x.com/x-ads-api/campaign-management/reference)
- Limits per line item: up to 2,000 locations, 100 interests, 1,000 keywords, one event, one age bucket. Location, platform and gender work on all placements; interests are not available on search placement — [X Ads campaign management, Targeting](https://docs.x.com/x-ads-api/campaign-management)
- Valid placement combinations per product type: `GET /12/line_items/placements` — [X Ads campaign-management reference, Line Item Placements](https://docs.x.com/x-ads-api/campaign-management/reference)

#### Reddit
All `adsread`; rate-limit group `ads-targeting-taxonomy` unless noted — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)

| Need | Endpoint | Params → response |
|---|---|---|
| Communities by name | `GET /targeting/communities` | `names` (comma-separated exact names) → `id` (`t5_`), `name`, `subscriber_count`, `categories`, `description`, `icon_url` |
| Community search | `GET /targeting/communities/search` | `query` (name or topic) → same shape |
| Community suggestions | `GET /targeting/communities/suggestions` | `names` (topics), `website_url` → same shape |
| Locations | `GET /targeting/geolocations` | `country` (ISO alpha-2), `cities_search`, `postal_code` → `id`, `name`, `country`, `region`, `city`, `dma`, `postal_code` |
| Location validation | `POST /targeting/geolocations_validations` | `geolocation_ids` (1–20,000; examples `"US"`, `"US-CA"`, `"US-90210"`, `"662"`, `"GB:2641599"`) or `cities` → per-item `geolocation` or `error_message` |
| Interests | `GET /targeting/interests` | → `id`, `name`, `category` |
| Keyword suggestions | `POST /targeting/keyword_suggestions` | `seed_keywords` (1–1,000) → `keyword`, `monthly_views` |
| Keyword validation | `POST /targeting/keyword_validations` | `keywords` (≤1,000) → `keyword`, `is_brand_safe` |
| Devices / carriers / languages | `GET /targeting/devices`, `/targeting/carriers`, `/targeting/languages` | reference lists |

- Audience and delivery estimate: `POST /ad_accounts/{ad_account_id}/forecasting/audience_and_delivery_estimates` with `objective`, either campaign-level `goal_value` or ad-group goal values, and exactly one `ad_group_configs` item. Returns `total_audience_size`, `target_audience_range {min, max}` ("fixed 30-day period") and weekly `delivery_estimates` ranges for `impressions`, `clicks`, `video_views`, `conversions`, `reach`, `installs`. Limit 10 requests per 60 seconds — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Bid suggestion: `POST /forecasting/bid_suggestions` with `bid_type`, `targeting` (and optional `attribution_type`) returns a suggested range including `min_bid_value` (microcurrency) — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Campaign Planner forecast: `POST /ad_accounts/{ad_account_id}/campaign_planning/forecasts` (`campaign_objective`, `goal_type`, `goal_value`, `start_time`, `end_time`, bid fields, `targeting`) returns `audience`, `current_plan_projections` and budget/reach `curves`. "A value accepted for forecasting is not automatically supported by Campaign Management." — [Forecast campaign delivery](https://ads-api.reddit.com/docs/v3/guides/programs/forecasts/forecast-campaign-delivery)

#### Pinterest
- `GET /resources/targeting/{targeting_type}` with `targeting_type` in `APPTYPE`, `GENDER`, `LOCALE`, `AGE_BUCKET`, `LOCATION`, `GEO`, `INTEREST`, `KEYWORD`, `AUDIENCE_INCLUDE`, `AUDIENCE_EXCLUDE`; returns code→label maps (e.g. `"GR": "Greece"`, metro codes). `GET /resources/targeting/interests/{interest_id}` for interest detail; `GET /terms/related` and `/terms/suggested` for keyword ideas; `GET /ad_accounts/{ad_account_id}/keywords/metrics` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- `POST /ad_accounts/{ad_account_id}/ad_groups/audience_sizing` (`targeting_spec`, `objective_type`, `placement_group`, `keywords`, `auto_targeting_enabled`): "estimates the number of people you may be able to reach per month"; does not account for bid, budget or schedule. `POST /ad_accounts/{ad_account_id}/campaigns/delivery_estimates` and `POST /ad_accounts/{ad_account_id}/bid_floor` also exist — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: location and interest values are opaque IDs (for example a hex string for a city), so the portal needs its own cached mapping from ISO country codes and its unified interest list to X `targeting_value`s, refreshed weekly.
- Reddit: country targeting is a geolocation ID equal to the ISO code (the validation example includes `"US"`); validate user picks with `geolocations_validations` before creating the ad group.

### Gaps
- X: the age bucket enumeration could not be read (see section 3 gaps); there is no age lookup endpoint in the targeting options list.
- Reddit: whether `GET /targeting/interests` and `/targeting/geolocations` return the full list unpaginated was not checked.

---

## 6. Budget rules and minimums; currency units

### Takeaway
X also uses micro-units of the funding instrument's currency (`*_local_micro`), exposes minimum and maximum bids per currency through a bidding-rules endpoint, and documents no minimum daily budget.
Reddit and Pinterest both express money as integer microcurrency (1 unit of account currency = 1,000,000) in the ad account's currency. Reddit documents bid bounds but not a minimum daily budget in the API material; Pinterest exposes bid floors by endpoint and documents no fixed minimum budget in the spec.

### Cited Findings

#### X
- "The value of a currency is represented in micros. For USD, $5.50 is encoded as 5.50*1e6, or 5,500,000"; currency is that of the funding instrument. Some currencies have no decimals (`JPY`, `KRW`, `CLP`, `VND`) or three (`KWD`, `BHD`, `IQD`, `TND`), but micros apply to all — [X Ads API currency](https://docs.x.com/x-ads-api/fundamentals/currency)
- Budget fields: campaign `daily_budget_amount_local_micro` ("required for most Funding Instrument types") and `total_budget_amount_local_micro`; line item `daily_budget_amount_local_micro` and `total_budget_amount_local_micro`. A line item's total "cannot exceed the total budget for its parent campaign", and its bid "should not exceed" the campaign's daily or total budget, or the campaign may become unservable — [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference); [X Ads campaign management, Ad groups FAQ](https://docs.x.com/x-ads-api/campaign-management)
- Bid bounds by currency: `GET /12/bidding_rules?currency=USD` returns `minimum_cpe_bid_local_micro`, `maximum_cpe_bid_local_micro`, `minimum_denomination` (USD example: 10000, 1000000000, 10000) — [X Ads campaign-management reference, Bidding Rules](https://docs.x.com/x-ads-api/campaign-management/reference)
- Pacing: standard delivery (even spend through the day) is the default; `standard_delivery=false` on the line item gives accelerated delivery. `TARGET` bidding keeps the daily average within 20% of the stated bid — [X Ads campaign management, Budget Pacing and Target Bidding](https://docs.x.com/x-ads-api/campaign-management)

#### Reddit
- `goal_value`, `bid_value`, `spend_cap` are microcurrency; the forecasting guide notes a placeholder that "represents 1,000 units of the account currency, or $1,000 for a USD account" — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Forecast campaign delivery](https://ads-api.reddit.com/docs/v3/guides/programs/forecasts/forecast-campaign-delivery)
- Budget type is `goal_type`: `DAILY_SPEND` or `LIFETIME_SPEND`. For CBO, `LIFETIME_SPEND` requires `end_time` and forbids `spend_cap`; `DAILY_SPEND` allows `end_time: null` and a separate lifetime `spend_cap` — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Bid bounds: CPM `bid_value` "must be between $3.50 and $100 USD"; `TARGET_CPX` non-CBO at least `1000000` microcurrency, CBO/Max at least `100000` and lower than campaign `goal_value`; a non-null CBO `bid_value` "must be lower than `goal_value` and meet the current CBO minimum" — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Account currency comes from the ad account (`currency`); funding-instrument billing currencies are `USD`, `GBP`, `CAD`, `EUR`, `AUD`, `NZD`, `SGD`, `BRL` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- [Snippet] Third-party guides consistently cite a US$5 minimum daily budget for standard campaigns, and one cites a US$20 daily minimum for Max campaigns — [stackmatix Reddit ads minimum spend](https://www.stackmatix.com/blog/reddit-ads-minimum-spend); [Single Grain Reddit ads cost](https://www.singlegrain.com/blog-posts/reddit-ads-cost-budget/)

#### Pinterest
- "A microcurrency unit is 10^(-6) of the standard unit of currency selected in the advertiser's profile"; applies to `daily_spend_cap`, `lifetime_spend_cap`, `budget_in_micro_currency`, `bid_in_micro_currency` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Budget placement: CBO campaigns hold the budget (`daily_spend_cap` or `lifetime_spend_cap`, not both; ad groups use `budget_type: CBO_ADGROUP`; max 70 ad groups); non-CBO ad groups hold `budget_in_micro_currency` with `budget_type` `DAILY` or `LIFETIME` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Minimum bids are queried, not fixed: `POST /ad_accounts/{ad_account_id}/bid_floor` returns floors in microcurrency for a given configuration — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: `bid_strategy=AUTO` avoids having to collect a bid from the user in the unified form.
- The unified form should hold budgets as decimal amounts in the account currency and convert to micros per platform at publish time (Reddit and Pinterest both ×1,000,000).

### Gaps
- X: no minimum daily or total budget is documented on the pages read.
- Reddit: no primary source for the minimum daily or lifetime budget, nor the "current CBO minimum"; rely on the API's 400 `fields` errors.
- Pinterest: no documented minimum budget found in the spec.

---

## 7. Validation or dry-run before publish; how errors are returned

### Takeaway
X has no validate-only flag in the pages read either; it offers `DRAFT` and `PAUSED` statuses, a separate sandbox host where nothing serves, Post previews, and errors with machine-readable codes that name the offending parameter.
Neither Reddit nor Pinterest offers a validate-only flag on create calls in the material read; the safe pattern is to create entities paused (Reddit) or as drafts/paused (Pinterest), use the targeting validation and estimate endpoints first, and parse structured errors.

### Cited Findings

#### X
- Sandbox: same API at `ads-api-sandbox.x.com`; "Campaigns created via the sandbox will not be served to users"; sandbox-only endpoints create test accounts and funding instruments — [X Ads API sandbox](https://docs.x.com/x-ads-api/fundamentals/sandbox)
- Staging on production: `entity_status` accepts `DRAFT` and `PAUSED` on campaigns and line items; list calls take `with_draft=true` — [X Ads campaign-management reference](https://docs.x.com/x-ads-api/campaign-management/reference)
- Previews: `GET /12/accounts/:account_id/tweet_previews?tweet_ids=...&tweet_type=DRAFT|PUBLISHED|SCHEDULED` returns an iframe per Post (up to 200 IDs); draft Posts exist at `POST /12/accounts/:account_id/draft_tweets` — [X Ads creatives reference, Tweet Previews](https://docs.x.com/x-ads-api/creatives/reference)
- Error format: non-2xx status plus `{"errors": [{"code": "INVALID_PARAMETER", "message": "...", "parameter": "start_time", "details": "...", "value": ""}], "request": {"params": {...}}}`. Codes are CAPS_CASE constants (e.g. `INVALID_PARAMETER`, `EXCLUSIVE_PARAMETERS`, `FEATURE_NOT_AVAILABLE`, `FUNDING_INSTRUMENT_NOT_FOUND`, `DUPLICATE_TWEET`). Some errors return non-JSON bodies, in which case the HTTP code governs — [X Ads API error codes and responses](https://docs.x.com/x-ads-api/fundamentals/error-codes-and-responses)
- Batch endpoints "fail or succeed together as a group" and preserve item order in responses — [X Ads campaign-management reference, batch targeting criteria](https://docs.x.com/x-ads-api/campaign-management/reference)
- Rate-limit and outage handling: on 429 read `x-rate-limit-reset`; on 503 read `retry-after` — [X Ads analytics, Best Practices](https://docs.x.com/x-ads-api/analytics)

#### Reddit
- No dry-run or validate-only parameter appears on the campaign, ad group, post or ad create operations — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Pre-checks available: `POST /targeting/geolocations_validations`, `POST /targeting/keyword_validations`, the forecasting endpoints, and creating with `configured_status: PAUSED` ("Keep the entities paused until you're ready to activate them") — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Forecast campaign delivery](https://ads-api.reddit.com/docs/v3/guides/programs/forecasts/forecast-campaign-delivery)
- Preview: set `preview_expiry` (within the next 30 days) via `PATCH /ads/{ad_id}`, then read `preview_url` and `post_url` from `GET /ads/{ad_id}`; "it may take up to 20 minutes for your ad to appear on your preview link"; the first time, the test URL must be generated in Ads Manager — [Preview an ad](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/preview-an-ad)
- Error body: `{"error": {"code": <int>, "message": "<text>", "fields": [{"field": "...", "message": "..."}]}}` (`fields` on 400s). HTTP codes: 400 invalid request, 401 bad or missing token, 403 insufficient scope or permission, 404 not found, 429 rate limited, 5XX server error; from Q4 2027 a retired version returns `410 Gone` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Reddit versioning](https://ads-api.reddit.com/docs/v4/guides/versioning)
- Creative errors arrive asynchronously on the post job (`status: CLIENT_ERROR`, `error_message`) — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)

#### Pinterest
- Entities accept `status: DRAFT`; several campaign fields are "immutable unless the campaign is in draft status", so drafts are the documented way to stage a campaign — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Batch writes return HTTP 200 with an `items` array (one result per submitted object), so per-item failures must be read from the body, not the status code; top-level errors are `{"code": <int>, "message": "<text>"}` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Preview endpoints exist: `POST /ad_accounts/{ad_account_id}/ad_previews` (preview from a Pin or image) — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- A sandbox host exists (`api-sandbox.pinterest.com`), and `DELETE /ad_accounts/{ad_account_id}/sandbox` clears sandbox ads data — [Pinterest auth guide](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/); [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: the sandbox is the closest thing to a dry run, but it needs sandbox accounts and funding instruments, so it suits integration tests rather than per-publish validation.
- Because Reddit's chain is four separate calls with no transaction, the portal needs compensation logic (archive the campaign and ad group if the post job or ad creation fails).

### Gaps
- X: whether the sandbox accepts OAuth 2.0 tokens the same way as production was not stated.
- Reddit: the list of numeric error codes is not published in the material read.
- Pinterest: the exact per-item shape (`data` / `exceptions`) of batch results was not expanded.

---

## 8. Publishing and status: paused versus active creation, review status, polling

### Takeaway
X uses `entity_status` (`ACTIVE`, `PAUSED`, `DRAFT`) on campaigns and line items with a default of `ACTIVE` for campaigns, reports servability through `servable` and `reasons_not_servable`, and shows review outcome as `approval_status` on the promoted Post.
Reddit separates what the advertiser set (`configured_status`) from what is actually happening (`effective_status`, including `PENDING_APPROVAL` and `REJECTED` with a `rejection_reason`); review "may take up to 48 business hours". Pinterest separates entity `status` from `summary_status` and exposes ad `review_status` with `rejected_reasons`.

### Cited Findings

#### X
- Campaign `entity_status` defaults to `ACTIVE`; possible values `ACTIVE`, `DRAFT`, `PAUSED`. The step-by-step flow creates the line item `PAUSED` and activates it last with a `PUT` — [X Ads campaign-management reference, POST campaigns](https://docs.x.com/x-ads-api/campaign-management/reference); [X Ads campaign management, step-by-step](https://docs.x.com/x-ads-api/campaign-management)
- Campaign responses include `servable` (boolean), `reasons_not_servable` (example: `PAUSED_BY_ADVERTISER`, `INCOMPLETE`) and `effective_status` (examples `UNKNOWN`, `RUNNING`) — [X Ads campaign-management reference, campaign example response](https://docs.x.com/x-ads-api/campaign-management/reference)
- Promoted Post responses include `approval_status` (example `ACCEPTED`) and `entity_status`; poll `GET /12/accounts/:account_id/promoted_tweets` — [X Ads campaign-management reference, Promoted Tweets](https://docs.x.com/x-ads-api/campaign-management/reference)
- Through X's own MCP server "campaigns and line items are always created **PAUSED**" — [X Ads MCP](https://docs.x.com/x-ads-api/mcp)
- Deleted entities remain readable with `with_deleted=true` — [Making authenticated requests](https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests)

#### Reddit
- `configured_status` (writable): `ACTIVE`, `PAUSED`, `ARCHIVED`, `DELETED`. The campaign schema default is `ACTIVE`, so send `PAUSED` explicitly to create paused; activate later with `PATCH /campaigns/{campaign_id}`, `PATCH /ad_groups/{ad_group_id}`, `PATCH /ads/{ad_id}` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- `effective_status` (read-only) on ads: `ACTIVE`, `AD_GROUP_PAUSED`, `ARCHIVED`, `CAMPAIGN_PAUSED`, `COMPLETED`, `DELETED`, `MISSING_PERMISSIONS`, `PAUSED`, `PENDING_APPROVAL`, `PENDING_BILLING_INFO`, `PENDING_ID_VERIFICATION`, `PROCESSING`, `REJECTED`; ad groups add `INVALID_DATA_SOURCE`. Ads and ad groups also return `delivery_status` (array of strings) — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Review: "After building your ad, it will be reviewed. This process may take up to 48 business hours. Check your ad's status and rejection reason with `Get Ad`." `rejection_reason` is a long enum (e.g. `BROKEN_URL`, `CAPITALIZATION`, `DISPLAY_URL`, `DECEPTIVE`, ...) — [Set up a Standard campaign](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-setup); [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Polling: `GET /ads/{ad_id}` or `GET /ad_accounts/{ad_account_id}/ads` (read group: 400 requests per 60 seconds). Enum values can be added to a stable version without notice, so unknown statuses must be tolerated — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Reddit versioning](https://ads-api.reddit.com/docs/v4/guides/versioning)

#### Pinterest
- Writable `status`: `ACTIVE`, `PAUSED`, `ARCHIVED`, `DRAFT`, `DELETED_DRAFT`; campaign default is `ACTIVE`. Read-only `summary_status` on campaigns and ad groups: `RUNNING`, `PAUSED`, `NOT_STARTED`, `COMPLETED`, `ADVERTISER_DISABLED`, `ARCHIVED`, `DRAFT`, `DELETED_DRAFT` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Ads: `review_status` (`PENDING`, `APPROVED`, `REJECTED`, `OTHER`), `rejected_reasons` (enum, e.g. `LANDING_PAGE`, `IMAGE_LOW_QUALITY`, `CAPS_AND_SYMBOLS`), `rejection_labels` (text), and `summary_status` (`APPROVED`, `PAUSED`, `PENDING`, `REJECTED`, `ADVERTISER_DISABLED`, `ARCHIVED`, `DRAFT`, `DELETED_DRAFT`). Poll `GET /ad_accounts/{ad_account_id}/ads/{ad_id}` or list ads — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: always send `entity_status=PAUSED` explicitly on campaign and line item creation, because the campaign default is `ACTIVE`.
- A common portal status model can be derived: draft/paused → in review → live → rejected (with reason) → completed, mapped from Reddit `effective_status` and Pinterest `review_status` + `summary_status`.

### Gaps
- X: the full enumerations for `approval_status`, `effective_status` and `reasons_not_servable`, and any review-time expectation, are not on the pages read.
- Reddit: no webhook for review outcomes was found; polling is the only documented method.
- Pinterest: no review-time SLA is given in the spec.

---

## 9. Editing: fields that are immutable after creation

### Takeaway
On X the campaign's funding instrument and the line item's objective, product type and placements are absent from the update parameters, promoted Posts cannot be updated at all, and a published Post's content cannot be changed through the Ads API.
On Reddit the structural choices lock at creation or publish (objective, campaign type, CBO toggle, optimization goal, attribution type, Pixel, special category), and a published creative cannot be edited at all apart from `allow_comments`; changing a headline, URL or media means creating a new post and re-pointing the ad. On Pinterest the structural fields are editable only while the entity is a draft.

### Cited Findings

#### X
- Updates use `PUT`: "When updating data with HTTP PUT, only the specified fields will be updated. You can un-set an optional value by specifying the parameter with an empty string" — [Making authenticated requests](https://docs.x.com/x-ads-api/fundamentals/making-authenticated-requests)
- `PUT /12/accounts/:account_id/campaigns/:campaign_id` accepts only `name`, `entity_status`, `daily_budget_amount_local_micro`, `total_budget_amount_local_micro`, `budget_optimization`, `purchase_order_number`, `standard_delivery`; `funding_instrument_id` is not in the list — [X Ads campaign-management reference, PUT campaigns](https://docs.x.com/x-ads-api/campaign-management/reference)
- `PUT /12/accounts/:account_id/line_items/:line_item_id` accepts `name`, `entity_status`, `start_time`, `end_time`, `bid_amount_local_micro`, `bid_strategy`, `goal`, `pay_by`, budgets, `audience_expansion`, `frequency_cap`, `duration_in_days`, `advertiser_domain`, `categories`, app identifiers; `objective`, `product_type`, `placements`, `campaign_id` and `primary_web_event_tag` are not in the list. `pay_by` "can only be modified for line items using the `APP_INSTALLS` objective" — [X Ads campaign-management reference, PUT line_items](https://docs.x.com/x-ads-api/campaign-management/reference)
- "It is not possible to update (PUT) promoted Tweet entities"; remove with `DELETE` and attach another Post — [X Ads campaign-management reference, Promoted Tweets](https://docs.x.com/x-ads-api/campaign-management/reference)
- The only Post update in the Ads API is its internal `name` (`PUT /12/accounts/:account_id/tweets/:tweet_id/name`) — [X Ads creatives reference, Tweets](https://docs.x.com/x-ads-api/creatives/reference)

#### Reddit
- "`objective` and `type` are set at creation. A Standard campaign cannot be converted to a Max campaign later." "`optimization_goal` cannot be changed later. The campaign's `conversion_pixel_id` and `view_through_conversion_type` cannot be changed after publishing." "The CBO toggle cannot be changed after publishing." — [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Also fixed after publishing: campaign `special_ad_categories`, `is_campaign_budget_optimization`, CBO `goal_type`; ad-group `optimization_goal` ("This can't be changed later"); ad `type` and campaign `type` are immutable on PATCH — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Doc inconsistency: the `PATCH /campaigns/{campaign_id}` schema still lists `objective` as a property even though the matrix says it is set at creation — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Editable on campaigns via PATCH: `name`, `configured_status`, `goal_value`, `funding_instrument_id`, `spend_cap`, `bid_strategy`, `bid_type`, `bid_value`, `start_time`, `end_time`, `schedule`, `invoice_label`; "Budget amounts and bid settings have separate update rules. See `Update Campaign`" — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Campaign objective matrix](https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix)
- Creative: `PATCH /structured_posts/{post_id}` — "Only `allow_comments` can be updated on an existing structured post. To change the headline, link, or media assets, use `Create Structured Post Creation Job`." The ad's `post_id`, `ad_group_id`, `click_url`, `name`, `configured_status` are patchable — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)

#### Pinterest
- Campaign fields "immutable unless the campaign is in draft status": `is_campaign_budget_optimization`, `is_performance_plus`, `is_automated_campaign`, `is_top_of_search`, `intended_promotion_type`; "You can only update objectives for draft campaigns" — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Ad group: "For update, only draft ad groups may update billable event" and budget type. Ad: `pin_id` "may only be updated for draft ads" — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Updates are batch `PATCH` calls on the same collection paths (`/campaigns`, `/ad_groups`, `/ads`); to clear a campaign `end_time` send `-1` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: "edit creative" means create a new card and Post, attach it with `promoted_tweets`, and delete the old promoted Post; "change targeting" means adding and deleting individual targeting criteria.
- The portal's edit screen should grey out objective, optimization goal, attribution setting and Pixel for Reddit after first publish, and should implement "edit creative" on Reddit as create-new-post then `PATCH /ads/{ad_id}` with the new `post_id` and `click_url` (which presumably triggers re-review).

### Gaps
- X: immutability of `objective`, `product_type` and `placements` is inferred from their absence in the PUT parameter list; the docs do not state it in words.
- Reddit: the "separate update rules" for budget and bid changes (e.g. limits on how often or how far a budget can change) sit in the Update Campaign / Update Ad Group field descriptions and were not fully extracted.
- Reddit: whether swapping `post_id` on a live ad resets review status is not stated.

---

## 10. Tracking: reporting endpoints, metrics, levels, granularity, attribution, freshness

### Takeaway
X has a synchronous stats endpoint (7-day range, 20 entities per call, no breakdowns) and asynchronous jobs (90 days, one breakdown), returning raw counts by metric group; click rate and cost per click must be computed by the caller, and no attribution-window parameter is documented.
Reddit has one synchronous, paginated reporting call (`POST /ad_accounts/{id}/reports`) with hourly-or-coarser granularity, 24 months of history and data that "may take up to 6 hours to stabilize". Pinterest has synchronous analytics endpoints per entity level (90 days back) and an asynchronous report job (914 days back), with caller-selectable attribution windows.

### Cited Findings

#### X
- Synchronous: `GET /12/stats/accounts/:account_id`. All required: `entity` (`ACCOUNT`, `FUNDING_INSTRUMENT`, `CAMPAIGN`, `LINE_ITEM`, `PROMOTED_TWEET`, `PROMOTED_ACCOUNT`), `entity_ids` (up to 20), `start_time`, `end_time` (ISO 8601, whole hours, end exclusive), `granularity` (`HOUR`, `DAY`, `TOTAL`), `metric_groups`, `placement` (one of `ALL_ON_TWITTER`, `SPOTLIGHT`, `TREND` per request). Maximum range 7 days — [X Ads analytics, Synchronous Analytics](https://docs.x.com/x-ads-api/analytics)
- Asynchronous: `POST /12/stats/jobs/accounts/:account_id` (same parameters plus optional `segmentation_type`) → poll `GET /12/stats/jobs/accounts/:account_id?job_ids=...` (up to 200 IDs) until `status: SUCCESS` → download the gzip JSON from `url`. Range up to 90 days non-segmented, 45 days segmented; limit is 100 concurrent jobs per account — [X Ads analytics, Asynchronous Analytics](https://docs.x.com/x-ads-api/analytics)
- Sync versus async limits: sync is rate-limited per user at 250 requests per 15 minutes — [X Ads analytics, Synchronous vs. Asynchronous](https://docs.x.com/x-ads-api/analytics)
- Metric groups and core metrics: `ENGAGEMENT` (`impressions`, `engagements`, `clicks`, `url_clicks`, `likes`, `retweets`, `replies`, `follows`, `card_engagements`, `carousel_swipes`), `BILLING` (`billed_charge_local_micro` = spend in micros, `billed_engagements`), `VIDEO` (`video_total_views`, `video_views_25/50/75/100`, `video_3s100pct_views`, `video_6s_views`, `video_15s_views`, `video_content_starts`, `video_cta_clicks`), `WEB_CONVERSION` (`conversion_purchases`, `conversion_sign_ups`, `conversion_site_visits`, `conversion_downloads`, `conversion_custom`, `conversion_add_to_carts`, `conversion_checkouts_initiated`, ... each a JSON object with count, sale amount and order quantity), `MOBILE_CONVERSION`. Values are arrays (one element per time bucket) — [X Ads analytics, Metrics and Segmentation](https://docs.x.com/x-ads-api/analytics)
- CTR, CPC, CPM and CPA are not returned; they are derived: Click Rate = `clicks/impressions`, cost per link click = `billed_charge_local_micro/clicks`, CPM = `billed_charge_local_micro/impressions/1000` — [X Ads analytics, Metrics by Objective](https://docs.x.com/x-ads-api/analytics)
- `DAY` granularity requires start and end aligned to midnight in the account's time zone — [X Ads analytics, Request Options](https://docs.x.com/x-ads-api/analytics)
- Segmentation (async only, one dimension per job): "As of September 2026, only the following segmentation types are enabled": `AGE`, `GENDER`, `METROS`, `REGIONS`, `PLATFORMS`, `CONVERSION_TAGS` — [X Ads analytics, Segmentation](https://docs.x.com/x-ads-api/analytics)
- Freshness: non-segmented data "should be available within seconds"; early values are estimates and "Metrics are finalized after 24 hours, with the exception of spend data"; `billed_charge_local_micro` is an estimate for up to 3 days and billing is processed for up to 14 days. Segmented data can lag up to 1 hour — [X Ads analytics, FAQs and Best Practices](https://docs.x.com/x-ads-api/analytics)
- Which entities to pull: `GET /12/stats/accounts/:account_id/active_entities` (required `entity`, `start_time`, `end_time`) returns `entity_id`, `activity_start_time`, `activity_end_time`, `placements` for entities whose metrics changed. Reach and frequency: `GET /12/stats/accounts/:account_id/reach/campaigns` — [X Ads analytics, Active Entities](https://docs.x.com/x-ads-api/analytics)
- X's own guidance: pull at `LINE_ITEM` and `PROMOTED_TWEET` level with `HOUR` granularity and roll up; store results locally; request conversion and non-conversion metric groups separately; backfill in 30-day windows through the async endpoints — [X Ads analytics, Best Practices](https://docs.x.com/x-ads-api/analytics)

#### Reddit
- Endpoint: `POST /ad_accounts/{ad_account_id}/reports` ("Get A Report"), scope `adsread`, synchronous with `pagination.next_url`; rate-limit group `ads-reporting`, 60 requests per 60 seconds — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Required body fields: `starts_at`, `ends_at` (format `YYYY-MM-DDTHH:00:00Z`, "can only be of hourly granularity"), `fields`. Optional: `breakdowns`, `filter`, `time_zone_id`, `conversion_metrics`, `conversion_custom_events`, `custom_column_ids` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Levels and granularity come from `breakdowns`: `AD_ACCOUNT_ID`, `CAMPAIGN_ID`, `AD_GROUP_ID`, `AD_ID`, `DATE`, `HOUR`, `COUNTRY`, `REGION`, `DMA`, `GENDER`, `INTEREST`, `KEYWORD`, `COMMUNITY`, `PLACEMENT`, `OS_TYPE`, `ASSET_ID`, `LANGUAGE`, `CAROUSEL_CARD`. Up to 3 breakdowns (4 with `COUNTRY` and `REGION`). `HOUR` only for ranges of 7 days or less. Since 2026-12-08, at most one of `KEYWORD`/`COMMUNITY`/`INTEREST`/`LANGUAGE`, and none of those with `DMA`, `REGION`, `GALLERY_ITEM_ID`, `OS_TYPE`, `COUNTRY`; violations return 400 — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [December 2026 reporting API changes](https://ads-api.reddit.com/docs/blog/december-2026-reporting-api-changes)
- Core metric fields (265 field enums in total): `IMPRESSIONS`, `REACH`, `FREQUENCY`, `CLICKS`, `SPEND`, `CTR`, `CPC`, `ECPM`, `CPV`; video `VIDEO_STARTED`, `VIDEO_VIEWABLE_IMPRESSIONS`, `VIDEO_WATCHED_3_SECONDS`/`5`/`10`, `VIDEO_WATCHED_25_PERCENT`…`100_PERCENT`, `VIDEO_VIEW_RATE`, `VIDEO_COMPLETION_RATE`, `COST_PER_6_SECOND_VIEW`; conversions per event as `CONVERSION_<EVENT>_CLICKS` (click-through count), `_VIEWS` (view-through count), `_ECPA`, `_TOTAL_VALUE`, `_AVG_VALUE` for `PURCHASE`, `ADD_TO_CART`, `LEAD`, `SIGN_UP`, `PAGE_VISIT`, ...; `KEY_CONVERSION_TOTAL_COUNT`, `KEY_CONVERSION_RATE`, `CONVERSION_ROAS`; plus dimension fields such as `CAMPAIGN_ID`, `AD_ID`, `CURRENCY`, `AD_EFFECTIVE_STATUS`, `CLICK_ATTRIBUTION_WINDOW`, `VIEW_ATTRIBUTION_WINDOW` — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Metric reference](https://ads-api.reddit.com/docs/v3/guides/programs/reporting/metric-reference)
- CTR and CPC are returned by the API (not only derivable) — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Unit conversions: divide by 1,000,000 for `SPEND`, `CPC`, `CPV`, `ECPM`, `CONVERSION*ECPA`; divide by 100 for `CONVERSION*TOTAL_VALUE` — [Reddit OpenAPI v3, Get A Report](https://ads-api.reddit.com/api/v3/openapi.json)
- Time zone: "Metrics default to Coordinated Universal Time (UTC)"; `time_zone_id` "is effective only when the breakdowns include date details", otherwise offset `starts_at`/`ends_at` yourself — [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json); [Add adaptive time zone parameters](https://ads-api.reddit.com/docs/v3/guides/programs/reporting/add-adaptive-time)
- Freshness and history: "Metrics may take up to 6 hours to stabilize"; late conversions are applied in a daily refresh "so previously retrieved historical totals may change"; "Delivery data goes back by 24 months. Reach and frequency data start June 2024." The response includes `metrics_updated_at` — [Reddit OpenAPI v3, Get A Report](https://ads-api.reddit.com/api/v3/openapi.json)
- Attribution: "Conversion metrics are based on your ad account's attribution window" (`click_attribution_window` and `view_attribution_window`, each `DAY`, `WEEK` or `MONTH`, changeable with `PATCH /ad_accounts/{ad_account_id}`); `conversion_metrics` can restrict a conversion field to action sources such as `APP`/`WEBSITE` — [Filter metrics](https://ads-api.reddit.com/docs/v3/guides/programs/reporting/filter-metrics); [Reddit OpenAPI v3](https://ads-api.reddit.com/api/v3/openapi.json)
- Filter syntax: `{entity}:{field}{op}{value}` with entities `campaign`, `ad_group`, `ad`; fields `id`, `effective_status`, `name`; operators `==` and `=@`; multiple filters are OR-ed — [Filter metrics](https://ads-api.reddit.com/docs/v3/guides/programs/reporting/filter-metrics)
- Deprecated since 2026-12-08 (return 400): unified `APP_INSTALL_<EVENT>_*` fields and legacy `CONVERSION_CUSTOM_*` / numbered custom-event fields; use `conversion_custom_events` by event name — [December 2026 reporting API changes](https://ads-api.reddit.com/docs/blog/december-2026-reporting-api-changes)

#### Pinterest
- Synchronous: `GET /ad_accounts/{ad_account_id}/analytics`, `/campaigns/analytics` (`campaign_ids`, max 250), `/ad_groups/analytics`, `/ads/analytics`. Required: `start_date`, `end_date` (`YYYY-MM-DD`, UTC), `columns`, `granularity` (`TOTAL`, `DAY`, `HOUR`, `WEEK`, `MONTH`). Limits: up to 90 days back and 90-day range; `HOUR` up to 8 days back and 3-day range — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Asynchronous: `POST /ad_accounts/{ad_account_id}/reports` (required `start_date`, `end_date`, `granularity`, `columns`, `level` in `ADVERTISER`, `CAMPAIGN`, `AD_GROUP`, `PIN_PROMOTION`, `KEYWORD`, `*_TARGETING`, ...) returns a token; `GET /ad_accounts/{ad_account_id}/reports` retrieves the result. Up to 914 days back, 186-day range — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Core columns (453 in the enum): `SPEND_IN_MICRO_DOLLAR`, `SPEND_IN_DOLLAR`, `PAID_IMPRESSION`, `TOTAL_IMPRESSION`, `IMPRESSION_1`/`_2`, `CLICKTHROUGH_1`/`_2`, `TOTAL_CLICKTHROUGH`, `OUTBOUND_CLICK_1`, `CTR`, `ECTR`, `CPC_IN_MICRO_DOLLAR`, `ECPC_IN_MICRO_DOLLAR`, `CPM_IN_MICRO_DOLLAR`, `TOTAL_ENGAGEMENT`, `VIDEO_MRC_VIEWS_2`, `VIDEO_3SEC_VIEWS_2`, `VIDEO_P100_COMPLETE_2`, `TOTAL_VIDEO_MRC_VIEWS`, `TOTAL_CONVERSIONS`, `TOTAL_CHECKOUT`, `TOTAL_SIGNUP`, `TOTAL_LEAD`, `TOTAL_PAGE_VISIT`, `TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR`, `CHECKOUT_ROAS`. "MICRO_DOLLAR" columns are in micro-units of the account currency. Definitions via `GET /resources/delivery_metrics` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Attribution parameters: `click_window_days` (default 30), `view_window_days` (default 1), `engagement_window_days` (default 30; "no longer returns new data", historic data through 2027-09-30); allowed values 0, 1, 7, 14, 30, 60. `conversion_report_time`: `TIME_OF_AD_ACTION` (default) or `TIME_OF_CONVERSION`. `reporting_timezone`: `PINTEREST_TIME_ZONE` (UTC, default) or `AD_ACCOUNT_TIME_ZONE` — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)
- Freshness check: `GET /resources/metrics_ready_state?date=YYYY-MM-DD` reports "whether conversion or non-conversion metrics are finalized and ready to query" — [Pinterest OpenAPI 5.32.0](https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml)

### Inferences
- X: the portal must compute CTR/CPC itself; use `url_clicks` (link clicks) rather than `clicks` (all clicks including likes) when comparing with other platforms' link-click metrics.
- X: a sync schedule of hourly active-entities checks plus re-pulling the trailing 3 days for spend matches X's finalization rules.
- Reddit: a nightly re-pull of at least the trailing attribution window (up to 30 days for `MONTH`) is needed because historical conversion totals change; request `AD_ID` + `DATE` breakdowns in the account time zone and roll up in the portal.
- Reddit reporting at 60 requests per minute per user-app pair is the binding constraint; batch by ad account with pagination rather than per-entity calls.

### Gaps
- X: attribution windows are not mentioned on the analytics pages read; no request parameter for click or view windows was found.
- X: the pages read do not list the async job-creation parameters in a table (they are described as the same as the synchronous endpoint plus `segmentation_type`).
- Reddit: the attribution windows cannot be chosen per report request (they follow the ad account setting); whether a report can return several windows side by side was not found.
- Reddit: maximum date range per request for non-hourly reports is not stated beyond the 24-month history.
- Pinterest: typical data delay is not stated in the spec; only the ready-state endpoint is offered.
