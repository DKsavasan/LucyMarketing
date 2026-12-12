# Connecting each platform and publishing from one form

*12 December 2026. Based on the platforms' API documentation; nothing has been tested on a live account yet.*

**One form and one publish click works for a website campaign on eight platforms: Meta, Google/YouTube, TikTok, LinkedIn, Snapchat, X, Reddit and Microsoft.** Pinterest also fits if you want it later. Amazon and Apple need their own flow, because they mostly advertise products or apps rather than a website. All of them use the official APIs; none needs a custom MCP.

## 1. Onboarding: connect once

The user signs in to each platform and picks an account. We store the IDs, currency and time zone.

| Platform | User picks (we store) | Must already exist on the platform | Reconnect needed |
|---|---|---|---|
| **Meta** | Ad account, Facebook Page, Instagram account, pixel | Page, payment method | Never, or every 60 days, depending on token type |
| **Google / YouTube** | Ad account (plus manager account, if any), conversion action | Billing, a passkey on the Google account, conversion tag on the site | Only if unused for 6 months or revoked |
| **TikTok** | Ad account, TikTok profile, pixel | Payment method, TikTok profile linked to the ad account | Never |
| **LinkedIn** | Ad account, Company Page | Page admin or sponsored-content poster role, payment method, tracking tag for conversions | Yearly |
| **Snapchat** | Ad account, public profile, pixel | Public profile, payment method | Never |
| **X** | Ad account, funding source, X handle | Funding source, ad manager role | About every 6 months if unused |
| **Reddit** | Ad account, Reddit profile, pixel | Billing, **a pixel (required for every campaign)** | Not documented |
| **Microsoft** | Ad account | Billing, tracking tag for conversions | No fixed expiry |

Also ask once for business name, square logo and website, and reuse them in every campaign.

## 2. The campaign form

These fields cover all eight platforms. The limits are the strictest that apply, so one entry is valid everywhere.

| Field | Collect | Set by |
|---|---|---|
| Goal | Traffic, conversions or awareness | All |
| Headlines | 3 or more, up to 30 characters | Google, Microsoft |
| Long headline | 1, up to 90 characters | Google, Microsoft |
| Descriptions | 2 or more, up to 90 characters | Google, Microsoft |
| Body text | Up to 100 characters, no emoji | TikTok |
| Destination URL | 1, HTTPS | All |
| Button | Pick from a shared list | Most |
| Images | 1.91:1, 1:1 and 9:16 | Google and X (first two), Snapchat (9:16) |
| Video (optional) | 9:16 and 1:1, at least 10 seconds | Snapchat, X, YouTube |
| Countries | 1 or more | All |
| Age, gender, interests | Optional | See section 3 |
| Daily budget | **Per platform**; TikTok needs at least $20 a day (one TikTok page says $50 per campaign), Google Demand Gen and Snapchat $5 | TikTok |
| Start and end date | Both | All |
| Legal declarations | Political ad? Housing, jobs or finance ad? Who pays (EU)? | Google, LinkedIn, Meta |

**Platform extras, shown only when that platform is selected:**

- **Google and Microsoft Search:** keywords. Google Demand Gen (which includes YouTube) and Microsoft Audience ads don't need them, so use those as the defaults.
- **LinkedIn:** job function, seniority, industry, company size.
- **Reddit:** communities.

## 3. Where one form doesn't fit

- **TikTok:** an image ad must be a carousel with music, so video is the better default. For conversion campaigns, TikTok chooses the button text.
- **Snapchat:** every ad needs a public profile ID, but listing profiles needs Snap's approval. Until we have it, users must paste the ID.
- **X:** one age bracket per ad group, and no button on website cards.
- **Reddit:** no age targeting. Images and video must be at a public URL.
- **Meta and Google:** with automated targeting on, age and interests can be treated as suggestions, not limits.
- **Amazon:** sellers pick products instead of a URL. Non-sellers can only run Sponsored Display, in the US.
- **Apple:** promotes App Store apps or Apple Maps businesses only. The user picks an app and keywords.

## 4. What happens on "Publish"

1. **Check the form** against each selected platform's rules. Meta and Google also offer a true dry run; the others don't.
2. **Create everything paused** on each platform: campaign, then ad group, then media and ad.
3. **Activate** each platform that succeeded. If one fails, show its error and allow a retry without blocking the rest.
4. **Show status per platform:** submitted, in review, live or rejected. Every platform reviews ads before they run.

No platform provides a complete list of required fields by API. We have to maintain the rules per platform and update them as API versions change.

## 5. Tracking

Every platform reports **spend, impressions, clicks and conversions**, which is enough for one dashboard.

- Calculate click-through rate and cost per click ourselves, because X, LinkedIn and Snapchat don't return them.
- Don't add conversions across platforms as if they were exact. Each one counts them differently, and several can claim the same sale.
- Refresh recent days repeatedly, because numbers keep changing after the day ends.

## 6. Recommended next steps

1. **Build Meta and Google first.** They have the most spend and the only dry-run modes.
2. **Start the slow approvals now:** Meta App Review, Google app verification and Standard access, LinkedIn Standard tier (limited to 5 ad accounts until granted) and Snapchat profile access.
3. **Test before relying on:** Reddit headline and media limits, X text limits, and Snapchat profile access. The documentation for these is missing or contradictory.
4. **Build on the new versions:** TikTok's Smart+ endpoints for conversion campaigns (required from 1 January 2027), X's OAuth 2.0 and Microsoft's REST API.

Exact API fields, endpoints and source links are in `research_notes/Ad platform connection and campaign fields/`.
