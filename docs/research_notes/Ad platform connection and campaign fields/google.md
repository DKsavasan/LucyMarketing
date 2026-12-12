# Google Ads: account connection flow and required campaign fields (Search, Demand Gen / YouTube, Performance Max) — state as of 12 December 2026, API v26

Method note for the report writer: every finding was pulled from a live page on 2026-12-12. Reference and guide URLs are the v26 pages unless stated. Pages were read through an automated summarizer, so field names, enum values and numbers are reliable, but short quotes should be re-checked before being reproduced verbatim. Items marked **[snippet]** come from a search-result summary rather than a full read of the page. Requirement labels used throughout: **R** = required, **C** = conditionally required (condition stated), **O** = optional. Where the docs do not say, the item is listed under Gaps rather than guessed. Access levels, RMF, MCP and quotas are covered in the earlier notes (`Ad platform API and MCP access/google.md`) and are not repeated here.

## 1. Connection flow: OAuth, refresh tokens, account discovery, and what to fetch and store once

### Takeaway
The portal uses the standard Google OAuth 2.0 web-server flow with the single scope `https://www.googleapis.com/auth/adwords` and `access_type=offline`, stores one refresh token per connecting user, then discovers accounts with `CustomerService.ListAccessibleCustomers` (direct access only) followed by a `customer_client` query per returned account to expand manager hierarchies. Two 2026 changes shape onboarding: the connecting user must authenticate with a **passkey** to mint a new refresh token (rollout from 5 August 2026), and the Google Ads Developer Policies (updated 31 August 2026) require "direct, per-entity Google authentication" by end users and ban shared proxy layers.

### Cited Findings

**OAuth flow and scope**
- The Google Ads API uses OAuth 2.0; the "multi-user authentication workflow" is the one for apps that manage accounts on behalf of other users — [OAuth overview](https://developers.google.com/google-ads/api/docs/oauth/overview)
- Scope: `https://www.googleapis.com/auth/adwords` (the only scope; there are no separate read-only or read-write scopes: "The same scopes cover read-only and read-write operations") — [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication); [Access model](https://developers.google.com/google-ads/api/docs/oauth/access-model)
- Prerequisites on our side: use the same Google Cloud project where the Google Ads API is enabled and the access level was requested, and verify the app through OAuth app verification — [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication)
- Three steps: (1) redirect the user to Google's authorization endpoint with the scope and offline access; (2) exchange the authorization code for an access token and a refresh token; (3) store each user's refresh token securely and pass it when building the client at runtime. Google "recommend[s] requesting OAuth offline access" so the app can, for example, download report metrics while the user is away — [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication)
- Endpoints: authorization `https://accounts.google.com/o/oauth2/v2/auth`; token `https://oauth2.googleapis.com/token`; revoke `https://oauth2.googleapis.com/revoke` — [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)
- `access_type=offline` "instructs the Google authorization server to return a refresh token"; "The `refresh_token` is only returned on the first authorization"; without `prompt=consent` "the user will be prompted only the first time your project requests access". `include_granted_scopes` enables incremental authorization — [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)
- Refresh an access token by POSTing `grant_type=refresh_token` with client ID, client secret and refresh token to the token endpoint — [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication)
- Access tokens last about an hour; client libraries refresh automatically — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)
- Granular consent: users "may not grant your app access to all" requested scopes — [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)

**Refresh-token lifetime and revocation**
- "Refresh tokens are valid until the user revokes access or the refresh token expires." — [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)
- A refresh token stops working when: the user revokes the app's access; "The refresh token has not been used for six months"; the user changed password and the token contains Gmail scopes (not applicable to the Ads scope); the account exceeded the maximum number of live refresh tokens; time-based access expired; a Workspace admin restricted the service (`admin_policy_enforced`); a Google Cloud session-control length was exceeded; or the OAuth project is External + "Testing" publishing status, in which case refresh tokens expire in 7 days — [Using OAuth 2.0 to access Google APIs](https://developers.google.com/identity/protocols/oauth2)
- "There is currently a limit of 100 refresh tokens per Google Account per OAuth 2.0 client ID"; beyond it, "creating a new refresh token automatically invalidates the oldest refresh token without warning" — [Using OAuth 2.0 to access Google APIs](https://developers.google.com/identity/protocols/oauth2)
- Token sizes to allow for in storage: authorization codes up to 256 bytes, access tokens up to 2048 bytes, refresh tokens up to 512 bytes — [Using OAuth 2.0 to access Google APIs](https://developers.google.com/identity/protocols/oauth2)
- Users can review and revoke third-party access at myaccount.google.com/permissions — [OAuth overview](https://developers.google.com/google-ads/api/docs/oauth/overview)

**2026 changes: passkeys and the end-user sign-in policy**
- Passkeys (blog post 27 July 2026; rollout started 5 August 2026 and "will be enabled for all users over the next few weeks"): users who generate new OAuth 2.0 refresh tokens through the user authentication workflow must authenticate with a passkey; password-only sign-in and 2-factor methods such as TOTP or SMS are no longer allowed for this flow; users without a passkey are asked to create one — [Passkey authentication requirement for the Google Ads API](https://developers.google.com/ads/blog/posts/2026/07/passkey-authentication-requirement-for)
- "Existing OAuth refresh tokens are not affected by this change"; service-account workflows are not affected — [Passkey post](https://developers.google.com/ads/blog/posts/2026/07/passkey-authentication-requirement-for)
- A "7-day security delay may apply before a new passkey becomes trusted and operational" — [Passkey post](https://developers.google.com/ads/blog/posts/2026/07/passkey-authentication-requirement-for)
- The multi-user guide now states in step 1 that the user must authenticate with a passkey to complete authorization and generate a refresh token — [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication)
- `customer_user_access.passkey_enabled` (read-only bool) shows whether a user has passkey sign-in enabled — [CustomerUserAccess reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CustomerUserAccess)
- Policy update (31 August 2026; "Google Ads API Policy" renamed "Google Ads Developer Policies"): "integrations now need to connect directly to Google Ads services using their own dedicated Google Cloud project"; the Compliance team is reviewing existing integrations and will contact affected developers. The post gives no enforcement date — [Making Google Ads more secure with updates to developer policies](https://developers.google.com/ads/blog/posts/2026/08/making-google-ads-more-secure-with)
- Policy text: prohibited are any "third-party hosted interface, secondary API, wrapper service, or MCP server, proxy endpoint" that "solely replicates, wraps, or re-exposes Google Ads programmatic capabilities as an intermediate layer", and "Granting end-users headless programmatic access to make account modifications to Google Ads accounts" without Google review or "direct, per-entity Google authentication"; "end users of your tool will need to manually sign in to make changes to their accounts" — [Google Ads Developer Policies](https://support.google.com/adspolicy/answer/6169371)
- Same page: "Any use of Google Ads by agencies or end-advertiser clients requires them to use their own Google Cloud Platform account and Google Ads access"; developers must not embed credentials in middleware that hides the origin of automated actions; the policy "doesn't restrict your own use of the Google Ads API in a programmatic or automated way" and does not restrict open-source tools that end users download and connect themselves — [Google Ads Developer Policies](https://support.google.com/adspolicy/answer/6169371)
- Credential handling required by policy: "Keeping user data and credentials, specifically tokens such as OAuth access and refresh tokens, encrypted at rest" and managing key material appropriately — [Google Ads Developer Policies](https://support.google.com/adspolicy/answer/6169371)
- Other policy duties relevant to the reporting screen: reporting "delayed to end-advertisers or other clients by more than 24 hours" must be prominently disclosed; written client consent is needed before selling or redistributing account data — [Google Ads Developer Policies](https://support.google.com/adspolicy/answer/6169371)

**Request headers and addressing**
- `Authorization: Bearer ACCESS_TOKEN` is required on every call — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)
- `login-customer-id`: "the customer ID of the authorized customer to use in the request, without hyphens". Required when the user reaches the target account through a manager account (set it to that manager's ID); omitting it then returns `AuthorizationError.USER_PERMISSION_DENIED`. If omitted it defaults to the operating customer — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)
- Set `login-customer-id` to the root account when the user reaches accounts through more than one hierarchy; when access roles conflict across hierarchies, the `login-customer-id` in the request determines the effective access level — [Access model](https://developers.google.com/google-ads/api/docs/oauth/access-model)
- `linked-customer-id` is only for partners acting through a product link — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)
- The current call-structure and multi-user pages show no `developer-token` header in their examples (consistent with the September 2026 token sunset in the earlier notes) — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure); [Multi-user authentication](https://developers.google.com/google-ads/api/docs/oauth/multi-user-authentication)
- REST base `https://googleads.googleapis.com`, version in the path, e.g. `https://googleads.googleapis.com/v26/customers/1234567890/campaignBudgets:mutate`; customer IDs are 10 digits without hyphens — [Call structure](https://developers.google.com/google-ads/api/docs/concepts/call-structure)

**Account discovery**
- Step 1: `CustomerService.ListAccessibleCustomers` (`GET https://googleads.googleapis.com/v26/customers:listAccessibleCustomers`) returns resource names of "all accounts that you are able to act upon directly given your current credentials"; it needs no customer ID and "ignores any supplied login-customer-id" — [Listing accounts](https://developers.google.com/google-ads/api/docs/account-management/listing-accounts)
- It returns direct access only and "won't necessarily include all accounts within the account hierarchy": a user who administers manager M1 and client C3 gets back only M1 and C3, even though C1 and C2 under M1 are reachable — [Listing accounts](https://developers.google.com/google-ads/api/docs/account-management/listing-accounts)
- The IDs it returns are valid `login-customer-id` values — [Access model](https://developers.google.com/google-ads/api/docs/oauth/access-model)
- Step 2: for each returned account, query `customer_client` (with that account as `login-customer-id`) to expand the hierarchy. Fields used in Google's sample: `customer_client.client_customer`, `customer_client.level`, `customer_client.manager`, `customer_client.descriptive_name`, `customer_client.currency_code`, `customer_client.time_zone`, `customer_client.id`, `customer_client.status`, filtered `WHERE customer_client.level <= 1` (and `status = 'ENABLED'`). Level 0 is the seed account, level 1 its direct children; without the level filter the query returns all transitive descendants. Recurse into sub-managers — [Get account hierarchy](https://developers.google.com/google-ads/api/docs/account-management/get-account-hierarchy)
- An account can sit under several managers, so de-duplicate by customer ID; deep hierarchies cost many calls and can hit `RESOURCE_EXHAUSTED`; test accounts or accounts with incomplete setup may return no hierarchy — [Get account hierarchy](https://developers.google.com/google-ads/api/docs/account-management/get-account-hierarchy)
- Canceled accounts under a manager: `SELECT customer_client.id, customer_client.descriptive_name, customer_client.status FROM customer_client WHERE customer_client.status = 'CANCELED'` — [Listing accounts](https://developers.google.com/google-ads/api/docs/account-management/listing-accounts)
- The API has no access model of its own; it uses Google Ads user roles. Direct access = user invited to the advertiser account; indirect = user invited to a manager linked above it — [Access model](https://developers.google.com/google-ads/api/docs/oauth/access-model)
- Role enum `AccessRole`: `ADMIN` ("Owns its account and can control the addition of other users"), `STANDARD` ("Can modify campaigns, but can't affect other users"), `READ_ONLY` ("Can view campaigns and account changes, but cannot make edits"), `EMAIL_ONLY` — [AccessRole enum](https://developers.google.com/google-ads/api/reference/rpc/v26/AccessRoleEnum.AccessRole)
- Per-user role is on `customer_user_access` (`user_id`, `email_address`, `access_role`, `access_creation_date_time`, `inviter_user_email_address`, `passkey_enabled`; resource name `customers/{customer_id}/customerUserAccesses/{user_id}`) — [CustomerUserAccess reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CustomerUserAccess)

**What to fetch and store once per connected account**

| Item | Where it comes from | Notes |
|---|---|---|
| Customer ID | `customer.id` / `customer_client.id` | Output only, 10 digits — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer) |
| Manager (login) ID | The `ListAccessibleCustomers` entry through which the account was reached | Send as `login-customer-id` — [Access model](https://developers.google.com/google-ads/api/docs/oauth/access-model) |
| Is manager / is test | `customer.manager`, `customer.test_account` | Both output only — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer) |
| Name | `customer.descriptive_name` | Optional, non-unique — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer) |
| Currency | `customer.currency_code` | ISO 4217, **immutable** — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer) |
| Time zone | `customer.time_zone` | **Immutable**; campaign start/end times are interpreted in it — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer); [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns) |
| Account status | `customer.status` | `ENABLED` ("active account able to serve ads"), `CANCELED` (can be reactivated by an admin), `SUSPENDED` (only Google support can reactivate), `CLOSED` (permanent; test accounts also show CLOSED) — [CustomerStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/CustomerStatusEnum.CustomerStatus) |
| Conversion tracking state | `SELECT customer.conversion_tracking_setting.google_ads_conversion_customer, customer.conversion_tracking_setting.conversion_tracking_status, customer.conversion_tracking_setting.conversion_tracking_id, customer.conversion_tracking_setting.cross_account_conversion_tracking_id FROM customer` | Status values: `NOT_CONVERSION_TRACKED`, `CONVERSION_TRACKING_MANAGED_BY_SELF`, `CONVERSION_TRACKING_MANAGED_BY_THIS_MANAGER`, `CONVERSION_TRACKING_MANAGED_BY_ANOTHER_MANAGER`. With cross-account tracking the value depends on the request's `login-customer-id`. `google_ads_conversion_customer` is the account that owns the conversion actions — [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started); [ConversionTrackingSetting](https://developers.google.com/google-ads/api/reference/rpc/v26/ConversionTrackingSetting); [ConversionTrackingStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/ConversionTrackingStatusEnum.ConversionTrackingStatus) |
| Conversion actions | `SELECT conversion_action.id, conversion_action.resource_name, conversion_action.name, conversion_action.type, conversion_action.category, conversion_action.status, conversion_action.primary_for_goal, conversion_action.counting_type, conversion_action.tag_snippets FROM conversion_action WHERE conversion_action.status = 'ENABLED'` | `primary_for_goal` decides whether the action is biddable in standard goals; `tag_snippets` is output only — [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started) |
| Account-default conversion goals | `customer_conversion_goal.category`, `customer_conversion_goal.origin` from `customer_conversion_goal` | Campaigns use customer-level goals unless overridden — [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started) |
| Merchant Center link | `product_link` resource; `linked_product` oneof has `merchant_center`, `google_ads`, `data_partner`, `advertising_partner`; `product_link.type` is output only; resource name `customers/{customer_id}/productLinks/{product_link_id}` | Needed only for retail Performance Max / Demand Gen product ads (`shopping_setting.merchant_id`) — [ProductLink reference](https://developers.google.com/google-ads/api/reference/rpc/v26/ProductLink); [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started) |
| YouTube links | `data_link` resource (`data_link.status`, `youtube_video.video_id`, `youtube_video.channel_id`, filter `data_link.type = 'VIDEO'`) | The API "supports linking YouTube videos to your Google Ads account"; `ProductLink` has no YouTube member and `DataLink` has only `youtube_video`. No channel-level link resource was found — [Linking YouTube](https://developers.google.com/google-ads/api/docs/account-management/linking-youtube); [DataLink reference](https://developers.google.com/google-ads/api/reference/rpc/v26/DataLink); [ProductLink reference](https://developers.google.com/google-ads/api/reference/rpc/v26/ProductLink) |
| Billing setup | `SELECT billing_setup.resource_name, billing_setup.id, billing_setup.status FROM billing_setup` | Status: `PENDING`, `APPROVED_HELD` (monthly invoicing only), `APPROVED`, `CANCELLED` — [Billing setups](https://developers.google.com/google-ads/api/docs/billing/billing-setups) |
| EU political declaration | `customer.contains_eu_political_advertising` (output only); undeclared campaigns: `select campaign.id from campaign where campaign.missing_eu_political_advertising_declaration = true` | — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer); [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par) |
| Advertiser verification | `IdentityVerificationService.GetIdentityVerification` | See section 2 — [Advertiser identity verification](https://developers.google.com/google-ads/api/docs/account-management/advertiser-identity-verification) |
| Demand Gen minimum daily budget for the account currency | `SELECT currency_constant.code, currency_constant.demand_gen_info.minimum_budget_per_day_micros FROM currency_constant WHERE currency_constant.code = 'USD'` | Available from v26 — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign) |
| Account-level tracking defaults | `customer.auto_tagging_enabled`, `customer.tracking_url_template`, `customer.final_url_suffix` | Update-only fields — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer) |

### Inferences
- The portal's own design (each customer signs in with Google inside our app, we hold their refresh token, and our UI adds a campaign form and reporting on top) matches the "multi-user authentication workflow" and satisfies "direct, per-entity Google authentication". What the 2026 policy rules out is exposing our backend as an API/MCP endpoint that customers script against, or routing several businesses' automation through shared credentials. The sentence about agencies and end advertisers needing "their own Google Cloud Platform account" sits in the proxy rules and reads as applying to clients who want programmatic access of their own; this interpretation should be confirmed with Google's compliance team before launch because the summarized text does not show the surrounding paragraph.
- Always send `access_type=offline` and `prompt=consent` on the connect screen. Without `prompt=consent`, a returning user who already granted access gets no new refresh token, which breaks reconnects.
- Onboarding must tolerate a passkey detour: a customer without a passkey has to create one, and a new passkey may not be trusted for 7 days. The connect step should explain this up front and let the customer resume later.
- Store per connection: Google user identifier, encrypted refresh token, granted scopes, and for each selected ad account the pair (customer ID, login-customer-id). The same advertiser account can be reachable through several managers; pick and store one path.
- A scheduled reporting sync also keeps the refresh token alive, avoiding the six-month inactivity expiry. Handle `invalid_grant` by marking the connection "needs reconnect" rather than retrying.
- Check `customer_user_access.access_role` (or simply attempt a `validate_only` mutate) at connect time: a `READ_ONLY` user can connect and see reports but publishing will fail.
- Filter the account picker to `customer.manager = false`, `status = ENABLED`, and flag `test_account = true` accounts; campaigns can only be created in non-manager accounts (inferred from the account model, in which advertiser accounts are the leaves that hold campaigns).

### Gaps
- No documented API method lists the YouTube **channels** linked to a Google Ads account. A Google Ads API forum thread (2023, reply April 2024) says channel linking "is not supported by the Google Ads API" and must be done in the UI **[snippet, old source]** — [adwords-api forum](https://groups.google.com/g/adwords-api/c/9mnMS2rJoEc). The Help Center describes channel linking in the UI under Data manager, requiring admin access **[snippet]** — [Link YouTube channels or videos and Google Ads accounts](https://support.google.com/google-ads/answer/3063482). Whether v26 added a channel link resource was not confirmed.
- The billing-setups guide does not say how to tell, for a credit-card (non-invoice) account, whether a working payment method exists; `billing_setup` and `customer.status` are the only documented signals found.
- The enforcement date for the 31 August 2026 developer-policy changes is not published in the post or the policy page.
- Whether the Ads scope is "sensitive" or "restricted" for OAuth verification remains unresolved (carried over from the earlier notes).
- The `customer_client` GAQL could not be quoted verbatim; the field list above is from Google's sample and should be re-checked against the page when coding.
- The final 14,000 characters of the web-server OAuth guide (incremental auth and cross-account protection sections) were not read.

## 2. One-time prerequisites the user must already have (things the API cannot do for them)

### Takeaway
Before the first publish the customer needs: a non-manager Google Ads account in `ENABLED` status with billing in place, a Standard or Admin role on it, a passkey on their Google account, conversion tracking with the tag installed on their site (mandatory for Performance Max, practically required for conversion bidding elsewhere), advertiser identity verification completed if Google has demanded it, all campaigns EU-political-ads declared, and video creative hosted on YouTube. The API can read the state of most of these and can start some (create a conversion action, start a verification session, upload a video), but the user must finish them.

### Cited Findings
- **Account status**: only `ENABLED` accounts can serve; `SUSPENDED` "May only be activated by Google support"; `CANCELED` "Can be reactivated by an admin user" — [CustomerStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/CustomerStatusEnum.CustomerStatus)
- **Billing**: a billing setup is "an account-level link between a Google Ads account and a Payments account"; the guide only shows creating one from an existing Payments profile ID. New setups stay `PENDING` until approved — [Billing setups](https://developers.google.com/google-ads/api/docs/billing/billing-setups)
- **Access role**: `READ_ONLY` users "cannot make edits" — [AccessRole enum](https://developers.google.com/google-ads/api/reference/rpc/v26/AccessRoleEnum.AccessRole)
- **Passkey**: required to generate a new refresh token; created at g.co/passkeys; possible 7-day delay — [Passkey post](https://developers.google.com/ads/blog/posts/2026/07/passkey-authentication-requirement-for)
- **Conversion tracking**: Performance Max lists conversion tracking on the account as a prerequisite — [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started). If status is `NOT_CONVERSION_TRACKED`, create at least one `ConversionAction` in the conversion account (via `ConversionActionService.MutateConversionActions`, e.g. type `WEBPAGE`) or in the UI — [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started)
- **Tag installation is manual**: "to track conversions on your website, you must add a code snippet called a tag to the conversion page"; the API returns `conversion_action.tag_snippets` (output only) for the user to install — [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started)
- **Cross-account conversion tracking** can only be managed in the Google Ads UI ("This field can only be managed through the Google Ads UI" for `cross_account_conversion_tracking_id`); API opt-in is allowlist-only. Conversion actions must be created in `google_ads_conversion_customer`, which may be a manager — [ConversionTrackingSetting](https://developers.google.com/google-ads/api/reference/rpc/v26/ConversionTrackingSetting); [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started)
- **Customer data terms**: `conversion_tracking_setting.accepted_customer_data_terms` (output only) shows whether the customer accepted them — [ConversionTrackingSetting](https://developers.google.com/google-ads/api/reference/rpc/v26/ConversionTrackingSetting)
- **Advertiser identity verification**: Google requires some advertisers to complete verification; missing a required deadline means the account "could be paused". `IdentityVerificationService.GetIdentityVerification` returns a list (empty = not required) with deadlines and progress; only the `ADVERTISER_IDENTITY_VERIFICATION` program is supported. `StartIdentityVerification` opens a session and a later `GetIdentityVerification` returns an action URL (with expiry) that the user must open to finish. A second start returns `IdentityVerificationError.VERIFICATION_ALREADY_STARTED`. `GetIdentityVerification` is rate limited more tightly than most services; cache results — [Advertiser identity verification](https://developers.google.com/google-ads/api/docs/account-management/advertiser-identity-verification)
- **EU political advertising declaration**: from 1 April 2026, if an account has one or more undeclared campaigns, campaign-management mutates fail with `MutateError.EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED`; reporting, account management and Keyword Planner still work; a mutate that only updates `contains_eu_political_advertising` is allowed. Undeclared campaigns can also be declared at account level in the UI — [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par)
- **YouTube video hosting**: Demand Gen and Performance Max video assets are YouTube videos referenced by ID. Help Center: videos "must already be on YouTube"; an unlisted video works **(Help Center wording predates or ignores the API upload path)** — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078). Via the API, `YouTubeVideoUploadService.CreateYouTubeVideoUpload` can upload a file; with no `channel_id` it goes to a Google-managed channel as `UNLISTED`; with a `channel_id` (24 characters starting `UC`) it goes to the advertiser's brand channel, which "is only supported with the user authentication flow" — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- **Merchant Center** (retail only): retail Performance Max sets `shopping_setting.merchant_id` to a linked Merchant Center ID and final URLs must match the Merchant Center website domain — [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started); [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- **Demand Gen creative policy**: assets must meet the Demand Gen asset specifications and the YouTube and Discover feed ad requirements — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)

### Inferences
- An onboarding health check can be fully automated from reads: `customer.status`, `billing_setup`, `conversion_tracking_status`, list of enabled primary conversion actions, `GetIdentityVerification`, the undeclared-campaign query, and the user's `access_role`. Show each as pass / action needed with a deep link to the relevant Google Ads UI page.
- Because uploads to a brand channel need the end user's own OAuth grant, and our integration already uses user OAuth, both upload destinations are available; the Google-managed channel is the zero-friction default.
- The EU declaration rule means one undeclared legacy campaign in a customer's account blocks our publish calls. The fix can be offered in-app, since updating only that field is exempt from the block.

### Gaps
- No API-readable flag was found for "payment method valid / account can spend" on automatic-payment accounts, or for acceptance of the Google Ads terms beyond `customer.customer_agreement_setting` (listed as output only on the Customer reference; subfields not read).
- Whether uploading to a brand channel additionally requires that channel to be linked to the Google Ads account is not stated in the upload guide.
- Policy pre-acceptance requirements for restricted verticals (healthcare, gambling, financial services certifications) were not researched.

## 3. Creation call chain and fields for the three builds (plus Display and App differences)

### Takeaway
All three builds follow budget → campaign → targeting → container (ad group or asset group) → creative, and Google recommends sending the whole chain in one atomic `GoogleAdsService.Mutate` request using negative temporary resource IDs. Search can be built step by step; Demand Gen is recommended as one request; Performance Max **must** create the asset group together with all its minimum `AssetGroupAsset` links in one request without partial failure (and, with brand guidelines on, the campaign together with its business-name and logo `CampaignAsset` links).

### Cited Findings

**Mechanics common to all builds**
- `GoogleAdsService.Mutate` takes a repeated `mutate_operations` list, each entry one create/update/remove on one resource type. Default behaviour is atomic: all operations succeed or the whole request fails — [Bulk mutates](https://developers.google.com/google-ads/api/docs/mutating/bulk-mutate)
- Temporary resource names use a negative ID, e.g. `customers/CUSTOMER_ID/campaigns/-1`, so later operations in the same request can reference a resource created earlier in it — [Bulk mutates](https://developers.google.com/google-ads/api/docs/mutating/bulk-mutate)
- Order rule: "you never reference a resource before it is created"; list referenced resources before the ones that reference them — [Performance Max: structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- Do not use `partial_failure` when operations depend on each other through temporary IDs — [Partial failures](https://developers.google.com/google-ads/api/docs/best-practices/partial-failures)
- Maximum 10,000 mutate operations per request (from the earlier notes) — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)

**CampaignBudget (all builds)**

| Field | Req. | Notes |
|---|---|---|
| `amount_micros` | C: required for a daily budget | "The average daily amount to be spent by the campaign"; mutually exclusive with `total_amount_micros` |
| `total_amount_micros` | C: required for a campaign total budget | Only with `period = CUSTOM_PERIOD`; campaign must have start and end date-times |
| `period` | O (default `DAILY`) | **Immutable**. `DAILY` or `CUSTOM_PERIOD` |
| `delivery_method` | O (defaults to `STANDARD` on create) | All Google samples set `STANDARD` |
| `explicitly_shared` | O in general, **must be `false`** for Demand Gen and Performance Max | **Defaults to `true` on create**; a shared budget cannot be turned back into non-shared |
| `name` | C: required for explicitly shared budgets | 1–255 UTF-8 bytes; non-shared budgets take the campaign's name |

Sources: [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget); [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Performance Max: create budget](https://developers.google.com/google-ads/api/performance-max/create-budget)

**Campaign (fields common to all builds)**

| Field | Req. | Notes |
|---|---|---|
| `name` | R | "required and should not be empty when creating new campaigns"; unique within the account |
| `advertising_channel_type` | R, **immutable** | `SEARCH`, `DEMAND_GEN`, `PERFORMANCE_MAX`, `DISPLAY`, `MULTI_CHANNEL` (App), `SHOPPING`, `HOTEL`, `VIDEO` |
| `advertising_channel_sub_type` | Leave unset for Search, Demand Gen and standard Performance Max; **immutable** | Set only for special cases (e.g. `TRAVEL_GOALS`, App subtypes) |
| `campaign_budget` | R | Budget resource name (temporary ID allowed inside one Mutate) |
| bidding strategy (oneof `campaign_bidding_strategy`) | R | Either `bidding_strategy` (portfolio resource name) or one inline scheme; see per-build rows |
| `contains_eu_political_advertising` | R before v26; in v26 **C**: optional only when the campaign has no positive EU location/proximity/location-group criteria and at least one positive non-EU location criterion | Values `DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING`, `CONTAINS_EU_POLITICAL_ADVERTISING`. Missing → `FieldError.REQUIRED`. Declared `CONTAINS…` campaigns stop serving in the EU |
| `status` | O (**defaults to `ENABLED`**) | Google recommends creating as `PAUSED` "to prevent the ads from immediately serving" |
| `start_date_time` | O (defaults to now) | `yyyy-MM-dd HH:mm:ss` in the customer's time zone; `00:00:00` for daily granularity |
| `end_date_time` | O (runs indefinitely); **C: required with a total budget** | `23:59:59` for daily granularity; missing with `CUSTOM_PERIOD` → `CampaignError.END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET` |
| `geo_target_type_setting` | O | `positive_geo_target_type`: `PRESENCE_OR_INTEREST` (default, broadest) or `PRESENCE`; `SEARCH_INTEREST` only on Search and standard Shopping |
| `tracking_url_template`, `final_url_suffix`, `url_custom_parameters` | O | |
| `asset_automation_settings[]` | O | Per `AssetAutomationType` opt in/out; defaults differ per type and API version |

Sources: [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns); [Campaign reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign); [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par); [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting); [Budget restrictions and errors](https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors)

- Note on the EU field: the campaign-creation guide still labels it simply "Required", while the dedicated EU page describes the v26 relaxation — [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns); [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par)
- Creating or updating location, proximity or location-group criteria on a campaign that has not self-declared fails with `CriterionError.MISSING_EU_POLITICAL_ADVERTISING_SELF_DECLARATION` — [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par)

**Bidding strategy field by build** — [Bidding strategy types](https://developers.google.com/google-ads/api/docs/campaigns/bidding/strategy-types)

| Goal | Search | Demand Gen | Performance Max |
|---|---|---|---|
| Maximize clicks | `target_spend` (leave deprecated `target_spend_micros` empty) | `target_spend` | not offered |
| Maximize conversions | `maximize_conversions` | `maximize_conversions` | `maximize_conversions` |
| Target CPA | `maximize_conversions.target_cpa_micros` | `target_cpa` (standard `Campaign.target_cpa` supports App, Demand Gen, Display) | `maximize_conversions.target_cpa_micros` (optional) |
| Maximize conversion value | `maximize_conversion_value` | `maximize_conversion_value` | `maximize_conversion_value` |
| Target ROAS | `maximize_conversion_value.target_roas` | `target_roas` (`Campaign.target_roas` supports App, Demand Gen, standard Shopping, Display) | `maximize_conversion_value.target_roas` (optional; 3.5 = 350%) |
| Target CPC | n/a | `target_cpc` (Demand Gen only) | n/a |
| Manual CPC | `manual_cpc` (set `ad_group.cpc_bid_micros`) | listed for total budgets only | n/a |
| Target impression share | `target_impression_share` | n/a | n/a |
| Portfolio strategies | allowed | not stated | **not supported** |

- Target CPA and Target ROAS "must meet eligibility requirements" — [Bidding strategy types](https://developers.google.com/google-ads/api/docs/campaigns/bidding/strategy-types)
- Demand Gen bidding lists differ between two Google pages: the create guide names Maximize Clicks, Target CPA, Maximize Conversions, Target ROAS; the overview names `maximize_conversions`, `maximize_conversion_value`, `target_cpa`, `target_roas`, `target_spend`, `target_cpc` — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Demand Gen overview](https://developers.google.com/google-ads/api/docs/demand-gen/overview)
- "Portfolio bid strategies... are not supported by Performance Max campaigns" — [Performance Max: create campaign](https://developers.google.com/google-ads/api/performance-max/create-campaign)

#### Build (a): Search campaign with a responsive search ad and keywords

Order (one `GoogleAdsService.Mutate`, parents before children, or separate service calls): CampaignBudget → Campaign → CampaignCriterion (optional) → AdGroup → AdGroupCriterion (keywords) → AdGroupAd. Keyword and ad steps can be in either order — [Search campaigns getting started](https://developers.google.com/google-ads/api/docs/campaigns/search-campaigns/getting-started)

| Step | Resource / service | Required | Optional / notes |
|---|---|---|---|
| 1 | `CampaignBudget` | `amount_micros` or `total_amount_micros`; `name` if shared | Search budgets "can be shared across campaigns"; use `explicitly_shared = false` with a total budget |
| 2 | `Campaign` | `name`, `advertising_channel_type = SEARCH`, `campaign_budget`, bidding strategy, `contains_eu_political_advertising` | `network_settings`: `target_google_search`, `target_search_network` (needs `target_google_search = true`), `target_content_network` (Display Expansion), `target_partner_search_network` (Google partner accounts only; false or omit otherwise). `status`, dates. AI Max: `ai_max_setting.enable_ai_max` |
| 3 | `CampaignCriterion` | none required | `location.geo_target_constant`; negative keywords. **No language criterion**: "Search campaigns don't support manual language targeting"; adding one fails with `OPERATION_NOT_PERMITTED_FOR_CONTEXT` |
| 4 | `AdGroup` | `name` (unique in campaign), `campaign` | `type` (`SEARCH_STANDARD`; "defaults to the campaign's standard ad group type"; immutable), `status` (defaults `ENABLED`), `cpc_bid_micros` (for Manual CPC) |
| 5 | `AdGroupCriterion` | `ad_group`, `keyword.text`, `keyword.match_type` (`EXACT`, `PHRASE`, `BROAD`) | `status`, `negative = true` for a negative keyword. "For smart bidding, BROAD is the recommended match type" |
| 6 | `AdGroupAd` | `ad_group`, `ad.final_urls` (≥1), `ad.responsive_search_ad.headlines` (3–15), `ad.responsive_search_ad.descriptions` (2–4) | `status` (samples use `ENABLED`), `path1`, `path2` (path2 only with path1), `AdTextAsset.pinned_field` |

Sources: [Search campaigns getting started](https://developers.google.com/google-ads/api/docs/campaigns/search-campaigns/getting-started); [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns); [Create ad groups](https://developers.google.com/google-ads/api/docs/campaigns/create-ad-groups); [Create responsive search ads](https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads); [AdGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroup)

- RSA text is supplied inline as `AdTextAsset` objects inside `ResponsiveSearchAdInfo`; no separate Asset creation step is needed — [Responsive search ads overview](https://developers.google.com/google-ads/api/docs/responsive-search-ads/overview)
- Duplicate text within headlines or within descriptions fails with `AssetError.DUPLICATE_ASSET`; path2 without path1 fails with `AdError.CANNOT_SET_PATH2_WITHOUT_PATH1` — [Create responsive search ads](https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads)
- Pinning values: `HEADLINE_1`–`HEADLINE_3`, `DESCRIPTION_1`–`DESCRIPTION_2`; wrong type → `AssetLinkError.INVALID_PINNED_FIELD`; pins that leave a position unfillable → `NOT_ENOUGH_AVAILABLE_ASSET_LINKS_FOR_VALID_COMBINATION` — [Responsive search ads overview](https://developers.google.com/google-ads/api/docs/responsive-search-ads/overview)
- AI Max text automation: both `TEXT_ASSET_AUTOMATION` and final-URL expansion default to `OPTED_OUT` for Search; opting in without `enable_ai_max` fails with `CampaignError.AI_MAX_MUST_BE_ENABLED` — [Responsive search ads overview](https://developers.google.com/google-ads/api/docs/responsive-search-ads/overview)

#### Build (b): Demand Gen campaign with an image ad and a video ad (the YouTube route)

Order in one `GoogleAdsService.Mutate` (recommended so "no orphans remain"): CampaignBudgetOperation → CampaignOperation → AdGroupOperation → Asset operations → AdGroupAdOperation(s); audience and location/language `AdGroupCriterion` operations follow the ad group — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)

| Step | Resource | Required | Optional / notes |
|---|---|---|---|
| 1 | `CampaignBudget` | `amount_micros` (daily) or `total_amount_micros` + `period = CUSTOM_PERIOD`; `explicitly_shared = false` ("a Demand Gen campaign can't use a shared budget") | `delivery_method = STANDARD`. Daily amount must be ≥ the per-currency minimum (5 USD or equivalent) |
| 2 | `Campaign` | `name`, `advertising_channel_type = DEMAND_GEN`, `campaign_budget`, bidding strategy, `contains_eu_political_advertising` | "Don't set `AdvertisingChannelSubType`". `status` (samples `PAUSED`), `start_date_time`/`end_date_time` (required with total budget), `demand_gen_campaign_settings.upgraded_targeting` (immutable, default `true`), `shopping_setting` (product feeds), `audience_setting.use_audience_grouped` (immutable), campaign conversion goals |
| 3 | `AdGroup` | `name`, `campaign`; **no `type`** ("Create an ad group without an `AdGroupType`") | `status`; `demand_gen_ad_group_settings.channel_controls` (default `ALL_CHANNELS` if omitted); `audience_setting.use_audience_grouped = true` (**C: required if an `Audience` will be attached; immutable**); `target_cpa_micros`, `target_roas`, `target_cpc_micros` overrides |
| 4 | `AdGroupCriterion` | none required by the docs read | `location.geo_target_constant`, `language.language_constant`, `audience.audience` (Audience resource name), demographics, `listing_group` for product targeting |
| 5 | `Asset` (via `AssetService` or inline in the Mutate) | Image assets for logo and marketing images; `YoutubeVideoAsset.youtube_video_id` for each video | Text for Demand Gen ads is given inline as `AdTextAsset`/strings in the ad, images and videos by asset resource name (`AdImageAsset.asset`, `AdVideoAsset.asset`) |
| 6a | `AdGroupAd` with `ad.demand_gen_multi_asset_ad` (image ad) | `ad_group`, `ad.final_urls`, `business_name`, `headlines` (1–5), `descriptions` (1–5), `logo_images` (1–5), and at least one of `marketing_images` / `square_marketing_images` | `portrait_marketing_images` (4:5), `tall_portrait_marketing_images` (9:16), `classic_display_images` (up to 20), `call_to_action_text`, `ad.name`, `status` |
| 6b | `AdGroupAd` with `ad.demand_gen_video_responsive_ad` (video ad) | `ad_group`, `ad.final_urls`, `business_name` (an `AdTextAsset`), `videos` (required from v24), `logo_images` (required from v24) | `headlines`, `long_headlines`, `descriptions`, `call_to_actions`, `breadcrumb1`, `breadcrumb2`, `companion_banners` (only one supported) |
| 6c | `ad.demand_gen_carousel_ad` (optional format) | `business_name`, `logo_image`, `headline`, `description`, `carousel_cards` ("Min 2 max 10", each an `AdDemandGenCarouselCardAsset`) | `call_to_action_text` |

Sources: [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Demand Gen overview](https://developers.google.com/google-ads/api/docs/demand-gen/overview); [Demand Gen audience targeting](https://developers.google.com/google-ads/api/docs/demand-gen/audience-targeting); [Channel controls](https://developers.google.com/google-ads/api/docs/demand-gen/channel-controls); [DemandGenMultiAssetAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenMultiAssetAdInfo); [DemandGenVideoResponsiveAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenVideoResponsiveAdInfo); [DemandGenCarouselAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenCarouselAdInfo); [Campaign.DemandGenCampaignSettings](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign.DemandGenCampaignSettings)

- Channel controls: set either `channel_strategy` (`ALL_CHANNELS` default, or `ALL_OWNED_AND_OPERATED_CHANNELS` = Discover, YouTube, Gmail, Maps without the Display Network) or `selected_channels` with booleans `youtube_in_stream`, `youtube_in_feed`, `youtube_shorts`, `discover`, `gmail`, `display`, `maps`; "never both at the same time"; when updating `selected_channels`, "explicitly specify all fields" — [Channel controls](https://developers.google.com/google-ads/api/docs/demand-gen/channel-controls)
- A YouTube-only Demand Gen ad group in Google's samples sets `gmail`, `discover`, `display` to false and the three `youtube_*` flags to true — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- With `upgraded_targeting = true` (default, immutable) location and language targeting are configured per ad group — [Campaign.DemandGenCampaignSettings](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign.DemandGenCampaignSettings); [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Video path: upload (optional) with `YouTubeVideoUploadService.CreateYouTubeVideoUpload` (`video_title` required, ≤100 characters, no angle brackets; `video_description` optional ≤5,000; `channel_id` optional; `video_privacy` `UNLISTED` default / `PUBLIC` on brand channels only), poll `SELECT you_tube_video_upload.resource_name, you_tube_video_upload.video_id, you_tube_video_upload.state FROM you_tube_video_upload WHERE you_tube_video_upload.resource_name = '...'` until `state = 'PROCESSED'`, then create a `YoutubeVideoAsset` with `youtube_video_id` and reference it in `videos` — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- An existing YouTube video is used by its 11-character video ID; existing assets can be found with `asset.type = 'YOUTUBE_VIDEO'` filtered on `asset.youtube_video_asset.youtube_video_id` — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Asset automation defaults to watch on Demand Gen ads: `GENERATE_LANDING_PAGE_TEXT` default on for video responsive ads (v24.2), `GENERATE_ANIMATED_IMAGES_FROM_OTHER_ASSETS` default on for multi-asset ads (v25), `OVERLAY_TEXT_ON_VIDEOS` default on for new v26 ads (from the earlier notes) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- Google's own sample budget of 500,000 micros (0.5 currency units) is below the 5 USD floor and would fail on a USD account — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)

#### Build (c): Performance Max campaign with an asset group

Atomic bulk-mutate order: (1) `campaign_budget_operation` → (2) `asset_operation`s → (3) `campaign_operation` → (4) `campaign_asset_operation`s (immediately after the campaign) → (5) `asset_group_operation` → (6) `asset_group_asset_operation`s (grouped consecutively) → (7) `asset_group_listing_group_filter_operation` (retail only). Optional `campaign_criterion_operation` and `campaign_conversion_goal_operation` go after the campaign; optional `asset_group_signal_operation`s go after the asset-group-asset operations. `partial_failure` must be false when brand guidelines are enabled — [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started)

| Step | Resource | Required | Optional / notes |
|---|---|---|---|
| 1 | `CampaignBudget` | `amount_micros` with `period = DAILY`, or `total_amount_micros` with `CUSTOM_PERIOD` (needs start and end date); `explicitly_shared = false` ("The budget cannot be shared") | `delivery_method = STANDARD` |
| 2 | `Asset`s | Text assets (headlines, long headline, descriptions, business name), image assets (marketing, square, logo) | YouTube video assets, call-to-action asset. Assets are account-level and may be created earlier or in the same request |
| 3 | `Campaign` | `name`, `advertising_channel_type = PERFORMANCE_MAX`, `campaign_budget`, bidding (`maximize_conversions` or `maximize_conversion_value`), `contains_eu_political_advertising` | `status = PAUSED` (the campaign "is the only entity in the mutate request that should have its status set"); `brand_guidelines_enabled` (default `true` for standard and retail; **immutable**); `text_guidelines`; `asset_automation_settings`; dates; `shopping_setting` (retail) |
| 4 | `CampaignAsset` | **C: with brand guidelines enabled** — exactly one `BUSINESS_NAME` and at least one `LOGO` (up to four more `LOGO`/`LANDSCAPE_LOGO`), "included in one campaign creation request without the use of partial failure" | `main_color` + `accent_color` (set both or neither), `predefined_font_family` |
| 5 | `AssetGroup` | `name` (1–128 characters, unique in the campaign), `campaign`, `final_urls` (≥1, except Local Services and assetless retail) | `final_mobile_urls`, `path1`, `path2` (path2 only with path1), `status`, tracking fields |
| 6 | `AssetGroupAsset` | `asset_group`, `asset`, `field_type`. Minimum set in the **same request** as the asset group: 3 `HEADLINE`, 1 `LONG_HEADLINE`, 2 `DESCRIPTION`, 1 `MARKETING_IMAGE`, 1 `SQUARE_MARKETING_IMAGE`; plus 1 `BUSINESS_NAME` and 1 `LOGO` here **only if brand guidelines are disabled** | `PORTRAIT_MARKETING_IMAGE`, `YOUTUBE_VIDEO`, `CALL_TO_ACTION_SELECTION`, `LANDSCAPE_LOGO` (asset group only when brand guidelines are disabled), `MEDIA_BUNDLE` |
| 7 | `AssetGroupSignal` | none (standard Performance Max "can run without asset group signals") | One signal per operation: `audience.audience` (Audience resource name) or `search_theme.text` |
| 8 | `CampaignCriterion` | none ("a campaign with no specified location or location groups defaults to including all regions") | `LOCATION`, `LOCATION_GROUP`, `LANGUAGE`, `AD_SCHEDULE`, `AGE_RANGE`, `DEVICE`, `WEBPAGE`; `BRAND` and `KEYWORD` negative only |
| 9 | `CampaignConversionGoal` | none (customer-level goals apply by default) | Update operations setting `biddable` per category/origin, with an `update_mask`; this request type has no `partial_failure` field |
| 10 | `AssetGroupListingGroupFilter` | **C: retail only** — a valid tree with at least one node covering all products (e.g. a root `UNIT_INCLUDED` node) | |

Sources: [Performance Max getting started](https://developers.google.com/google-ads/api/performance-max/getting-started); [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests); [Create budget](https://developers.google.com/google-ads/api/performance-max/create-budget); [Create campaign](https://developers.google.com/google-ads/api/performance-max/create-campaign); [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements); [Asset groups](https://developers.google.com/google-ads/api/performance-max/asset-groups); [Asset group signals](https://developers.google.com/google-ads/api/performance-max/asset-group-signals); [Campaign criteria](https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria); [AssetGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroup); [Partial failures](https://developers.google.com/google-ads/api/docs/best-practices/partial-failures)

- What must be atomic: "AssetGroup and AssetGroupAsset must be created in a single atomic request"; "Requests to create an `AssetGroup` without all required `AssetGroupAsset` entities result in an error"; with brand guidelines, the Campaign and its required CampaignAssets must be in one request — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- What may be separate: the budget, the campaign (without asset groups it is a valid request but an "invalid state" that cannot serve), campaign criteria, conversion goals, signals — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- Put all `AssetOperation`s before all `AssetGroupAssetOperation`s and keep the latter consecutive: the server checks minimum asset requirements after the last operation in each consecutive batch, so alternating the two types fails the check early and nothing in the request is created — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- Image aspect ratio is validated when the image is linked, not when uploaded; a mismatch returns `ASPECT_RATIO_NOT_ALLOWED` — [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements)
- Limits: at least one and at most 100 asset groups per campaign; an asset group cannot be shared across campaigns; "The final URL of the asset group cannot be excluded from the WEBPAGE campaign criteria" — [Asset groups](https://developers.google.com/google-ads/api/performance-max/asset-groups)
- After creation, any request that would drop an asset group below the minimums is rejected; later single-asset adds and removes may use partial failure — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests); [Partial failures](https://developers.google.com/google-ads/api/docs/best-practices/partial-failures)
- Brand guidelines are not supported for Travel Goals or Local Services Performance Max; to turn them on later use `CampaignService.EnablePMaxBrandGuidelines`; "Disabling brand guidelines for a campaign is not supported" — [Create campaign](https://developers.google.com/google-ads/api/performance-max/create-campaign)
- Retail: `Campaign.shopping_setting` must be populated; with no custom assets (or only HTML5 `MEDIA_BUNDLE`) Google generates assets from Merchant Center; linking only optional assets such as `YOUTUBE_VIDEO` to a retail asset group leaves it in an unsupported state — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests); [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements)
- Diagnose non-serving with `CampaignPrimaryStatus`/`CampaignPrimaryStatusReason` and `AssetGroupPrimaryStatus`/`AssetGroupPrimaryStatusReason` — [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)

#### Display and App differences (brief)
- **Display**: `advertising_channel_type = DISPLAY`. The ad is `responsive_display_ad` (`ResponsiveDisplayAdInfo`): `long_headline` required (≤90); `headlines` 1–5 (≤30); `descriptions` 1–5 (≤90); at least one `marketing_images` (1.91:1, min 600x314) and one `square_marketing_images` (1:1, min 300x300), combined maximum 15; logos optional (`logo_images` 4:1 min 512x128, `square_logo_images` 1:1 min 128x128, combined max 5); `business_name` display width 25; `call_to_action_text` width 30; `youtube_videos` optional, max 5; `main_color`/`accent_color` both or neither; `allow_flexible_color` must be true if colors are unset; `format_setting` defaults to `ALL_FORMATS` — [ResponsiveDisplayAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/ResponsiveDisplayAdInfo)
- Display bidding: standard `target_cpa` and `target_roas` fields support Display; `MANUAL_CPM` is Display-only — [Bidding strategy types](https://developers.google.com/google-ads/api/docs/campaigns/bidding/strategy-types)
- **App**: `advertising_channel_type = MULTI_CHANNEL` with subtype `APP_CAMPAIGN`, `APP_CAMPAIGN_FOR_ENGAGEMENT` or `APP_CAMPAIGN_FOR_PRE_REGISTRATION`; the app is set in `campaign.app_campaign_setting.app_id` and `app_store`; "a dedicated budget, and optional location or language criteria"; up to 100 enabled ad groups per campaign; one asset-based ad per ad group (`AppAdInfo`: `headlines`, `descriptions`, `images`, `youtube_videos`, `html5_media_bundles`, `mandatory_ad_text`, `app_deep_link`); engagement campaigns "require `AdGroupCriterion.user_list` targeting"; pre-registration campaigns support no ad group criteria — [App campaigns overview](https://developers.google.com/google-ads/api/docs/app-campaigns/overview); [AppAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/AppAdInfo)

### Inferences
- One internal "publish" routine can share the first three operations across builds and branch only at the container/creative stage. Mapping of the canonical form to Google: daily budget → `amount_micros`; start/end → `start_date_time`/`end_date_time`; country → geo target constant criterion (campaign level for Search and Performance Max, ad group level for Demand Gen); final URL → `ad.final_urls` or `asset_group.final_urls`; headlines/descriptions → inline text (Search, Demand Gen) or Text assets (Performance Max); image/video → Image / YouTube video assets; CTA → `call_to_action_text` / `call_to_actions` / `CALL_TO_ACTION_SELECTION`.
- Because `explicitly_shared` defaults to `true` and Demand Gen and Performance Max reject shared budgets, the publish code must always send `explicitly_shared = false`.
- Always create campaigns `PAUSED`, verify the whole chain succeeded, then enable in a second call; the default `ENABLED` plus a partially built campaign would otherwise start spending.
- The portal form needs a mandatory yes/no "Does this campaign contain EU political advertising?" control. Even though v26 makes it optional for clearly non-EU campaigns, always sending the field is simpler and avoids the account-wide block.
- For a YouTube-focused campaign, Demand Gen with `selected_channels` limited to the three YouTube surfaces is the closest equivalent to a classic YouTube video campaign.

### Gaps
- Min/max counts and character limits for `DemandGenVideoResponsiveAdInfo` text fields are not on the v26 reference page (only Help Center figures exist; see section 4). The same applies to carousel text limits and `AppAdInfo` counts.
- `ad.final_urls` as required for Demand Gen ads is shown only in samples, not stated as a rule.
- Whether a Demand Gen ad group requires at least one audience or location criterion is not stated.
- `AdDemandGenCarouselCardAsset` field requirements (per-card image, headline, final URL, CTA) were not read on the reference.
- The allowed `AdGroupType` values per campaign type (e.g. Display) were not found on the ad group guide.
- `AssetGroup.status` default and enum values are not listed on the reference page.
- The second half of the Performance Max getting-started page (asset group code, retail and travel detail) and the tails of the Search getting-started and RSA guides were not read.
- Temporary-ID rules beyond "negative and defined before use" (uniqueness scope) are not documented on the pages read.

## 4. Creative constraints the form must validate

### Takeaway
Search and Performance Max limits are well specified in API docs. Demand Gen limits come mainly from Help Center pages and conflict with the API reference in two places (headline length 40 vs 30; logo minimum 144 vs 128), so the form should validate to the stricter value.

### Cited Findings

**Search: responsive search ad**

| Element | Min | Max | Limit |
|---|---|---|---|
| Headlines | 3 | 15 | 30 characters each, unique |
| Descriptions | 2 | 4 | 90 characters each, unique |
| Final URL | 1 | — | — |
| `path1`, `path2` | 0 | 1 each | 15 characters each |

- Sources: [Create responsive search ads](https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads); [About responsive search ads](https://support.google.com/google-ads/answer/7684791)
- Double-width characters (Korean, Japanese, Chinese) count as 2 — [About responsive search ads](https://support.google.com/google-ads/answer/7684791)
- At serve time an RSA shows up to three headlines and two descriptions — [Responsive search ads overview](https://developers.google.com/google-ads/api/docs/responsive-search-ads/overview)
- Keywords: text at most 80 characters and 255 UTF-8 bytes (`KEYWORD_TEXT_TOO_LONG`), at most 10 words; symbols such as `@`, `%`, `!` and emoji are rejected in positive keywords (`KEYWORD_HAS_INVALID_CHARS`); `*` only in negatives — [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria)

**Performance Max asset group** — [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements)

| Field type | Min | Max | Spec |
|---|---|---|---|
| `HEADLINE` | 3 | 15 | 30 characters |
| `LONG_HEADLINE` | 1 | 5 | 90 characters |
| `DESCRIPTION` | 2 | 5 | 90 characters |
| `BUSINESS_NAME` | 1 | 1 | 25 characters |
| `MARKETING_IMAGE` | 1 | 20 | 1.91:1; recommended 1200x628; min 600x314; max 5120 KB |
| `SQUARE_MARKETING_IMAGE` | 1 | 20 | 1:1; recommended 1200x1200; min 300x300; max 5120 KB |
| `PORTRAIT_MARKETING_IMAGE` | 0 | 20 | 4:5; recommended 960x1200; min 480x600; max 5120 KB |
| `LOGO` | 1 | 5 | 1:1; recommended 1200x1200; min 128x128; max 5120 KB |
| `LANDSCAPE_LOGO` | 0 | 20 (page figure) | 4:1; recommended 1200x300; min 512x128; max 5120 KB |
| `YOUTUBE_VIDEO` | 0 | 15 | 16:9, 1:1 or 9:16; at least 10 seconds |
| `CALL_TO_ACTION_SELECTION` | 0 | 1 | Automated by default, or one of `APPLY_NOW`, `BOOK_NOW`, `CONTACT_US`, `DOWNLOAD`, `GET_QUOTE`, `LEARN_MORE`, `SHOP_NOW`, `SIGN_UP`, `SUBSCRIBE` |
| `MEDIA_BUNDLE` | 0 | 1 | Under 150 KB |

- Image formats GIF, JPG, PNG — [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements)
- With brand guidelines enabled, `BUSINESS_NAME`, `LOGO` and `LANDSCAPE_LOGO` are linked with `CampaignAsset` instead of `AssetGroupAsset` (exactly one business name, at least one logo, up to four more logos) — [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements); [Create campaign](https://developers.google.com/google-ads/api/performance-max/create-campaign)
- Asset group name 1–128 characters, unique within the campaign — [AssetGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroup)
- Brand colors are hex codes like `#00ff00`; fonts limited to Open Sans, Roboto, Montserrat, Poppins, Lato, Oswald, Playfair Display, Roboto Slab (case-sensitive) — [Create campaign](https://developers.google.com/google-ads/api/performance-max/create-campaign)

**Demand Gen image ad (`DemandGenMultiAssetAdInfo`)**

| Field | Count | Spec per API reference | Help Center figure |
|---|---|---|---|
| `headlines` | 1–5 | display width capped at **30** | **40** characters; "at least one headline must be 30 characters or fewer", otherwise Ad Strength may be "Incomplete" and the ad may not serve on Display; upload at least 3 unique |
| `descriptions` | 1–5 | 90 | 90; upload at least 3 unique |
| `business_name` | 1 (required) | 25 | 25 |
| `marketing_images` | required if no square image | GIF/JPEG/PNG, min 600x314, 1.91:1 (±1%) | recommended 1200x628 |
| `square_marketing_images` | required if no landscape image | min 300x300, 1:1 (±1%) | recommended 1200x1200 |
| `portrait_marketing_images` | optional | min 480x600, 4:5 (±1%) | recommended 960x1200 |
| `tall_portrait_marketing_images` | optional | min 600x1067, 9:16 (±1%) | recommended 1080x1920, for Shorts |
| all four marketing image lists | combined max 20 | | max 5 MB each, .jpg or .png |
| `logo_images` | 1–5 | min **128x128**, 1:1 (±1%) | min **144x144**, recommended 1200x1200, max **150 KB** |
| `classic_display_images` | up to 20 | GIF/JPEG/PNG | uploaded display ads: .jpg/.png/non-animated .gif, max 150 KB, common sizes 300x250, 336x280, 728x90, 970x90, 160x600, 300x600, 320x50 |
| `call_to_action_text` | optional | no limit stated | "Automated" |
| Final URL | 1 | — | max 2,048 characters |

- Sources: [DemandGenMultiAssetAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenMultiAssetAdInfo); [Demand Gen specs and format requirements](https://support.google.com/google-ads/answer/17091672); [Demand Gen image asset specs](https://support.google.com/google-ads/answer/17140672); [Demand Gen creative asset specs](https://support.google.com/google-ads/answer/13704860)
- Conflict: the Help Center specs table lists horizontal and square images both as "Required" with 1–20 each, while the API reference requires only one of the two — [Demand Gen specs](https://support.google.com/google-ads/answer/17091672); [DemandGenMultiAssetAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenMultiAssetAdInfo)
- Conflict: the Help Center image page itself lists the logo minimum as 128x128 in one table and 144x144 in the ad-format sections — [Demand Gen image asset specs](https://support.google.com/google-ads/answer/17140672)

**Demand Gen video ad (`DemandGenVideoResponsiveAdInfo`)** — counts and limits below are Help Center figures; the API reference states only which fields are required
- Videos: 1 to 5 per ad; aspect ratios 16:9 (1920x1080), 1:1 (1080x1080), 4:5 (1080x1350), 9:16 (1080x1920, recommended for Shorts) — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078)
- Length: minimum 5 seconds; "Videos under 10 seconds can't serve on YouTube In-stream"; recommended more than 15 seconds (another Google page recommends 10–60 seconds); no maximum stated; max file size 256 GB; format MPG (MPEG-2 or MPEG-4) — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078); [Demand Gen specs](https://support.google.com/google-ads/answer/17091672); [Demand Gen creative asset specs](https://support.google.com/google-ads/answer/13704860)
- Headline: up to 40 characters; long headline: up to 90; description: up to 90; the page says "minimum 3 unique" for each — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078)
- Business name: 1 required, max 25 characters; logo square 1:1, min 144x144 at ad construction (128x128 in the page's table), recommended 1200x1200, max 150 KB — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078)
- API reference: `logo_images` "minimum size is 128x128 and the aspect ratio must be 1:1 (+-1%)"; `companion_banners` "only a single value... is supported" — [DemandGenVideoResponsiveAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenVideoResponsiveAdInfo)
- Video-only ads are not eligible on Gmail; YouTube In-stream does not accept image-only ads — [Demand Gen video asset specs](https://support.google.com/google-ads/answer/17141078); [Demand Gen creative asset specs](https://support.google.com/google-ads/answer/13704860)

**Demand Gen carousel**
- 2 to 10 cards (API: "Min 2 max 10"); all cards must use the same aspect ratio (horizontal, square or 4:5 vertical); card headline max 40 characters; ad-level headline max 40; ad-level description max 40; each card can have its own landing page; business name 25; not available with a Merchant Center product feed — [DemandGenCarouselAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v26/DemandGenCarouselAdInfo); [Demand Gen image asset specs](https://support.google.com/google-ads/answer/17140672)

**Video upload metadata**
- Title required, ≤100 characters, no `<` or `>`; description optional, ≤5,000 characters — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)

### Inferences
- A single cross-build form can validate to a common floor that satisfies all three: headlines ≤30 characters (min 3), descriptions ≤90 (min 2), one long headline ≤90, business name ≤25, one 1.91:1 image ≥600x314 and one 1:1 image ≥300x300 under 5 MB in JPG or PNG, one square logo ≥144x144 (keep under 150 KB to satisfy Demand Gen), videos ≥10 seconds on YouTube in 16:9, 1:1 or 9:16.
- Validate image aspect ratio client-side to within 1%, since the API tolerance is ±1% and Performance Max only reports ratio errors at link time.
- GIF is accepted by the API for Demand Gen marketing images per the reference, but the Help Center lists only .jpg and .png; restrict uploads to JPG and PNG.

### Gaps
- The API-enforced maximum headline length for Demand Gen multi-asset ads (30 per the v26 reference vs 40 per the Help Center) needs a test call; the reference may be stale.
- API-enforced min/max counts for Demand Gen video ad headlines, long headlines and descriptions are undocumented; "minimum 3 unique" on the Help page reads as a recommendation (the specs page lists headlines as 1–5).
- Maximum image file size for `ImageAsset.data` in general is not on the `ImageAsset` reference (fields are only `data`, `file_size`, `mime_type`, `full_size`); 5120 KB is from the Performance Max table — [ImageAsset](https://developers.google.com/google-ads/api/reference/rpc/v26/ImageAsset)
- File size, duration and format limits for `CreateYouTubeVideoUpload` are not on the upload guide.
- The list of valid `call_to_action_text` values for Demand Gen ads was not found.
- The maximum number of enabled RSAs per ad group is not stated on the pages read.
- Commonly quoted Performance Max rules such as "one headline of 15 characters or fewer" do not appear on the v26 API asset-requirements page.

## 5. Targeting inputs

### Takeaway
Location is a geo target constant resource name, looked up with `GeoTargetConstantService.SuggestGeoTargetConstants`; it is a campaign criterion for Search and Performance Max and an ad group criterion for Demand Gen (upgraded targeting). Search no longer accepts language criteria, and Performance Max treats audiences and search themes as signals, not restrictions, and accepts keywords and brands only as negatives.

### Cited Findings
- Location criterion: `CampaignCriterion.location.geo_target_constant = "geoTargetConstants/{Criterion ID}"` (example `geoTargetConstants/21167` for New York state); ad group level via `AdGroupCriterion` for types that support it, such as Demand Gen with `upgraded_targeting` — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Lookup: `GeoTargetConstantService.SuggestGeoTargetConstants` with `locale` (ISO 639-1; invalid falls back to `en`), `country_code`, and `location_names.names` (list of place names); each suggestion returns `geo_target_constant` (with `resource_name`, `name`, `country_code`, `target_type`, `status`), `locale`, `reach`, `search_term`. Criterion IDs are also published in Google's geotargets reference — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Check `GeoTargetConstant.status`: `ENABLED` or `REMOVAL_PLANNED` (Google phases out locations) — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Excluding a location: `negative = true` on a `LocationInfo` criterion; `ProximityInfo` (address + `radius` + `radius_units`) cannot be negative — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- "Location criteria on a campaign are immutable after creation"; to change, remove and create in one `MutateCampaignCriteria` request — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Presence vs interest: `Campaign.geo_target_type_setting.positive_geo_target_type` = `PRESENCE_OR_INTEREST` (recommended default) or `PRESENCE`; `negative_geo_target_type` = `PRESENCE` (recommended) — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- Language: `language.language_constant = "languageConstants/{criterion_id}"` (English is 1000 in Google's sample); positive only; campaign or ad group level — [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria); [Performance Max campaign criteria](https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria)
- Language is not accepted on Search, AI Max for Search or Performance Max on Search: creating one on a Search campaign fails with `ContextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`; Search matches on ad and landing-page language plus user preferences — [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria); [Search campaigns getting started](https://developers.google.com/google-ads/api/docs/campaigns/search-campaigns/getting-started)
- Performance Max language criteria "apply to non-Search channels" and are validated against the campaign's country code; an unsupported language throws `CriterionError.CANNOT_TARGET_LANGUAGE` — [Performance Max campaign criteria](https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria)
- Criterion levels: ad schedule (campaign); age range, gender, income range (campaign or ad group, positive or negative); parental status (ad group; campaign negative only); user list and user interest (campaign or ad group, positive or negative); custom audience (positive only); `AudienceInfo` (ad group only, positive only); device (campaign only, `bid_modifier = 0.0` opts out); keyword (ad group; campaign level exclusions only); placement and topic (campaign or ad group) — [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria)
- Keyword match types: `EXACT`, `PHRASE`, `BROAD` — [Search campaigns getting started](https://developers.google.com/google-ads/api/docs/campaigns/search-campaigns/getting-started)
- Demand Gen audiences: create or reuse an `Audience` via `AudienceService.MutateAudiences` (resource `customers/{customer_id}/audiences/{audience_id}`), set `ad_group.audience_setting.use_audience_grouped = true` at ad group creation ("this setting is immutable after the ad group is created"), then add an `AdGroupCriterion` with `audience.audience`. Lookalike segments are supported — [Demand Gen audience targeting](https://developers.google.com/google-ads/api/docs/demand-gen/audience-targeting)
- `AdGroup.optimized_targeting_enabled` exists (replaces audience expansion); `exclude_demographic_expansion` applies only when it is true — [AdGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroup)
- Performance Max accepts these campaign criteria: `AD_SCHEDULE`, `AGE_RANGE`, `BRAND`, `DEVICE`, `KEYWORD`, `LANGUAGE`, `LOCATION`, `LOCATION_GROUP`, `WEBPAGE`; "Both positive and negative criteria can be used, except for the BRAND and KEYWORD criterion type", which are negative only; up to 10,000 negative keywords; negative `WEBPAGE` criteria exclude URLs from final URL expansion — [Performance Max campaign criteria](https://developers.google.com/google-ads/api/performance-max/create-campaign-criteria)
- Performance Max also supports campaign-level gender exclusions; targeting only `UNDETERMINED` returns `CANNOT_TARGET_ONLY_UNDETERMINED`; excluding every value of a demographic returns `CANNOT_EXCLUDE_ALL_TARGETS` (v24+) — [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria)
- Performance Max signals: `AssetGroupSignal` with exactly one of `audience` (an `Audience` resource), `search_theme.text`, or `local_services_id`; "each signal must be added individually"; signals guide optimization and do not restrict targeting; an audience created with scope `ASSET_GROUP` is limited to one asset group — [Asset group signals](https://developers.google.com/google-ads/api/performance-max/asset-group-signals)
- Search themes: up to 50 per asset group per the current Help Center page, though some older Google pages still say 25; each theme up to 80 characters **[snippet]** — [Use search themes with your Performance Max campaign](https://support.google.com/google-ads/answer/14767319)

### Inferences
- The form's "country" selector can be populated once from Google's geotargets list (country-level constants) and cached; free-text city or region search should call `SuggestGeoTargetConstants` live.
- "Audience signals" in the canonical form map to different objects per build: Search has none by default (keywords do the targeting; audiences are optional observation/targeting criteria), Demand Gen uses a real targeting `Audience` on the ad group, Performance Max uses a non-binding `AssetGroupSignal`. The UI should say that on Performance Max the audience is a hint.
- Offer language only for Demand Gen (and optionally Performance Max); hide it for Search.
- Performance Max does not accept positive keywords, placements, topics or audiences as hard targeting; this follows from their absence in the supported list, though the page does not say "unsupported" outright.

### Gaps
- No GAQL example for listing `language_constant` or `geo_target_constant` rows was captured, and no `geo_targets` request field appears in the guide.
- How an `Audience` resource is composed (dimension and segment fields, demographic dimensions) was not read.
- Audience-per-ad-group and audience-signal-per-asset-group limits are not stated.
- Targeting vs observation (`targeting_setting`, `bid_only`) for Search audiences is not covered on the criteria page.
- Account targeting limits (criteria per campaign) live on a Help Center page that was not read.

## 6. Budget rules

### Takeaway
All money is in micros of the account currency. Budgets are average-daily by default (monthly spend capped at 30.4 times the daily amount) or a campaign total with `CUSTOM_PERIOD` plus a required end date. Demand Gen and Performance Max cannot use shared budgets, and Demand Gen enforces a per-currency daily minimum (5 USD or equivalent) that can be queried in v26.

### Cited Findings
- `amount_micros`: "The average daily amount to be spent by the campaign"; monthly spend is capped at 30.4 times the daily amount ("you won't pay more than your daily budget times 30.4") — [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget); [Budgets overview](https://developers.google.com/google-ads/api/docs/campaigns/budgets/overview)
- Micros scale: Google's samples treat 500,000 micros as 0.5 currency units and 10,000,000 micros as 10 units — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Create ad groups](https://developers.google.com/google-ads/api/docs/campaigns/create-ad-groups)
- Campaign total budgets (`total_amount_micros`, `period = CUSTOM_PERIOD`) are supported for Demand Gen, Search, Standard Shopping, Performance Max and YouTube campaigns, and need `start_date_time` and `end_date_time` on the campaign — [Budgets overview](https://developers.google.com/google-ads/api/docs/campaigns/budgets/overview)
- Total-budget bidding support: Demand Gen (maximize conversions, target CPA, maximize conversion value, target ROAS, maximize clicks, target CPC, manual CPC); Performance Max (target ROAS, maximize conversion value, target CPA, maximize conversions); Search (those four plus maximize clicks, target impression share, manual CPC) — [Budgets overview](https://developers.google.com/google-ads/api/docs/campaigns/budgets/overview)
- `period` and `type` are immutable — [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget)
- Shared budgets: `explicitly_shared` defaults to true; a shared budget needs a `name`; once true it cannot be reverted (`CANNOT_UPDATE_CAMPAIGN_BUDGET_TO_IMPLICITLY_SHARED`); campaigns with experiments need their own non-shared budget (`CAMPAIGN_CANNOT_USE_SHARED_BUDGET`); Demand Gen and Performance Max cannot use shared budgets — [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget); [Budget restrictions and errors](https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors); [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Performance Max: create budget](https://developers.google.com/google-ads/api/performance-max/create-budget)
- Demand Gen minimum: "Demand Gen campaigns require a minimum daily budget of 5 USD (or the local currency equivalent)"; below it, create or update fails with `CampaignBudgetError.BUDGET_BELOW_PER_DAY_MINIMUM` and the required amount is returned in `ErrorDetails.budget_per_day_minimum_error_details.minimum_budget_amount_micros`; from v26 pre-check with `currency_constant.demand_gen_info.minimum_budget_per_day_micros` — [Budget restrictions and errors](https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors); [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- Recommendations, not rules: Demand Gen daily budget "at least 15 times your expected target CPA bid"; Performance Max "at least three times your CPA or cost per conversion" — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Performance Max: create budget](https://developers.google.com/google-ads/api/performance-max/create-budget)
- Other errors: `CAMPAIGN_BUDGET_IN_USE` when removing a budget still linked to active or paused campaigns; `ResourceCountLimitExceededError.ACCOUNT_LIMIT` at the account's budget cap; `END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET` / `DURATION_TOO_LONG_FOR_TOTAL_BUDGET` — [Budget restrictions and errors](https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors)
- Budget recommendation fields are output only on the budget (`has_recommended_budget`, `recommended_budget_amount_micros`); v26.1 channel caps are in `budget_network_settings` — [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget)

### Inferences
- The form should take a currency amount in the account's currency (fetched at onboarding, immutable), convert to micros by multiplying by 1,000,000, and for Demand Gen compare against the queried per-currency minimum before submit.
- One dedicated, non-shared budget per campaign is the only model that works for all three builds, and it keeps budget name and status tied to the campaign.

### Gaps
- No documented minimum daily budget for Search or Performance Max was found.
- No explicit statement that 1,000,000 micros equals one currency unit, or that amounts must be multiples of the currency's minimum unit, appears on the pages read (the scale is evident only from samples).
- The maximum duration for a total-budget campaign is not given.

## 7. Validation before publish: validate_only, partial_failure, policy errors

### Takeaway
Every mutate request accepts `validate_only = true`, which runs full validation (including ad policy checks) without writing anything, so the portal can dry-run the exact publish request first. Policy problems come back as `PolicyFindingError` (ads) or `PolicyViolationError` (keywords) with structured details, and exemptible ones can be resubmitted with an exemption request.

### Cited Findings
- `validate_only = true`: "Operations are checked without committing changes to the account"; resource operations return only validation errors and no results — [Bulk mutates](https://developers.google.com/google-ads/api/docs/mutating/bulk-mutate)
- `CampaignService.MutateCampaigns` request fields: `customer_id` (required), `partial_failure` (default false), `validate_only`, `response_content_type` (`RESOURCE_NAME_ONLY` default or `MUTABLE_RESOURCE`) — [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns)
- `partial_failure = true`: valid operations are committed and failures are returned in `partial_failure_error` (a `google.rpc.Status` whose single `details` element packs one `GoogleAdsFailure`); map each `GoogleAdsError` to its operation through `location.field_path_elements[0].index` (0-based); failed operations appear as empty results — [Partial failures](https://developers.google.com/google-ads/api/docs/best-practices/partial-failures)
- Do not use partial failure with interdependent operations or temporary IDs; `MutateCampaignConversionGoalsRequest` has no `partial_failure` field at all — [Partial failures](https://developers.google.com/google-ads/api/docs/best-practices/partial-failures)
- Requests rejected with a `GoogleAdsFailure` still count toward the daily operation quota (from the earlier notes) — [Quotas](https://developers.google.com/google-ads/api/docs/best-practices/quotas)
- Policy errors on create: the API throws a `GoogleAdsError` with `ErrorDetails`. Ads: error code `PolicyFindingError`, details in `policy_finding_details.policy_topic_entries` (each with `topic`, `type`, plus `evidences` and `constraints`). Keywords: error code `PolicyViolationError`, details in `policy_violation_details` (external policy name, description, `is_exemptible`, and `key` with `policy_name` and `violating_text`) — [Policy exemption overview](https://developers.google.com/google-ads/api/docs/policy-exemption/overview)
- `PolicyTopicEntryType`: `PROHIBITED` ("will not be served"), `FULLY_LIMITED`, `LIMITED` ("will not be served under some circumstances"), `AREA_OF_INTEREST_ONLY`, `BROADENING`, `DESCRIPTIVE` ("does not limit how the resource is served") — [PolicyTopicEntryType enum](https://developers.google.com/google-ads/api/reference/rpc/v26/PolicyTopicEntryTypeEnum.PolicyTopicEntryType)
- Exemption for ads: collect the topics, set `policy_validation_parameter.ignorable_policy_topics` on the operation and resend. Exemption for keywords: add exemptible keys to `exempt_policy_violation_keys` and resend; no exemption request should be sent if any violation is non-exemptible — [Policy exemption overview](https://developers.google.com/google-ads/api/docs/policy-exemption/overview)
- Field-level errors referenced in this research: `FieldError.REQUIRED` (missing EU declaration), `FieldError.IMMUTABLE_FIELD`, `AssetError.DUPLICATE_ASSET`, `ASPECT_RATIO_NOT_ALLOWED`, `CampaignBudgetError.BUDGET_BELOW_PER_DAY_MINIMUM`, `ContextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`, `CriterionError.KEYWORD_TEXT_TOO_LONG` — [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par); [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos); [Create responsive search ads](https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads); [Asset requirements](https://developers.google.com/google-ads/api/performance-max/asset-requirements); [Budget restrictions and errors](https://developers.google.com/google-ads/api/docs/campaigns/budgets/restrictions-errors); [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria)
- The official Google Ads MCP server uses the same pattern (a `validate_only` dry run before commit), per the earlier notes — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)

### Inferences
- Publish flow: build the full atomic Mutate once, send with `validate_only = true`, surface errors mapped by operation index and field path back to form fields, then resend the identical request with `validate_only = false`. Never set `partial_failure` on the creation request.
- Image and video assets must exist before the dry run is meaningful for Performance Max aspect-ratio checks; uploading assets is itself a write, so asset upload has to happen before the validated campaign request (assets are account-level and harmless if the campaign is abandoned).
- A dry run costs quota (operations count even when rejected), so validate on submit rather than on every keystroke.

### Gaps
- The guides read do not state explicitly that `validate_only` runs policy checks or that it works with temporary IDs in a bulk Mutate; both are commonly relied upon but should be confirmed with a test call. The last 20,000 characters of the policy-exemption page were not read.
- Exact rules for which ad policy topics are exemptible are not documented beyond the keyword `is_exemptible` flag.

## 8. Publishing and status: ENABLED vs PAUSED, review and approval fields, polling

### Takeaway
Publishing is a status update from `PAUSED` to `ENABLED` on the campaign. There is no push notification for ad review; the portal polls GAQL for `ad_group_ad.policy_summary` (Search, Demand Gen) or `asset_group_asset.policy_summary` and asset-group primary status (Performance Max), plus `campaign.primary_status` and its reasons.

### Cited Findings
- Campaign `status` defaults to `ENABLED` when omitted; Google recommends `PAUSED` at creation and enabling after targeting and ads are ready — [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns); [Campaign reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign)
- Ad group `status` "defaults to `ENABLED`"; Google's RSA and Demand Gen samples create ad groups and ads as `ENABLED` under a `PAUSED` campaign — [Create ad groups](https://developers.google.com/google-ads/api/docs/campaigns/create-ad-groups); [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- `AdGroupAd.policy_summary` (output only) has `approval_status`, `review_status`, `policy_topic_entries[]` — [AdGroupAdPolicySummary](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAdPolicySummary)
- `PolicyApprovalStatus`: `APPROVED` ("Serves without restrictions"), `APPROVED_LIMITED` ("Serves with restrictions"), `AREA_OF_INTEREST_ONLY`, `DISAPPROVED` ("Will not serve") — [PolicyApprovalStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/PolicyApprovalStatusEnum.PolicyApprovalStatus)
- `PolicyReviewStatus`: `REVIEW_IN_PROGRESS` ("Currently under review"), `REVIEWED` ("Primary review complete. Other reviews may be continuing"), `UNDER_APPEAL`, `ELIGIBLE_MAY_SERVE` ("eligible and may be serving but could still undergo further review") — [PolicyReviewStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/PolicyReviewStatusEnum.PolicyReviewStatus)
- Other `AdGroupAd` output fields: `ad_strength`, `action_items`, `primary_status`, `primary_status_reasons` — [AdGroupAd reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAd)
- Google's UI-equivalent ads query selects `ad_group_ad.status`, `ad_group_ad.policy_summary.approval_status`, `ad_group_ad.ad.type`, `ad_group_ad.ad_strength` from `ad_group_ad`; the keywords query selects `ad_group_criterion.system_serving_status` and `ad_group_criterion.approval_status` from `keyword_view` — [Query cookbook](https://developers.google.com/google-ads/api/docs/query/cookbook)
- Performance Max: `AssetGroupAsset` has output-only `policy_summary`, `primary_status`, `primary_status_reasons`, `primary_status_details`; `AssetGroup` has output-only `primary_status`, `primary_status_reasons`, `ad_strength`, `asset_coverage` — [AssetGroupAsset reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroupAsset); [AssetGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroup)
- `Campaign.primary_status` "Provides insight into why a campaign is not serving or not serving optimally", with `primary_status_reasons[]`. Reasons relevant to a fresh campaign: `CAMPAIGN_PAUSED`, `CAMPAIGN_PENDING` (start time in the future), `CAMPAIGN_ENDED`, `CAMPAIGN_DRAFT`, `NO_AD_GROUPS`, `NO_AD_GROUP_ADS`, `NO_KEYWORDS`, `NO_ASSET_GROUPS`, `MOST_ADS_UNDER_REVIEW`, `MOST_ASSET_GROUPS_UNDER_REVIEW`, `HAS_ADS_DISAPPROVED`, `HAS_ADS_LIMITED_BY_POLICY`, `HAS_ASSET_GROUPS_DISAPPROVED`, `HAS_ASSET_GROUPS_LIMITED_BY_POLICY`, `BUDGET_CONSTRAINED`, `BUDGET_MISCONFIGURED`, `BIDDING_STRATEGY_LEARNING`, `BIDDING_STRATEGY_MISCONFIGURED`, `BIDDING_STRATEGY_LIMITED`, `MISSING_LOCATION_TARGETING`, `SEARCH_VOLUME_LIMITED` — [Campaign reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign); [CampaignPrimaryStatusReason enum](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignPrimaryStatusReasonEnum.CampaignPrimaryStatusReason)
- To verify created entities, query without `segments` fields: "If an entity has zero impressions, a segmented query omits it" — [Zero metrics](https://developers.google.com/google-ads/api/docs/reporting/zero-metrics); [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns)
- Migrated Demand Gen campaigns start `PAUSED` and cannot be enabled until the source campaign is removed (`DemandGenCampaignError.CANNOT_ACTIVATE_MIGRATED_CAMPAIGN`) — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)
- Each `Search`/`SearchStream` query counts as one operation toward the daily quota — [Streaming reports](https://developers.google.com/google-ads/api/docs/reporting/streaming)

### Inferences
- A unified portal status can be derived as: Draft (not sent) → In review (`review_status = REVIEW_IN_PROGRESS` or reason `MOST_ADS_UNDER_REVIEW`) → Live (`campaign.status = ENABLED` and approval `APPROVED`/`APPROVED_LIMITED`) → Rejected (`DISAPPROVED`, show `policy_topic_entries`) → Paused / Scheduled (`CAMPAIGN_PENDING`) / Ended.
- Poll one status query per account (not per campaign) on a back-off schedule after publish (for example every few minutes for the first hour, then hourly), since each query is one quota operation regardless of rows.

### Gaps
- Google publishes no API-side review SLA on the pages read; typical review times were not researched.
- The `AdGroupAdStatus`, `AssetGroupStatus`, `CampaignPrimaryStatus` and `AssetGroupPrimaryStatusReason` enum value lists were not read.
- No webhook or push mechanism for status changes was found in the pages read; absence is inferred.

## 9. Editing: fields that are immutable after creation

### Takeaway
The structural choices are permanent: campaign channel type and subtype, budget period, ad group type and parent, audience-grouping settings, brand-guidelines flag, Demand Gen upgraded targeting, account currency and time zone. Creative text and URLs, bids, budget amount, dates and status are editable; criteria are replaced rather than edited.

### Cited Findings
- `Campaign` immutable: `advertising_channel_type`, `advertising_channel_sub_type`, `audience_setting`, `brand_guidelines_enabled` ("Writable only at campaign creation"), `hotel_property_asset_set`, `listing_type`, `resource_name` — [Campaign reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign)
- `demand_gen_campaign_settings.upgraded_targeting`: immutable, set only at creation, default `true` — [Campaign.DemandGenCampaignSettings](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign.DemandGenCampaignSettings)
- `CampaignBudget` immutable: `period`, `type`; `explicitly_shared` can go false → true but not back — [CampaignBudget reference](https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignBudget)
- `AdGroup` immutable: `campaign`, `type`, `audience_setting` — [AdGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroup)
- `AdGroupAd` immutable: `ad`, `ad_group` (an ad cannot be moved; `status` is editable) — [AdGroupAd reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAd)
- `Ad`: `name` immutable; `type` and `id` output only; only `expanded_dynamic_search_ad`, `image_ad`, `legacy_app_install_ad` and `text_ad` are marked immutable among ad data types — [Ad reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Ad)
- RSA edits go through `AdService.MutateAds` (headlines, descriptions, paths, `final_urls`); "the field mask replaces the entire repeated list", so resend every asset to keep — [Create responsive search ads](https://developers.google.com/google-ads/api/docs/responsive-search-ads/create-responsive-search-ads)
- `AssetGroup` immutable: `campaign`; `AssetGroupAsset` immutable: `asset_group`, `asset` (change creative by adding and removing links, never dropping below minimums) — [AssetGroup reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroup); [AssetGroupAsset reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AssetGroupAsset); [Structure requests](https://developers.google.com/google-ads/api/performance-max/structure-requests)
- Location criteria are immutable; replace by remove + create in one request — [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting)
- `Customer.currency_code` and `time_zone` are immutable — [Customer reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Customer)
- YouTube uploads: `video_title`, `video_description`, `channel_id`, `video_content_metadata` are immutable; only `video_privacy` can be updated — [Upload videos](https://developers.google.com/google-ads/api/docs/assets/upload-videos)
- Updates use an `update_mask` that is a sibling of `update` on the operation — [Create campaigns](https://developers.google.com/google-ads/api/docs/campaigns/create-campaigns)
- EU declaration can be set later on existing campaigns via a mutate that updates only that field — [EU political advertising](https://developers.google.com/google-ads/api/docs/api-policy/eu-par)
- Ads can no longer be shared across ad groups (v23, from the earlier notes) — [Release notes](https://developers.google.com/google-ads/api/docs/release-notes)

### Inferences
- In the portal's edit screen, lock: platform campaign type, budget type (daily vs total), Demand Gen targeting mode, account currency. Allow: name, budget amount, dates, status, bids/targets, creative text, URLs, targeting (as replace operations).
- Image and video changes are implemented as "create new asset, swap the reference", since assets are referenced by resource name and the underlying upload metadata is fixed.

### Gaps
- The Ad reference does not label mutability for Demand Gen ad types; whether `AdService.MutateAds` can edit a `demand_gen_multi_asset_ad` or `demand_gen_video_responsive_ad` in place, or the ad must be recreated, was not confirmed.
- General asset immutability (text/image asset content) is not stated on the assets overview page read; it is implied by the asset model.
- Whether a `CONTAINS_EU_POLITICAL_ADVERTISING` declaration can be reverted is not stated.

## 10. Tracking: GAQL reporting, metrics, resources, freshness, conversion lag

### Takeaway
All reporting is GAQL through `GoogleAdsService.SearchStream` (one quota operation per query). Query `campaign` for all three builds, `ad_group` and `ad_group_ad` for Search and Demand Gen, and `asset_group` for Performance Max, which returns nothing from `ad_group`/`ad_group_ad`. Core metrics refresh on roughly a one-hour target, conversions take 3 to 15 hours depending on attribution model, and numbers keep changing for days as conversions arrive late.

### Cited Findings
- `SearchStream` "sends a single request and initiates a persistent gRPC connection" and is recommended for most cases; `Search` pages at 10,000 rows per page. "A single logical report query is counted as one operation toward your daily operation quota" — [Streaming reports](https://developers.google.com/google-ads/api/docs/reporting/streaming)
- Google's campaign overview query: `SELECT campaign.name, campaign_budget.amount_micros, campaign.status, campaign.optimization_score, campaign.advertising_channel_type, metrics.clicks, metrics.impressions, metrics.ctr, metrics.average_cpc, metrics.cost_micros, campaign.bidding_strategy_type FROM campaign WHERE segments.date DURING LAST_7_DAYS AND campaign.status != 'REMOVED'` — [Query cookbook](https://developers.google.com/google-ads/api/docs/query/cookbook)
- Ad group query: same metrics `FROM ad_group` with `ad_group.name`, `campaign.name`, `ad_group.status`, `ad_group.type`. Ads query: `FROM ad_group_ad` with `ad_group_ad.ad.responsive_search_ad.headlines`, `.descriptions`, `ad_group_ad.ad.final_urls`, `ad_group_ad.status`, `ad_group_ad.policy_summary.approval_status`, `ad_group_ad.ad.type`, `ad_group_ad.ad_strength` plus the same metrics. Keywords: `FROM keyword_view` — [Query cookbook](https://developers.google.com/google-ads/api/docs/query/cookbook)
- Core metric names: `metrics.impressions`, `metrics.clicks`, `metrics.ctr`, `metrics.average_cpc`, `metrics.cost_micros`, `metrics.conversions`, `metrics.conversions_value`, `metrics.all_conversions`, `metrics.view_through_conversions`, `metrics.cost_per_conversion`, `metrics.interactions`, `metrics.engagements` — [Query cookbook](https://developers.google.com/google-ads/api/docs/query/cookbook); [asset_group fields](https://developers.google.com/google-ads/api/fields/v26/asset_group)
- Video views: Demand Gen reporting uses `metrics.video_trueview_views` at campaign and ad level — [Demand Gen reporting](https://developers.google.com/google-ads/api/docs/demand-gen/reporting)
- Demand Gen: filter `campaign.advertising_channel_type = DEMAND_GEN`; channel breakdown needs both `segments.ad_network_type` (`YOUTUBE`, `DISCOVER`, `GMAIL`, `MAPS`, `CONTENT`) and `segments.ad_sub_network_type` (`YOUTUBE_INSTREAM`, `YOUTUBE_INFEED`, `YOUTUBE_SHORTS`, `UNSEGMENTED`), which "must always be selected together"; ad-level via `ad_group_ad` filtered on `ad_group_ad.ad.type IN (DEMAND_GEN_MULTI_ASSET_AD, DEMAND_GEN_CAROUSEL_AD, DEMAND_GEN_VIDEO_RESPONSIVE_AD, DEMAND_GEN_PRODUCT_AD)`; asset-level via `ad_group_ad_asset_view` — [Demand Gen reporting](https://developers.google.com/google-ads/api/docs/demand-gen/reporting)
- Performance Max: "Querying `ad_group` or `ad_group_ad` returns no data"; use `campaign` and `performance_max_placement_view` (campaign level), `asset_group` (asset group level), `asset_group_asset` and `asset_group_top_combination_view` (assets), `campaign_search_term_view` (search terms), `location_view`, and for retail `asset_group_product_group_view` / `shopping_performance_view` — [Performance Max reporting](https://developers.google.com/google-ads/api/performance-max/reporting)
- `asset_group` supports impressions, clicks, ctr, cost_micros, average_cpc, conversions, conversions_value, all_conversions, view_through_conversions, interactions, engagements and segments including `date`, `device`, `ad_network_type`, `ad_sub_network_type`, `conversion_action`, `conversion_lag_bucket`; no video-view metric appeared in its metric list — [asset_group fields](https://developers.google.com/google-ads/api/fields/v26/asset_group)
- Dates: `segments.date` uses `YYYY-MM-DD`; ranges via `segments.date >= '2024-01-01' AND segments.date <= '2024-01-31'` or `DURING LAST_7_DAYS`; if any core date segment (`date`, `week`, `month`, `quarter`, `year`) is selected, `WHERE` must contain a finite date range; core date segments may be filtered without being selected, other segments in `WHERE` must also be in `SELECT` — [Segmentation](https://developers.google.com/google-ads/api/docs/reporting/segmentation); [Query cookbook](https://developers.google.com/google-ads/api/docs/query/cookbook)
- Daily, weekly and hourly segments reach back 37 months; beyond that v24+ returns `DateRangeError.REQUESTED_DATE_GRANULARITY_NOT_SUPPORTED`; use month, quarter or year — [Segmentation](https://developers.google.com/google-ads/api/docs/reporting/segmentation)
- Every report is implicitly segmented by the `FROM` resource; each added segment multiplies rows — [Segmentation](https://developers.google.com/google-ads/api/docs/reporting/segmentation)
- Zero rows: "Zero metrics are always excluded when segmenting a report, provided all selected metrics are zero"; days with no activity are not returned when segmenting by `segments.date`; filter explicitly with `metrics.impressions > 0` — [Zero metrics](https://developers.google.com/google-ads/api/docs/reporting/zero-metrics)
- Freshness: clicks, impressions, cost and most metrics have a 1-hour freshness target ("some systems may experience temporary delays"); Google Ads conversions take 3 hours with last-click attribution and 15 hours with other attribution models; Analytics-imported goals 12 or 24 hours; auction insights and impression share update once a day; search click share has a 3-day delay; reach metrics are produced daily — [About data freshness](https://support.google.com/google-ads/answer/2544985)
- Metrics can change days later because of invalid-traffic removal, late-arriving conversions and end-of-month billing adjustments — [About data freshness](https://support.google.com/google-ads/answer/2544985)
- Conversion lag can be measured with `segments.conversion_lag_bucket` and the by-conversion-date metrics (`metrics.conversions_by_conversion_date`, `metrics.conversions_value_by_conversion_date`) — [asset_group fields](https://developers.google.com/google-ads/api/fields/v26/asset_group)
- Conversion metrics follow `conversion_action.primary_for_goal`, lookback windows (`click_through_lookback_window_days`, `view_through_lookback_window_days`) and `attribution_model_settings` on each action — [Conversions getting started](https://developers.google.com/google-ads/api/docs/conversions/getting-started)
- Retention: granular data 37 months, monthly and coarser 11 years (earlier notes; Help page says "up to 11 years") — [About data freshness](https://support.google.com/google-ads/answer/2544985)
- Policy: reporting shown to clients more than 24 hours late must be prominently disclosed — [Google Ads Developer Policies](https://support.google.com/adspolicy/answer/6169371)

### Inferences
- Minimum sync set: one daily-segmented `campaign` query per account for all campaign types (impressions, clicks, cost_micros, ctr, average_cpc, conversions, conversions_value, video_trueview_views), plus `ad_group_ad` for Search and Demand Gen creative-level numbers and `asset_group` for Performance Max. Divide `cost_micros` and `average_cpc` by 1,000,000 and label with the account currency.
- Because conversions are attributed back to the click date and arrive late, each sync should re-pull a trailing window (for example the last 30 days, or the longest conversion lookback window in the account) and upsert, rather than only fetching "yesterday".
- Report dates are in the account's time zone (campaign date-times are defined in the customer's time zone); store the zone with each account so cross-platform daily totals align. The reporting docs read do not state this explicitly for `segments.date`.
- Hourly syncing satisfies the 24-hour policy threshold with wide margin; show a "last updated" time in the UI.
- For Performance Max, video views are available at campaign level only (the `asset_group` metric list has none), so the unified metrics table should allow null for that cell.

### Gaps
- The full `campaign` and `ad_group_ad` metric lists for v26 were not read; `metrics.video_trueview_views` is confirmed only through the Demand Gen reporting guide. Whether the older `metrics.video_views` name still exists in v26 was not checked.
- The `asset_group` field page is very large and only its first part was read; metric availability there was taken from the general table, not the per-resource filter.
- The time zone used for `segments.date` is not stated on the pages read.
- No GAQL examples for Performance Max were captured (the reporting page read lists resources only).
- Predefined date-range constants other than `LAST_7_DAYS` (for example `LAST_30_DAYS`, `YESTERDAY`) were not confirmed on a page read this session.

## 11. API facilities for discovering fields and allowed values dynamically

### Takeaway
`GoogleAdsFieldService` describes what can be queried (resources, attributes, segments, metrics and their compatibility), not what is required to create an object. Required-ness and limits come from the reference pages and guides, so the form schema must be maintained by hand per API version; a few values (Demand Gen budget minimum, geo and language constants, recommended budgets and bids) can be fetched live.

### Cited Findings
- `GoogleAdsFieldService` is a catalog of resources, fields, segment keys and metrics usable in `Search`/`SearchStream` queries; it returns `name`, `category` (`RESOURCE`, `ATTRIBUTE`, `SEGMENT`, `METRIC`), `selectable`, `filterable`, `sortable`, `selectable_with`, `attribute_resources`, `metrics`, `segments`. `GetGoogleAdsField` example: `GET https://googleads.googleapis.com/v26/googleAdsFields/ad_group`; `SearchGoogleAdsFields` queries the catalog — [Field service](https://developers.google.com/google-ads/api/docs/concepts/field-service)
- The field-service page says nothing about which fields are required for mutates — [Field service](https://developers.google.com/google-ads/api/docs/concepts/field-service)
- Per-version field reference pages (e.g. `fields/v26/asset_group`) list attributes, metrics and segments per resource — [asset_group fields](https://developers.google.com/google-ads/api/fields/v26/asset_group)
- Required/immutable/output-only annotations are in the RPC reference text for each resource (e.g. "Required.", "Immutable.", "Output only.") and enum pages list allowed values — [Campaign reference](https://developers.google.com/google-ads/api/reference/rpc/v26/Campaign); [PolicyApprovalStatus enum](https://developers.google.com/google-ads/api/reference/rpc/v26/PolicyApprovalStatusEnum.PolicyApprovalStatus)
- Live-queryable constants: `currency_constant.demand_gen_info.minimum_budget_per_day_micros` (v26); geo target constants via `SuggestGeoTargetConstants`; language constants as `languageConstants/{id}` — [Create a Demand Gen campaign](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign); [Location targeting](https://developers.google.com/google-ads/api/docs/targeting/location-targeting); [Targeting criteria](https://developers.google.com/google-ads/api/docs/targeting/criteria)
- `RecommendationService.GenerateRecommendations` works before a campaign exists, for `SEARCH` or `PERFORMANCE_MAX` only: `CAMPAIGN_BUDGET` (needs final URL, bidding strategy type, asset group info; Search adds country, language, location, keywords), `KEYWORD` (needs `seed_info`), `SITELINK_ASSET`, and bidding types (`MAXIMIZE_CLICKS_OPT_IN`, `MAXIMIZE_CONVERSIONS_OPT_IN`, `MAXIMIZE_CONVERSION_VALUE_OPT_IN`, `TARGET_CPA_OPT_IN`, `TARGET_ROAS_OPT_IN`, `SET_TARGET_CPA`, `SET_TARGET_ROAS`; need `conversion_tracking_status` and `bidding_info`). It returns no error on insufficient input, just empty results — [Recommendations](https://developers.google.com/google-ads/api/docs/recommendations)
- Existing-campaign recommendations are read from the `recommendation` resource and applied or dismissed up to 100 per request; `ad_strength` and `action_items` on ads and `asset_coverage.ad_strength_action_items` on asset groups give creative improvement hints — [Recommendations](https://developers.google.com/google-ads/api/docs/recommendations); [AdGroupAd reference](https://developers.google.com/google-ads/api/reference/rpc/v26/AdGroupAd); [asset_group fields](https://developers.google.com/google-ads/api/fields/v26/asset_group)
- The official MCP server exposes a `get_resource_metadata` tool and discovery-document resources for field metadata (earlier notes) — [MCP developer integration guide](https://developers.google.com/google-ads/api/docs/developer-toolkit/mcp-server)
- `validate_only` is the practical way to test a candidate payload against current server-side rules — [Bulk mutates](https://developers.google.com/google-ads/api/docs/mutating/bulk-mutate)

### Inferences
- Keep the Google form schema as versioned configuration (one file per API major version) and add an automated nightly `validate_only` smoke test of a canonical payload per build against a test account, so rule changes in minor releases surface before customers hit them.
- `GenerateRecommendations` can power "suggested budget" and "suggested keywords" helpers in the form for Search and Performance Max; Demand Gen has no equivalent in what was read.

### Gaps
- Whether `GoogleAdsFieldService` exposes `enum_values`, `data_type` or `is_repeated` in v26 was not confirmed (the guide page does not mention them).
- No machine-readable source of "required on create" was found; the published protos and REST discovery document carry the same free-text annotations, and this was not verified this session.
- Access-level restrictions on `RecommendationService` are not stated on its guide (the earlier notes list keyword planning, not recommendations, as blocked at Explorer).
