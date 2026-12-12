# Ad account connection and campaign-creation fields: Microsoft Advertising, Amazon Ads, Apple Ads (as of December 2026)

Scope notes for the reader: approvals, MCP availability, rate limits and smaller platforms are covered in `research_notes/Ad platform API and MCP access/microsoft_amazon_apple_others.md` and are not repeated here. Field markers used below: **R** = required, **C** = conditionally required (condition stated), **O** = optional, **RO** = read-only. All sources were read as raw primary documentation on 2026-12-12 unless flagged.

## 1. Connection flow and what to store once per customer

### Takeaway
All three are OAuth-based but differ in shape: Microsoft and Amazon use a per-user authorization-code grant that yields a refresh token plus account identifiers that must be discovered and stored; Apple's documented developer flow is a client-credentials grant signed with a customer-generated key (no refresh token), and every call is scoped by an `adAccountId` header. For Amazon, the account list must be fetched per region (NA, EU, FE) and each marketplace is a separate `profileId`.

### Cited Findings

**Microsoft Advertising**
- Authorization request: `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` with `client_id`, `response_type=code`, `redirect_uri`, `response_mode=query`, `scope=openid offline_access https://ads.microsoft.com/msads.manage`, `state`; tenant `common` accepts both personal Microsoft accounts and work accounts; `prompt` is optional; each user must grant consent in a browser at least once; the authorization code lives about 5 minutes — [Source](https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-consent?view=bingads-13)
- Token exchange: POST form-encoded to `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token` with `client_id` (R), `client_secret` (R for web apps), `code`, `grant_type=authorization_code`, `redirect_uri`, `scope` (R); `code_verifier` (PKCE) recommended. Refresh uses `grant_type=refresh_token` with `refresh_token`, `client_id`, `client_secret`, `scope` — [Source](https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-get-tokens?view=bingads-13)
- Refresh tokens "do not have specified lifetimes", can be invalidated at any time (for example password change or permission removal), and each refresh returns a new refresh token that must replace the stored one; server-side apps should be registered as web apps with a client secret — [Source](https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth-get-tokens?view=bingads-13)
- Google sign-in is supported as an additional identity provider through a request header `IdentityProvider`; a developer token is still required — [Source](https://learn.microsoft.com/en-us/advertising/guides/authentication-oauth?view=bingads-13)
- REST request headers: `Authorization: Bearer <access token>` and `DeveloperToken` on every call; Campaign Management calls additionally carry `CustomerAccountId` (ad account ID) and `CustomerId` (manager/customer ID), documented as "required for most service operations, and as a best practice you should always set it" — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigns?view=bingads-13)
- Account discovery step 1: `POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query` (GetUser) with `UserId` null returns the authenticated `User` and `CustomerRoles` (one per customer the user can access); only `Authorization` and `DeveloperToken` headers are needed — [Source](https://learn.microsoft.com/en-us/advertising/customer-management-service/getuser?view=bingads-13)
- Account discovery step 2: `POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Accounts/Search` (SearchAccounts) with `Predicates` (exactly one predicate, for example on `UserId`; an `AccountLifeCycleStatus` predicate needs a second one) and `PageInfo`; returns `AdvertiserAccount` objects — [Source](https://learn.microsoft.com/en-us/advertising/customer-management-service/searchaccounts?view=bingads-13)
- `AdvertiserAccount` fields worth storing: `Id` (the value for `CustomerAccountId` and body `AccountId`), `ParentCustomerId` (the value for `CustomerId`), `Name`, `Number`, `CurrencyCode` (read-only after creation), `TimeZone`, `AccountLifeCycleStatus`, `AccountFinancialStatus`, `PauseReason`; `PaymentMethodType` is returned as NULL by GetAccount and SearchAccounts, so the payment method cannot be read this way — [Source](https://learn.microsoft.com/en-us/advertising/customer-management-service/advertiseraccount?view=bingads-13)
- SOAP is supported only through 31 January 2027; non-SDK clients should use the REST URL shown on each reference page — [Source](https://learn.microsoft.com/en-us/advertising/guides/migrate-to-rest?view=bingads-13)

**Amazon Ads**
- Consent URL depends on region: NA `https://www.amazon.com/ap/oa`, EU `https://eu.account.amazon.com/ap/oa`, FE `https://apac.account.amazon.com/ap/oa`; parameters `client_id`, `scope=advertising::campaign_management`, `response_type=code`, `redirect_uri` (must be an Allowed Return URL of the Login with Amazon security profile); the authorization code expires after 5 minutes — [Source](https://advertising.amazon.com/API/docs/en-us/guides/get-started/create-authorization-grant)
- Token endpoints: NA `https://api.amazon.com/auth/o2/token`, EU `https://api.amazon.co.uk/auth/o2/token`, FE `https://api.amazon.co.jp/auth/o2/token`; POST `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `client_secret`; response has `access_token` (valid 3600 s), `refresh_token`, `token_type`, `expires_in` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/get-started/retrieve-access-token)
- Refresh tokens issued on or after 30 July 2026 expire 365 days after consent; they also become invalid when the user revokes access, the app is removed, or Login with Amazon credentials change, and the token call then returns 400 `invalid_grant` (the customer must re-consent) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/account-management/authorization/refresh-tokens)
- `GET /v2/profiles` returns one profile per marketplace with `profileId`, `countryCode`, `currencyCode`, `timezone`, and `accountInfo` (`marketplaceStringId`, `id` (entity ID), `type`, `name`, `validPaymentMethod`); it only returns profiles for the region of the API host called, so NA, EU and FE hosts must each be queried — [Source](https://advertising.amazon.com/API/docs/en-us/guides/get-started/retrieve-profiles)
- Account types: `seller` and `vendor` can use Sponsored Products, Sponsored Brands and Sponsored Display (sellers need Brand Registry for SB and SD); `agency` type is for Amazon DSP and data providers. `/v2/profiles` does not list DSP advertiser accounts — [Source](https://advertising.amazon.com/API/docs/en-us/guides/account-management/authorization/profiles)
- Global ads accounts (`adsAccountId` of form `amzn1.ads-account.g.*`) can be listed with `status`, `countryCodes` and `alternateIds` (profileId or entityId per country) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/account-management/accounts/retrieve-accounts)
- Unified API (v1) headers: `Amazon-Ads-ClientId` and `Authorization` required; `Amazon-Advertising-API-Scope` (profile ID) required for most sponsored-ads requests; `Amazon-Ads-AccountId` required for DSP, cross-product and reporting requests — [Source](https://advertising.amazon.com/API/docs/en-us/reference/amazon-ads/getting-started)

**Apple Ads**
- Documented developer flow: an account admin invites a user with an API role; that user generates an EC P-256 key pair, uploads the public key in Account Settings > API and receives `clientId`, `teamId`, `keyId`; the client builds an ES256 JWT client secret (`kid`=keyId, `iss`=teamId, `sub`=clientId, `aud`=`https://appleid.apple.com`, lifetime up to 180 days) and POSTs to `https://appleid.apple.com/auth/oauth2/token` with `grant_type=client_credentials`, `scope=searchadsorg`; the access token lasts 3600 s and there is no refresh token — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/implementing-oauth-for-the-apple-ads-platform-api)
- Calls use `Authorization: Bearer` plus `X-AP-Context: adAccountId={adAccountId}` for ad-account-scoped operations — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/calling-apple-ads-platform-api)
- Discovery without the context header: `GET /v1/me` (userId, orgId) and `GET /v1/acls` (list of ad accounts with the caller's roles) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/org-me)
- `GET /v1/ad-accounts/{id}` returns an AdAccount with `currency`, `timezone`, `paymentModel` (`PAYG` or `LOC`), `systemStatus` with `systemStatusReasons` (for example `NO_PAYMENT_METHOD_ON_FILE`), `productFeatures` and `delegations` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/adaccount)
- Apple's help page describes a separate third-party route in which a platform registers with Apple and customers authorize it (one third-party provider per account) — [Source](https://ads.apple.com/app-store/help/campaigns/0022-use-the-apple-ads-platform-api)

### Inferences
- Store once per customer — Microsoft: refresh token (rotating), user Id, per account `AccountId`, `CustomerId`, `CurrencyCode`, `TimeZone`, account status. Amazon: refresh token plus consent date (to pre-empt the 365-day expiry), region, per marketplace `profileId`, `countryCode`, `currencyCode`, `timezone`, account `type`, entity ID, `validPaymentMethod`, and `adsAccountId` where present. Apple: `clientId`, `teamId`, `keyId` and the private key (or third-party grant), `orgId`, per ad account `adAccountId`, `currency`, `timezone`, `paymentModel`, `productFeatures`, and the app `adamId` list.
- Amazon account `type` should drive which ad products the form offers (seller without Brand Registry: Sponsored Products only).
- With Apple's documented flow the portal would hold a customer's private key, which is a heavier security burden than a refresh token; the third-party registration route avoids that.

### Gaps
- Microsoft access-token lifetime value and a firm refresh-token lifetime are not stated on the pages read.
- Apple: the technical steps (endpoints, scopes, token lifetimes) of the third-party authorization route are not in the developer documentation pages read; only the help page mentions it.
- Amazon: optional authorization parameters (for example `state`) are on the authorization-grants page, which was not read in detail.

## 2. One-time prerequisites the API cannot do

### Takeaway
None of the three lets a third party create a ready-to-spend account purely by API for an ordinary customer: account sign-up, payment method, and (for Apple) App Store Connect linkage and key upload are done by the customer in the platform's own UI. Amazon and Apple only advertise things that already exist on their platforms (Amazon products/brands, Apple apps or validated Maps brands), with one exception: Amazon Sponsored Display for non-sellers, US only.

### Cited Findings

**Microsoft Advertising**
- Users cannot be created programmatically; the customer signs up in the web application (first user becomes Super Admin) or is invited with `SendUserInvitation`; role determines whether the user can manage campaigns — [Source](https://learn.microsoft.com/en-us/advertising/guides/customer-accounts?view=bingads-13)
- Conversion tracking needs a UET tag created once (web application or API) and its script added to every page of the customer's website; UET is "a prerequisite for conversion tracking and remarketing" — [Source](https://learn.microsoft.com/en-us/advertising/guides/universal-event-tracking?view=bingads-13)
- Performance Max "basic setup" starts with a UET tag and a conversion goal (not required if an offline conversion goal is used); retail Performance Max and feed-based Audience ads need a Microsoft Merchant Center store — [Source](https://learn.microsoft.com/en-us/advertising/guides/performance-max?view=bingads-13)
- Political campaigns are not supported; `IsPolitical=true` fails with `PoliticalCampaignsAreNotSupported` — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)

**Amazon Ads**
- Sponsored ads advertise existing catalogue items: Sponsored Products ads reference a SKU (sellers) or ASIN (vendors) and "products must be in stock in order for the ad to serve" — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-products/product-ads)
- Sponsored Brands "is available to vendors and sellers"; a seller with an approved brand must pass a `brandEntityId` (from `GET /brands`); images and videos are uploaded and registered through the creative asset library before the ad is created — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-brands/overview)
- Advertisers who do NOT sell on Amazon: Sponsored Display is available to them through the API, US marketplace only. It requires Partner Network membership with a manager account, the advertiser's Login with Amazon consent, acceptance of the Ads Agreement through a terms token (the user must click Accept at the returned `termsUrl`), account registration, and billing set up (pay by invoice or credit card) before campaigns can run — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/get-started)
- Account registration call `POST /adsAccounts` takes account name, country and business details (legal name, phone, website, address); only a direct employee of the business may register — [Source](https://advertising.amazon.com/API/docs/en-us/guides/account-management/accounts/create-accounts)
- The account registration API is listed among closed betas — [Source](https://advertising.amazon.com/API/docs/en-us/developer/betas)
- Sponsored TV is open beta in BR, CA, MX, UK and US and its ads reference products (ASINs) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-tv/overview)

**Apple Ads**
- Apple Ads campaigns promote only two object types: `APPSTORE_APP` (an existing App Store app, by adamId) or `BUSINESS_BRAND` (a validated brand on Apple Maps); there is no website-destination campaign — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/campaigncreate)
- App promotion requires an ad account with `productFeatures: APPSTORE_APP_MANUAL` and a content-provider delegation (linked App Store Connect account); `productFeatures` is immutable — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/ad-account-endpoints)
- The app must be eligible (available for purchase, download or pre-order in the storefront); check with `POST /v1/eligibilities/apps/query` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/app-eligibility-endpoints)
- App Store ad creatives are the app's default or custom product pages, which are authored in App Store Connect, not uploaded through the ads API — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/creatives-endpoints)
- Apple Maps ads require an Apple Ads profile, a validated brand with `eligibility.status: ELIGIBLE`, an ad account with `productFeatures: ["BUSINESS_BRAND_MANUAL"]` and a `BUSINESS_BRAND` delegation, uploaded image assets, and location groups — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/journey-apple-maps-brand-ads)
- Maps geo search returns results for the United States and Canada only — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/geo-targeting-endpoints)
- The API key upload and user role assignment happen in the Apple Ads UI (Account Settings) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/implementing-oauth-for-the-apple-ads-platform-api)

### Inferences
- The onboarding checklist should verify, not assume: Microsoft account status fields; Amazon `validPaymentMethod` and account type; Apple `systemStatus` and `systemStatusReasons` of the ad account.
- A generic "promote my website" campaign maps cleanly only to Microsoft among these three; Amazon (outside US non-seller Sponsored Display) and Apple need a product, brand or app picker instead of a URL field.

### Gaps
- Microsoft: whether a missing payment method blocks `AddCampaigns` or only delivery is not stated on the pages read; `PaymentMethodType` cannot be read from SearchAccounts.
- Amazon: Sponsored TV eligibility for non-sellers and Amazon DSP onboarding requirements were not verified in this pass (DSP facts in the background file come from the earlier research).
- Amazon: whether the registration API has left closed beta by December 2026 is unconfirmed beyond the betas page.
- Apple: how a brand becomes "validated" for Maps (process, timing) is not described on the pages read.

## 3. Creation call chain, in order, with required and optional fields

### Takeaway
Microsoft: (budget) → campaign → location criteria → ad group → keywords → ad, or for Performance Max campaign → criteria → asset group. Amazon (unified v1 API): campaign → ad group → ad → targets, each a batch POST. Apple: campaign → ad group → keywords → (creative → ad, only when using a custom product page or Maps). Apple's current field names differ completely from the older v5 Campaign Management API.

### Cited Findings

**Microsoft Advertising (REST, v13; base `https://campaign.api.bingads.microsoft.com/CampaignManagement/v13`)**
- Optional shared budget: `POST /Budgets` with `Budgets[]` (max 100): `Name` (R, ≤255 chars, unique), `Amount` (R), `BudgetType` (R; only `DailyBudgetStandard` is valid) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/budget?view=bingads-13)
- `POST /Campaigns` body: `AccountId` (R), `Campaigns[]` (R, max 100 per call); response `CampaignIds[]` (null at failed indexes) and `PartialErrors[]` — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigns?view=bingads-13)
- Campaign fields: `Name` (R, ≤128 chars, unique among active/paused campaigns); `BudgetType` and `DailyBudget` (C: required when `BudgetId` is not set); `BudgetId` (O, shared budget); `TimeZone` (marked "Add: Required" although the same row is labelled deprecated); `CampaignType` (O, default `Search`; values include `Search`, `Audience`, `PerformanceMax`, `Shopping`); `Languages` (C: required for Audience campaigns, which must use `All`; otherwise optional if the ad group sets a language); `BiddingScheme` (O; default for Search is EnhancedCpc); `Status` (O; default `Paused`); `Settings` (C: required for Shopping and for Performance Max, see below); `TrackingUrlTemplate`, `FinalUrlSuffix`, `UrlCustomParameters` (O) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)
- Campaign `StartDate` and `EndDate`: "Currently, this will only be honored for Audience campaigns"; required with `LifetimeBudgetStandard` (end at most one year after start), and `UseCampaignLevelDates` must be true for lifetime budgets — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)
- Location targeting: `POST /CampaignCriterions` with `CriterionType` = `Targets` and up to 100 criterions per request; a `LocationCriterion` needs `LocationId` (R) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigncriterions?view=bingads-13)
- `LocationIntentCriterion.IntentOption` default is `PeopleInOrSearchingForOrViewingPages`; `PeopleIn` restricts to people physically in the location — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/locationintentcriterion?view=bingads-13)
- `POST /AdGroups` body: `CampaignId` (R), `AdGroups[]` (R, max 1,000). Ad group fields: `Name` (R, ≤256 chars); `CpcBid` (O; defaults to the currency minimum); `StartDate` (O; defaults to today) and `EndDate` (O; null = no end); `Language` (C: required for most campaign types when the campaign has no languages; not settable for Audience campaigns); `Network` (O; default `OwnedAndOperatedAndSyndicatedSearch`; not applicable to Audience); `Status` (O; default `Paused`); `Settings` (O) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/adgroup?view=bingads-13)
- `POST /Keywords` body: `AdGroupId` (R), `Keywords[]` (R, max 1,000). Keyword fields: `Text` (R, ≤100 chars, read-only afterwards), `MatchType` (R), `Bid` (O), `Status` (O; default Active), `FinalUrls` (O) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/keyword?view=bingads-13)
- `POST /Ads` body: `AdGroupId` (R), `Ads[]` (R, max 50). ResponsiveSearchAd: `Headlines` (R, 3–15), `Descriptions` (R, 2–4), `FinalUrls` (R), `Path1`/`Path2` (O), `FinalMobileUrls` (O), `Status` (O) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad?view=bingads-13)
- Audience campaign chain: campaign (`CampaignType=Audience`, `Languages` includes `All`) → ad group (Language and Network cannot be set; include a `TargetSetting`) → `AddMedia` for images (at minimum one landscape image) → `ResponsiveAd` with `Images` → ad group criteria (age, gender, location, radius, company, industry, job function) → read back the ad group and confirm `PrivacyStatus` is Active — [Source](https://learn.microsoft.com/en-us/advertising/guides/audience-ads?view=bingads-13)
- ResponsiveAd fields for audience ads: `BusinessName` (R, ≤25 chars), `Headlines` (R, 1–15), `Descriptions` (R, 1–5), `LongHeadlines` (C: 1–5, required unless the campaign is associated with a store), `Images` (R), `FinalUrls` (R), `ImpressionTrackingUrls` (O, up to 2); `CallToAction` is not applicable to audience ads (required for multimedia ads) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivead?view=bingads-13)
- `POST /Media` body: `AccountId` (R), `Media[]` (max 10 per call); Image has `Data` (base64) and `MediaType` (R; `GenericImage` recommended) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/image?view=bingads-13)
- Performance Max campaign: `CampaignType=PerformanceMax` (R); `BiddingScheme` must be MaxConversionValue (optional target ROAS) or MaxConversions (optional target CPA); `DailyBudget` (R; shared budgets not supported); a `PerformanceMaxSetting` in `Settings` (R); max 300 Performance Max campaigns per account and 100 asset groups per campaign; location, location intent, radius and day-time targets are campaign-level only — [Source](https://learn.microsoft.com/en-us/advertising/guides/performance-max?view=bingads-13)
- `POST /AssetGroups` body: `CampaignId` (R), `AssetGroups[]` (max 100). Asset group fields: `Name` (R, ≤256 chars), `BusinessName` (R, ≤25 chars), `CallToAction` (R), `Headlines` (3–15), `LongHeadlines` (1–5), `Descriptions` (2–5) and `Images` (at least 1 `LandscapeImageMedia` and 1 `SquareImageMedia`) — each C: required unless the campaign is associated with a store; `FinalUrls` (R per the element table); `Path1`/`Path2`, `StartDate`, `EndDate`, `Videos` (O); `Status` (O; default `Paused`) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/assetgroup?view=bingads-13)

**Amazon Ads (unified Amazon Ads API v1; product-specific v3/v4 endpoints still exist)**
- Amazon states v1 "will eventually fully replace the ad product-specific APIs" and recommends it for new integrations; it covers Sponsored Products, Sponsored Brands, Sponsored Display, Sponsored TV and DSP, with each call bound to one ad product — [Source](https://advertising.amazon.com/API/docs/en-us/reference/amazon-ads/overview)
- Step 1 `POST /adsApi/v1/create/campaigns` with `{campaigns:[...]}`. Sponsored Products: `adProduct` = `SPONSORED_PRODUCTS` (R), `name` (R), `state` (R; `ENABLED`, `PAUSED`, also `DRAFT`/`PROPOSED` in the enum), `startDateTime` (R), `marketplaceScope` (R), `autoCreationSettings.autoCreateTargets` (R; true = automatic targeting, false = manual), `budgets[]` (R) with `budgetType` = `MONETARY`, `budgetValue.monetaryBudgetValue.monetaryBudget.value`, `recurrenceTimePeriod` = `DAILY`; optional `endDateTime`, `marketplaces`, `countries`, `portfolioId`, `optimizations.bidSettings` (bid strategy, placement adjustments), `tags` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/campaign)
- Sponsored Brands campaign: same core fields plus `costType` (R; `CPC` or `VCPM`) and `optimizations.goalSettings.kpi` (R); `brandId`, `endDateTime`, `portfolioId` optional — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/campaign)
- Step 2 `POST /adsApi/v1/create/adGroups`: `adProduct` (R), `campaignId` (R), `name` (R), `state` (R); Sponsored Products also requires `bid.defaultBid`; Sponsored Brands has no ad-group bid — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/ad-group)
- Step 3 `POST /adsApi/v1/create/ads`: `adProduct`, `adType`, `creative`, `state` (all R) plus `adGroupId`. Sponsored Products: `adType` = `PRODUCT_AD`, `creative.productCreative.productCreativeSettings.advertisedProduct.productId` and `productIdType` (SKU for sellers, ASIN for vendors). Sponsored Brands: `adType` = `COMPONENT`, `name`, and one `creative.componentCreative` settings block (manual collection: brand, 3–10 products, landing page type; video: `videos[{assetId, assetVersion}]`; store spotlight: brand, logo, card headlines, landing page) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/ad)
- Step 4 `POST /adsApi/v1/create/targets`: `adProduct`, `negative`, `state`, `targetType`, `targetDetails` (all R) plus `adGroupId` (or `campaignId` for campaign-level negatives); `KEYWORD` → `keywordTarget.keyword` and `matchType` (`BROAD`, `PHRASE`, `EXACT`); `PRODUCT`, `PRODUCT_CATEGORY`, `THEME` also exist; Sponsored Brands targets require `bid.bid` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/target)
- Sponsored Products manual campaigns need at least one keyword or product/category target per ad group; automatic campaigns create their targets automatically (bids can be adjusted afterwards) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-products/get-started/manual-campaigns)
- Worked v1 payloads for Sponsored Products, Sponsored Brands, Sponsored Display, Sponsored TV and DSP are published — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/example-payloads)
- Sponsored Display (product-specific API) order: campaign → ad group → product ad → targeting clauses, with one creative per ad group; tactics `T00020` (contextual) and `T00030` (audiences) — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/overview)
- Non-seller Sponsored Display: campaign with tactic `T00030` only, start date, end date, daily budget, `costType` cpc or vcpm; ad group `bidOptimization` clicks or reach (conversions not supported); audience targets via `POST /sd/targets`; product ad with `adGroupId`, `campaignId`, `landingPageURL`, `landingPageType: OFF_AMAZON_LINK`, `adName`, `state`; creative with headline, logo and custom images; optional US location targeting — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/get-started)
- Sponsored TV order: campaign → ad group → target → asset upload → creative → ad → moderation — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-tv/campaigns/get-started)

**Apple Ads (Apple Ads Platform API v1, base `https://api.ads.apple.com/v1`)**
- `POST /v1/campaigns` (CampaignCreate): `name` (R, ≤200 chars), `adAccountId` (R), `billingEvent` (R; `TAPS` for App Store), `promotedObjectType` (R; `APPSTORE_APP` or `BUSINESS_BRAND`), `promotedObjectId` (R; the app's adamId as a string, or the brand ID), `dailyBudget.value` (R; Money with `amount` as decimal string, `currency` optional but must match the account), `targeting` (R; `supplySource.include`, `supplyPlacement.include`, `countryOrRegion.include` with ISO alpha-2 codes); optional per schema: `startTime`, `endTime`, `status`, `bidStrategy`, `sharedBudgets`, `regulationResponses`; `invoiceDetail` (C: required for line-of-credit accounts) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/campaigncreate)
- Conflict: the Create a Campaign endpoint page lists `bidStrategy`, `startTime` and `endTime` in its required-fields table, while the CampaignCreate schema marks them optional and the App Store journey example omits the dates — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/post-campaigns)
- Placements: `APPSTORE_SEARCH_RESULTS`, `APPSTORE_SEARCH_TAB`, `APPSTORE_TODAY_TAB`, `APPSTORE_PRODUCT_PAGES`; bid strategy pairings `MANUAL_CPT`→`TAP` and `MAX_CONVERSIONS`→`INSTALL` for App Store — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/campaigns-endpoints)
- `POST /v1/adgroups` (AdGroupCreate): `name` (R), `campaignId` (R), `pricingModel` (R; `CPT` with TAPS billing); optional `startTime`, `endTime`, `status`, `automatedKeywordsOptIn` (Search Match), `bidStrategy` (inherits from campaign if omitted; `bid` is the max cost per tap), `targeting` (device class, age, gender, admin area, locality, daypart, and others) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/adgroupcreate)
- `POST /v1/keywords` (KeywordCreate): `adGroupId` (R), `text` (R); optional `matchType` (`EXACT`, `BROAD` for App Store search results), `bid`, `status`; keywords cannot be created inline with the ad group — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/keywordcreate)
- `POST /v1/negative-keywords`: `text` (R) and exactly one of `campaignId` or `adGroupId` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/negativekeywordcreate)
- `POST /v1/creatives` (CreativeCreate, account-level and reusable): `name` (R), `creativeType` (R; `DEFAULT_PRODUCT_PAGE`, `CUSTOM_PRODUCT_PAGE`, `LOCAL_ADS_SEARCH_CREATIVE`), `destination.destinationType` (R) with `parameters.adamId` and `productPageId` (C: required for custom product pages) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/creativecreate)
- `POST /v1/ads` (AdCreate): `adGroupId` (R), `creativeId` (R; creative must be VALID), `name` (R), `status` (R); only one enabled ad per ad group — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/adcreate)
- Maps chain: query brand → upload assets → create location group → campaign (`promotedObjectType: BUSINESS_BRAND`, `supplySource: MAPS`; omit `supplyPlacement` to cover both `MAPS_SEARCH_RESULTS` and `MAPS_SEARCH_HOME`) → ad group with location targeting → creative → ad — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/journey-apple-maps-brand-ads)

### Inferences
- "Start and end dates" on a Microsoft Search campaign must be implemented on the ad group (`StartDate`/`EndDate`), because campaign-level dates are honoured only for Audience campaigns. For Performance Max the asset group carries the dates.
- Microsoft entities default to `Paused`; a one-click publish must explicitly set campaign, ad group (and asset group) `Status` to `Active`.
- For Apple search results campaigns an ad and creative are optional: without them the default product page is shown (not explicitly confirmed on the pages read, hence listed here rather than as a finding).
- A single shared form can map to: name, daily budget, start/end, countries, keywords with match types, bid — on all three; "headlines/descriptions/landing URL" only on Microsoft; "products (ASIN/SKU)" only on Amazon; "app" only on Apple.

### Gaps
- Microsoft: the exact JSON shape of `BiddableCampaignCriterion` (CampaignId, Criterion, CriterionBid) and of `AssetLink`/`TextAsset` inside the REST body was not captured field by field; whether `TimeZone` is still enforced as required despite the deprecation label is unconfirmed.
- Microsoft: `PerformanceMaxSetting` sub-fields were not read.
- Amazon: the v1 entity guide requirement tables have columns for Sponsored Products, Sponsored Brands and DSP only; per-field requirements for Sponsored Display and Sponsored TV in v1 come only from example payloads. The merged OpenAPI spec marks `currencyCode` required in `CreateMonetaryBudget` while guide examples omit it (conflict). The guide table also marks `globalStoreSetting` as required for Sponsored Products ads without explanation.
- Apple: the required/optional conflict for `bidStrategy`, `startTime`, `endTime` noted above is unresolved; test against the live API.

## 4. Creative constraints

### Takeaway
Microsoft takes text assets and uploaded images with strict counts and character limits; Amazon Sponsored Products needs no creative at all (it uses the product listing) while Sponsored Brands, Sponsored Display and Sponsored TV need assets uploaded to the asset library and moderated; Apple App Store ads accept no uploaded creative, only product pages.

### Cited Findings

**Microsoft Advertising**
- Responsive search ad: 3–15 headlines of at most 30 characters each and 2–4 descriptions of at most 90 characters each (after dynamic-text substitution); domain plus `Path1` and `Path2` at most 67 characters; final URL at most 2,048 characters; only the first of up to 10 final URLs is used — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad?view=bingads-13)
- Responsive (audience) ad: 1–15 headlines (30 chars), 1–5 descriptions (90 chars), 1–5 long headlines (90 chars), business name up to 25 characters — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivead?view=bingads-13)
- Images: GIF, JPEG or PNG (PNG is converted to JPEG); media types for responsive ads are `GenericImage`, `Image1x1` (min 128x128), `Image191x100` (1.91:1, min 703x368), `Image4x1` (min 512x128); the page states the base64 `Data` string can contain at most 102,400 characters; an `AdvertiserAILabel` can declare AI-generated content — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/image?view=bingads-13)
- Performance Max asset group: 3–15 headlines, 1–5 long headlines, 2–5 descriptions, at least one landscape and one square image; image sub-types include `LandscapeImageMedia`, `SquareImageMedia`, `LandscapeLogoMedia`, `SquareLogoMedia` and others — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/assetgroup?view=bingads-13)

**Amazon Ads**
- Sponsored Brands: one ad type per ad group; brand logo at least 400x400 px, at most 1 MB, PNG or JPG; headline at most 50 characters (30 in Japan); video 6–45 seconds, H.264 or H.265, 1 Mbps or more, vertical 9:16 at 720x1280, 1080x1920 or 2160x3840 — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-brands/ads/video)
- Sponsored Brands product collection: 3–10 ASINs for manual collections; landing page can be a Store, a new landing page or a custom URL — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/ad)
- Sponsored Display creatives: headline, logo and custom image via `/sd/creatives`; images at least 600 px wide and 100 px high, at most 1 MB, PNG/JPG; assets uploaded in three steps (`POST /assets/upload`, PUT to the returned URL, `POST /assets/register`); a creative in PENDING_REVIEW cannot be updated — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/creatives)
- Non-seller Sponsored Display: image only (no video); minimum sizes 1200x628 (horizontal), 628x628 (square), 353x628 (vertical) with mandatory cropping coordinates — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/get-started)
- Sponsored TV video: at most 500 MB, 16:9, 6–45 seconds, at least 1920x1080, H.264 or H.265 — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-tv/creatives/overview)

**Apple Ads**
- App Store creative types are `DEFAULT_PRODUCT_PAGE` and `CUSTOM_PRODUCT_PAGE`, with `creativeSpec` empty; the ad's look comes from App Store Connect metadata — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/creativecreate)
- Maps creatives (`LOCAL_ADS_SEARCH_CREATIVE`) need a brand, uploaded image assets and promotional text; images at least 720x960 and at most 4864x4864 pixels, uploaded as multipart/form-data, and must reach `ELIGIBLE` before use — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/journey-apple-maps-brand-ads)

### Inferences
- Form validation should enforce the strictest shared text limits (30-character headlines, 90-character descriptions) for Microsoft and treat Amazon and Apple creatives as "select existing" pickers (products, brand assets, product pages).
- The 102,400-character base64 limit on the Microsoft Image page equals roughly 75 KB of binary and looks stale; test real upload limits before relying on it.

### Gaps
- Microsoft: maximum image file size and maximum pixel dimensions were not found beyond the base64 note.
- Amazon: horizontal Sponsored Brands video dimensions and maximum file size were not captured; Sponsored Brands headline and custom-image specs for collection ads were not read in full.
- Apple: promotional text length limits for Maps creatives were not captured.

## 5. Targeting lookup endpoints

### Takeaway
Country targeting is a numeric LocationId from a downloadable file on Microsoft, a marketplace/profile choice on Amazon, and an ISO country code on Apple. All three expose keyword suggestion endpoints.

### Cited Findings

**Microsoft Advertising**
- Location IDs come from a CSV file whose temporary URL is returned by `POST /CampaignManagement/v13/GeoLocationsFileUrl/Query` (`Version` 2.0, `LanguageLocale`); the URL expires (about 15 minutes) and `LastModifiedTimeUtc` should be stored to avoid re-downloading — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/getgeolocationsfileurl?view=bingads-13)
- The file covers country/region, state, county, metro area, postal code and city; new columns can be added at any time — [Source](https://learn.microsoft.com/en-us/advertising/guides/geographical-location-codes?view=bingads-13)
- If an ad group has any geo criteria, none of the campaign's geo criteria are inherited; otherwise all are inherited — [Source](https://learn.microsoft.com/en-us/advertising/guides/show-ads-target-audience?view=bingads-13)
- Keyword ideas: `POST https://adinsight.api.bingads.microsoft.com/AdInsight/v13/KeywordIdeas/Query` with `SearchParameters`, `IdeaAttributes` (for example Keyword, Competition, MonthlySearchCounts, SuggestedBid) and `ExpandIdeas` — [Source](https://learn.microsoft.com/en-us/advertising/ad-insight-service/getkeywordideas?view=bingads-13)
- Supported campaign languages for Search include English, French, German, Spanish, Italian, Dutch and others; Audience campaigns must use `All` — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)

**Amazon Ads**
- Geography is the marketplace: each profile is one marketplace, and a v1 campaign sets `marketplaceScope` and `marketplaces` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/campaign)
- Sponsored Products lookups: keyword recommendations `POST /sp/targets/keywords/recommendations`, bid recommendations `POST /sp/targets/bid/recommendations`, product recommendations, category list `GET /sp/targets/categories`, and product eligibility `POST /eligibility/product/list` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-products/get-started/manual-campaigns)
- v1 also exposes `POST /adsApi/v1/query/products`, `/query/brandStores` and `/query/recommendations` (from the published OpenAPI specification) — [Source](https://d1y2lf8k3vrkfu.cloudfront.net/openapi/en-us/dest/AmazonAdsAPIALLMerged_prod_3p_ALL.json)
- Non-seller Sponsored Display supports US location targeting by city, state, zip and DMA — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/locations)

**Apple Ads**
- App lookup: `GET /v1/search/apps` and `GET /v1/apps/{adamId}` (returns available storefronts) — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/search-apps-endpoints)
- Geo search: `GET /v1/search/geo?supplySource=APPSTORE|MAPS&query=...`; App Store returns country, admin area and locality — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/geo-targeting-endpoints)
- Keyword suggestions: `POST /v1/suggestions/keywords/query` (needs `promotedObjectId` and `promotedObjectType`; returns popularity 0–100), plus phrase, category and target-CPA suggestion endpoints — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/suggestions-endpoints)
- Custom product pages are listed through the product pages endpoints — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/product-pages-endpoints)

### Inferences
- The portal needs a cached country-name to Microsoft LocationId table, refreshed when `LastModifiedTimeUtc` changes; Amazon and Apple can take ISO codes directly.
- A multi-country campaign on Amazon means one campaign per marketplace profile unless global campaigns (`marketplaceScope: GLOBAL`) are used.

### Gaps
- Amazon global-campaign behaviour (which accounts are eligible, how budgets split) was not read in detail.
- Apple: which countries or regions are valid per placement beyond the app's storefront list was not enumerated.

## 6. Budget rules, minimums and currency units

### Takeaway
All three take budgets as decimal amounts in the account's own currency (not micros or cents), and none lets the campaign choose a different currency. Minimums are documented for Microsoft and Amazon; Apple minimums were not found.

### Cited Findings

**Microsoft Advertising**
- Budget and bid amounts are decimals in the account currency, fixed when the account is created — [Source](https://learn.microsoft.com/en-us/advertising/customer-management-service/advertiseraccount?view=bingads-13)
- Minimums for USD: bid 0.05–1,000.00, minimum daily budget 0.05, monthly budget 5.00–30,000,000.00; EUR: bid 0.05–1,000.00, minimum daily budget 0.05; values are "subject to change" — [Source](https://learn.microsoft.com/en-us/advertising/guides/currencies?view=bingads-13)
- Budget types: `DailyBudgetStandard` everywhere; `DailyBudgetAccelerated` and `LifetimeBudgetStandard` only for Audience campaigns with unshared budgets; daily overspend is "usually" kept below 100% above the daily limit — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)
- The service derives a monthly limit as daily budget times days in the month and pauses the campaign when it is depleted — [Source](https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies?view=bingads-13)
- Bid strategies by campaign type: EnhancedCpc and MaxClicks (Search, Shopping), MaxConversions (Audience, Search, Shopping, Performance Max), MaxConversionValue (Shopping, Performance Max), ManualCpc/ManualCpm/ManualCpv (Audience), TargetCpa (Search) — [Source](https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies?view=bingads-13)

**Amazon Ads**
- Budgets and bids are decimal amounts in the marketplace's local currency. Sponsored Products US: bid 0.02–1,000 USD, daily budget 1–1,000,000 USD; Sponsored Brands US: CPC bid 0.10–49 (video 0.25–49), daily budget minimum 1, lifetime minimum 100; Sponsored Display US: CPC bid 0.02–1,000, vCPM bid 1–1,000 — [Source](https://advertising.amazon.com/API/docs/en-us/reference/concepts/limits)
- v1 budget `recurrenceTimePeriod` enum is `DAILY`, `LIFETIME` or `MONTHLY`; currency is returned read-only on bids — [Source](https://advertising.amazon.com/API/docs/en-us/guides/campaign-management/entities/campaign)
- Non-seller Sponsored Display daily budget has "no minimums" — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/get-started)

**Apple Ads**
- `dailyBudget.value` is a Money object: `amount` is a decimal string and `currency` must match the ad account currency — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/money)
- Budget orders are now "shared budgets" (`/v1/shared-budgets`), available only to line-of-credit (monthly invoicing) accounts; a campaign with a shared budget still requires `dailyBudget` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/budget-orders-endpoints)
- SharedBudgetCreate requires `name`, `startTime` (tomorrow or later), `value`, `adAccountIds`, `invoiceDetail`; `endTime` optional — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/sharedbudgetcreate)
- Daily budget recommendations are available through the API (App Store journey guide), alongside keyword and target-CPA suggestion endpoints — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/journey-app-store-ads)

### Inferences
- The form should display and validate budget in each connected account's currency and never convert silently; one form budget across platforms implies per-platform amounts.
- Apple has no lifetime campaign budget in the fields read, so an end date plus daily budget is the only spend cap for pay-as-you-go accounts.

### Gaps
- Apple: minimum daily budget and minimum bid values are not stated on the pages read.
- Amazon: full per-marketplace minimum table (only US and a few others noted) should be loaded from the limits page at build time.
- Microsoft: minimum budget for Audience and Performance Max campaigns specifically was not confirmed (the table read is headed "Keyword and Cpc").

## 7. Validation, dry-run and error format (partial success)

### Takeaway
None of the three documents a validate-only flag for campaign creation. Microsoft and Amazon offer a sandbox or test accounts instead. All three batch endpoints report per-item failures, but in different shapes, and Microsoft and Amazon can succeed partially within one call.

### Cited Findings

**Microsoft Advertising**
- Add operations return an ID array aligned with the request (null where an item failed) plus `PartialErrors[]`, whose order does not match the request — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigns?view=bingads-13)
- Each `BatchError` has `Index` (zero-based position of the failed item), `Code` (numeric), `ErrorCode` (symbolic string), `Message`, `Details` and `FieldPath` (format subject to change) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/batcherror?view=bingads-13)
- Common request-level errors: 105 (wrong token for the environment), 106 (user lacks access to the entity), 117 `CallRateExceeded` (retry after 60 seconds) — [Source](https://learn.microsoft.com/en-us/advertising/guides/handle-service-errors-exceptions?view=bingads-13)
- Sandbox: separate endpoints and credentials, ads are not served, supports only outlook.com Microsoft accounts, and may be down without notice — [Source](https://learn.microsoft.com/en-us/advertising/guides/sandbox?view=bingads-13)

**Amazon Ads**
- v1 create calls accept 1–1,000 items and return HTTP 207 with `success[{..., index}]`, `partialSuccess[{..., errors, index}]` and `error[{errors[{code, message, fieldLocation}], index}]` (from the published OpenAPI specification) — [Source](https://d1y2lf8k3vrkfu.cloudfront.net/openapi/en-us/dest/AmazonAdsAPIALLMerged_prod_3p_ALL.json)
- Request-level errors include 401 for a missing or wrong scope header, 422 and 429 — [Source](https://advertising.amazon.com/API/docs/en-us/reference/concepts/errors)
- Test accounts: no ads served, no billing, no performance data; require scope `advertising::test:create_account` — [Source](https://advertising.amazon.com/API/docs/en-us/guides/account-management/test-accounts/overview)
- An optional pre-moderation API exists for checking creative content before submission — [Source](https://advertising.amazon.com/API/docs/en-us/guides/moderation/pre-moderation)

**Apple Ads**
- Responses wrap `result`, `pagination` and `error`; errors carry `code`, `message` and `details[]` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/errorresponse)
- Bulk endpoints (for example `POST /v1/keywords/bulk-create`) take `items[{correlationId, data}]`; unless `allowPartialSuccess: true` is set, any failure rejects the whole batch; results are reported per item with `correlationId` and `success` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/bulk-operations-endpoints)

### Inferences
- The publish step needs compensation logic: because creation is a chain of separate calls on every platform, a failure at step 3 leaves an orphan campaign. Creating everything paused (Microsoft default; Amazon `PAUSED`; Apple `PAUSED`) and enabling only after the full chain succeeds is the safe pattern.
- Client-side validation of counts, lengths and minimums (sections 4 and 6) is the only "dry run" available in production.

### Gaps
- No validate-only or dry-run parameter was found for any of the three; absence in the pages read is not proof it does not exist (not checked: Microsoft Bulk service options).
- Amazon: the semantics of `DRAFT` and `PROPOSED` states per ad product were not confirmed.
- Apple: no sandbox or test-account facility was found on the pages read.

## 8. Publishing and status (paused vs active, review, polling)

### Takeaway
Review is asynchronous on all three and must be polled: Microsoft exposes an `EditorialStatus` per ad and keyword, Amazon a computed `deliveryStatus` with reasons plus moderation status for creatives, Apple a `systemStatus`/`displayStatus` with reason codes. Microsoft creates entities paused by default; Amazon and Apple take an explicit state.

### Cited Findings

**Microsoft Advertising**
- Campaign `Status` defaults to `Paused` on add (values `Active`, `Paused`; the service auto-pauses when budget is depleted) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)
- Ad group `Status` defaults to `Paused` (values `Active`, `Paused`, read-only `Expired`) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/adgroup?view=bingads-13)
- Asset group `Status` defaults to `Paused`; keyword status defaults to Active — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/assetgroup?view=bingads-13)
- Ad `EditorialStatus` values: `Active` (passed), `ActiveLimited` (passed in some markets, pending elsewhere), `Disapproved`, `Inactive` (under review) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/adeditorialstatus?view=bingads-13)
- Rejection reasons: `POST /CampaignManagement/v13/EditorialReasons/QueryByIds` with `AccountId`, `EntityType` (Ad, Keyword, ImageAsset, TextAsset) and entity-to-parent ID pairs — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/geteditorialreasonsbyids?view=bingads-13)
- Audience ad groups expose `PrivacyStatus`, which must be Active (targeting not too narrow) before ads can serve — [Source](https://learn.microsoft.com/en-us/advertising/guides/audience-ads?view=bingads-13)

**Amazon Ads**
- Create state can be `ENABLED` or `PAUSED`; "if the campaign start date is set to today, your campaign starts serving immediately" — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-products/get-started/auto-campaigns)
- Every v1 entity has a read-only `status.deliveryStatus` (`DELIVERING`, `LIMITED`, `NOT_DELIVERING`, `UNAVAILABLE`) and `deliveryReasons` (for example pending review, rejected, payment failure, out of budget, pending start date) — [Source](https://advertising.amazon.com/API/docs/en-us/reference/concepts/computed-status)
- Sponsored TV moderation can take up to 72 hours — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-tv/campaigns/get-started)
- Non-seller Sponsored Display ads stay in "Pending review" for up to 72 hours — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-display/non-amazon-sellers/get-started)
- Sponsored Brands moderation results are retrieved from the Moderation API by ad ID — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-brands/overview)

**Apple Ads**
- Campaign `status` is `ENABLED` or `PAUSED`; read-only `systemStatus` (`RUNNING`, `NOT_RUNNING`) with `systemStatusReasons` and `displayStatus` (`RUNNING`, `PAUSED`, `ON_HOLD`, `LIMITED`, `PROCESSING`, `DELETED`); omitting `startTime` starts immediately and omitting `endTime` runs indefinitely — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/campaigns-endpoints)
- Ads report review through `systemStatusReasons` such as `AD_APPROVAL_PENDING` and `AD_APPROVAL_REJECTED` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/ads-endpoints)
- Creatives have `systemStatus` `VALID`, `INVALID` or `PENDING`; rejection reasons are queried via `POST /v1/rejection-reasons/apps/query` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/creatives-endpoints)

### Inferences
- The portal status model needs at least: draft, submitted, in review, live, limited, rejected (with reason text), paused, ended — mapped from three different vocabularies.
- No push notification of review results was found for Microsoft or Apple, so periodic polling is required; Amazon Marketing Stream may offer change events but that was not verified.

### Gaps
- Typical review durations for Microsoft and Apple are not stated on the pages read.
- Microsoft: whether campaigns themselves carry any review status (beyond ads, keywords and assets) was not confirmed.

## 9. Editing and immutable fields

### Takeaway
Structural choices are locked at creation on all three (campaign type, promoted object, ad product, keyword text); budgets, bids, names, status and most targeting can be changed later.

### Cited Findings

**Microsoft Advertising**
- `CampaignType` cannot be updated; `SubType` is read-only after add; budget fields cannot be updated on a campaign that uses a shared budget (`CampaignServiceCannotUpdateSharedBudget`); campaign start date can change only before serving begins — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13)
- `AdGroupType` is read-only; the ad group start date cannot be updated after it has passed (per the element note); the end date can be extended even after expiry — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/adgroup?view=bingads-13)
- Keyword `Text` is read-only on update (delete and re-add to change it) — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/keyword?view=bingads-13)
- A criterion's `LocationId` cannot be changed on update — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/locationcriterion?view=bingads-13)
- Updating RSA `Headlines` or `Descriptions` replaces the whole asset-link list; leaving them nil keeps the existing ones — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad?view=bingads-13)

**Amazon Ads**
- Updates go through `/adsApi/v1/update/...` and deletes through `/adsApi/v1/delete/...`; the state enum includes `ARCHIVED` (from the published OpenAPI specification) — [Source](https://d1y2lf8k3vrkfu.cloudfront.net/openapi/en-us/dest/AmazonAdsAPIALLMerged_prod_3p_ALL.json)
- Sponsored Brands goal-related settings (`goal`, `costType`, `smartDefault`) are not editable after creation and the collection type cannot be changed — [Source](https://advertising.amazon.com/API/docs/en-us/guides/sponsored-brands/campaigns/get-started-with-campaigns)

**Apple Ads**
- Immutable campaign fields: `adAccountId`, `billingEvent`, `promotedObjectType`, `promotedObjectId`; `supplySource` is fixed at creation while `supplyPlacement` and `countryOrRegion` can be updated — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/campaigncreate)
- Immutable elsewhere: ad group `campaignId` and `pricingModel`; keyword `text` and `matchType`; creative `creativeType`; on ads only `status` and `name` can be updated — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/adgroupcreate)
- Updates are partial (PUT with changed fields) but arrays are replaced in full — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/calling-apple-ads-platform-api)

### Inferences
- The portal's edit screen should lock platform, campaign type, promoted product/app and keyword text, and implement "change" of those as delete-and-recreate.
- Array-replacement semantics (Apple arrays, Microsoft asset-link lists) mean an edit must send the complete desired list, not a diff.

### Gaps
- Amazon v1: a per-field list of immutable properties for Sponsored Products campaigns (for example whether `autoCreateTargets` or `startDateTime` can change after start) was not captured.
- Microsoft: whether a campaign can be moved between shared and unshared budgets freely was not confirmed.

## 10. Tracking: reporting mechanism, metrics, levels, attribution, freshness, retention

### Takeaway
Microsoft and Amazon reporting is asynchronous (submit, poll, download a file); Apple reporting is a synchronous JSON query. Amazon is mid-migration: Reporting v3 is shut off after 30 June 2027, so a new build should target the Reporting API v1 (or Marketing Stream). Conversion metrics need platform-side tracking set up beforehand (UET on Microsoft; Amazon's are native sales attribution; Apple's are installs).

### Cited Findings

**Microsoft Advertising**
- Flow: `POST https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Submit` with a typed `ReportRequest` returns `ReportRequestId`; poll `POST .../GenerateReport/Poll` until status leaves `Pending` (`Success` gives `ReportDownloadUrl`; anything else is failure); same user credentials must be used for both calls; suggested polling interval 2 to 15 minutes; the download URL is valid 5 minutes — [Source](https://learn.microsoft.com/en-us/advertising/guides/request-download-report?view=bingads-13)
- Conflict: the guide says the report request ID is valid two days, the reference says one day — [Source](https://learn.microsoft.com/en-us/advertising/reporting-service/submitgeneratereport?view=bingads-13)
- Files are ZIP-compressed Csv (default), Tsv or Xml; `ReportDownloadUrl` can be empty on Success when there is no data; `ReturnOnlyCompleteData=true` fails with `NoCompleteDataAvaliable` (2004) if processing is unfinished — [Source](https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13)
- Freshness: up to 2 hours for a click and 3 hours for a conversion to become reportable; data generally complete after 3 hours, with rare invalid-traffic adjustments taking a week or more — [Source](https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13)
- Aggregations: Summary, Hourly, Daily, Weekly, Monthly, Yearly, HourOfDay, DayOfWeek; request sets `Columns`, `Scope` (accounts, campaigns), `Time` and optional `Filter` — [Source](https://learn.microsoft.com/en-us/advertising/reporting-service/campaignperformancereportrequest?view=bingads-13)
- Campaign report columns include `TimePeriod`, `AccountId`, `CampaignId`, `CampaignName`, `CampaignStatus`, `CurrencyCode`, `Impressions`, `Clicks`, `Ctr`, `AverageCpc`, `AverageCpm`, `Spend`, `Conversions`, `ConversionRate`, `CostPerConversion`, `Revenue`, `ReturnOnAdSpend`, `AllConversions`, `ViewThroughConversions`, `ImpressionSharePercent`, `VideoViews` — [Source](https://learn.microsoft.com/en-us/advertising/reporting-service/campaignperformancereportcolumn?view=bingads-13)
- Entity levels: account, campaign, ad group, ad, keyword, search query, asset group, asset, audience, geographic, age/gender, conversion and goals reports — [Source](https://learn.microsoft.com/en-us/advertising/guides/report-types?view=bingads-13)
- Attribution is per conversion goal: `ConversionWindowInMinutes` from 1 minute to 129,600 minutes (90 days), a separate view-through window, `CountType` All or Unique, attribution model LastClick, LastTouch or DataDriven — [Source](https://learn.microsoft.com/en-us/advertising/campaign-management-service/conversiongoal?view=bingads-13)

**Amazon Ads**
- Reporting v3, v2 sponsored-ads reporting and Stream v1 are to be shut off after 30 June 2027 — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/overview)
- Reporting API v1: `POST /adsApi/v1/create/reports` with a field list (dimensions such as `date.value`, `campaign.id`, `campaign.name`; metrics such as `metric.impressions`, `metric.clicks`, `metric.totalCost`, `metric.purchases`, `metric.sales`, `metric.unitsSold`, `metric.roas`); statuses PENDING, PROCESSING, COMPLETED, FAILED; poll `POST /adsApi/v1/retrieve/reports`; download from `completedReportParts`; works across ad products and accounts — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/ads-v1/overview)
- v1 limits: one report in progress per client ID (not per advertiser) and about 100 reports per day — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/ads-v1/limits)
- v1 retention: hourly data 14 days, daily 24 months (max 120-day range per report), monthly 6 years — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/ads-v1/dates)
- v1 attribution: no 1d/7d/14d/30d metric suffixes; Sponsored Products uses a 7-day lookback for sellers and 14 days for vendors, other campaign types 14 days; conversions are reported on the traffic date; data is aggregated in the campaign time zone — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/ads-v1/dates)
- Reporting v3 (still live): `POST /reporting/reports`, poll `GET /reporting/reports/{reportId}`, gzip JSON download, up to 3 hours generation, 31-day range, 95-day lookback, columns such as impressions, clicks, cost, purchases1d/7d/14d/30d; report types campaign, targeting, search term, advertised product, purchased product — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/v3/overview)
- Freshness: initial impression and click data is available within 12 hours; conversion data is refreshed daily, weekly and monthly and is "subject to change for up to 60 days back" (Amazon recommends re-retrieving reports monthly); for DSP, invalid-traffic detection monitors traffic for up to 72 hours — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/overview)
- Amazon Marketing Stream v2 delivers datasets as Parquet files to the advertiser's S3 bucket with updates as often as every 15 minutes and automated backfill of up to 70 days, and is "recommended for new integrations and recurring automated reporting" — [Source](https://advertising.amazon.com/API/docs/en-us/guides/reporting/overview)

**Apple Ads**
- Synchronous report queries: `POST /v1/reports/apps/{campaigns|adgroups|ads|keywords|searchterms}/query` (and `/v1/reports/business-brands/...` for Maps) with `timeRange` (start, end, `timeZone` UTC or ORTZ, `granularity` HOURLY/DAILY/WEEKLY/MONTHLY), filters, `groupBy` (for example countryOrRegion, deviceClass, ageRange, gender), pagination up to 5,000 rows per page — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/reports)
- Ad group, ad, keyword and search-term app reports must include a `campaignId` filter — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/apps-reports-endpoints)
- Granularity limits: HOURLY ranges span at most 7 days with `start` within the last 365 days (not supported for ad-level and search-term reports); DAILY ranges span at most 90 days; search-term reports support the `ORTZ` time zone only — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/reports)
- Metrics: `impressions`, `taps`, `ttr`, `localSpend`, `cpt`, `cpm`, `tapInstalls`, `viewInstalls`, `totalInstalls`, `totalNewDownloads`, `totalRedownloads`, `tapInstallCPI`, `totalAvgCPI`, `tapInstallRate`, `totalInstallRate` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/appsmetrics)
- Maps reports have no location-level endpoint; group campaign, ad group and ad reports by `locationId` — [Source](https://developer.apple.com/documentation/apple-ads-platform-api/journey-apple-maps-brand-ads)

### Inferences
- A common dashboard can show impressions, clicks (Apple: taps), spend, CTR and average CPC on all three. "Conversions" means different things: website conversions (Microsoft, needs UET), attributed purchases and sales (Amazon), installs (Apple); they should not be summed.
- Amazon's limit of one concurrent report per client ID is application-wide, so the portal needs a global queue for Amazon reports, or Marketing Stream, once it has more than a few customers.
- Spend is reported in each account's currency (`CurrencyCode` column, `localSpend`); cross-platform totals need conversion on the portal side.

### Gaps
- Microsoft: how far back report data is retained was not found on the pages read (the guide says only that the storage time of generated report files is undefined).
- Apple: attribution window, data latency and total retention period are not stated on the pages read (only the 365-day limit for hourly data). A minimum-impression threshold for search-term rows was noted in earlier reading but could not be re-located, so it is unconfirmed.
- Amazon: an explicit ACOS metric name was not seen in the v1 pages read (`metric.roas` exists); the full v1 metric library should be checked.
- Amazon DSP and Sponsored TV reporting specifics were not covered.
