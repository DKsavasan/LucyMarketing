-- What each ad platform is, what it calls things, what it allows and how to set it up. Checked 2026-12-12 against the platforms' own docs.
-- Everything here can be applied again and again. A new limit or a changed word is an edit to a row, never to code.
-- verified = the platform's own documentation says so. Rows with verified = false come from a secondary source or were worked out, and need one real call to confirm.

-- Platforms
-- statuses: in launch order. The first entry of a phase is the word that phase shows; later entries are other words with the same meaning.
--   No "learning" entry means the platform never reports it, so treat that phase as live.
--   Extra keys: verified = false when the word is not in the platform's docs.
-- currency_unit_divisor: what to divide the platform's money numbers by (100 = cents, 1000000 = micros).
-- color: one hex that reads on light and dark and stays apart from the others for colour-blind readers.
insert into public.platforms (key, name, api_version, launch_order, character, color, feed_style, correction_window_days, final_after_hours, connection_lasts_days, account_id_format, currency_unit_divisor, statuses, api_hosts, default_attribution, notes, checked_at) values
('meta', 'Meta', 'v27.0', 1,
 'Almost everyone is here, across Facebook and Instagram. Clear photos, carousels and short videos with one offer work best.',
 '#3558E0', 'feed', 28, 72, null, '^act_[0-9]+$', 100,
 $j$[
  {"word": "PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "IN_PROCESS", "field": "effective_status", "plain": "submitted", "phase": "submitted"},
  {"word": "PENDING_REVIEW", "field": "effective_status", "plain": "in_review", "phase": "in_review"},
  {"word": "LEARNING", "field": "learning_stage_info.status", "plain": "learning", "phase": "learning"},
  {"word": "ACTIVE", "field": "effective_status", "plain": "live", "phase": "live"},
  {"word": "DISAPPROVED", "field": "effective_status", "plain": "rejected", "phase": "rejected"},
  {"word": "ARCHIVED", "field": "effective_status", "plain": "ended", "phase": "ended"},
  {"word": "PREAPPROVED", "field": "effective_status", "plain": "submitted", "phase": "submitted"},
  {"word": "CAMPAIGN_PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "ADSET_PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "PENDING_BILLING_INFO", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "WITH_ISSUES", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "DELETED", "field": "effective_status", "plain": "ended", "phase": "ended"}
 ]$j$,
 '{graph.facebook.com,graph-video.facebook.com,rupload.facebook.com,mcp.facebook.com}',
 '7d_click_1d_view',
 'Meta can correct numbers for 28 days. An ad whose end time has passed keeps the word ACTIVE, so check end_time too. The default attribution window was not confirmed for v27.0. The learning words come from general knowledge of learning_stage_info.', '2026-12-12'),
('tiktok', 'TikTok', 'v1.3', 2,
 'A younger crowd that came to be entertained. Vertical videos that look like a person made them work best, and polished ads get skipped.',
 '#DB66B9', 'vertical_video', 7, 24, 30, '^[0-9]{10,25}$', 1,
 $j$[
  {"word": "AD_STATUS_DISABLE", "field": "secondary_status", "plain": "paused", "phase": "paused"},
  {"word": "AD_STATUS_AD_PRE_ONLINE", "field": "secondary_status", "plain": "submitted", "phase": "submitted"},
  {"word": "AD_STATUS_AUDIT", "field": "secondary_status", "plain": "in_review", "phase": "in_review"},
  {"word": "AD_STATUS_DELIVERY_OK", "field": "secondary_status", "plain": "live", "phase": "live"},
  {"word": "AD_STATUS_AUDIT_DENY", "field": "secondary_status", "plain": "rejected", "phase": "rejected"},
  {"word": "AD_STATUS_DONE", "field": "secondary_status", "plain": "ended", "phase": "ended"},
  {"word": "CAMPAIGN_STATUS_ENABLE", "field": "secondary_status", "plain": "live", "phase": "live"},
  {"word": "ADGROUP_STATUS_ENABLE", "field": "secondary_status", "plain": "live", "phase": "live"},
  {"word": "CAMPAIGN_STATUS_TIME_DONE", "field": "secondary_status", "plain": "ended", "phase": "ended"},
  {"word": "ADGROUP_STATUS_TIME_DONE", "field": "secondary_status", "plain": "ended", "phase": "ended"},
  {"word": "AD_STATUS_CAMPAIGN_DISABLE", "field": "secondary_status", "plain": "paused", "phase": "paused"},
  {"word": "AD_STATUS_ADGROUP_DISABLE", "field": "secondary_status", "plain": "paused", "phase": "paused"},
  {"word": "AD_STATUS_PROCESS_AUDIO", "field": "secondary_status", "plain": "submitted", "phase": "submitted"},
  {"word": "AD_STATUS_REAUDIT", "field": "secondary_status", "plain": "in_review", "phase": "in_review"},
  {"word": "AD_STATUS_PARTIAL_AUDIT_NO_DELIVERY", "field": "secondary_status", "plain": "in_review", "phase": "in_review"},
  {"word": "AD_STATUS_NOT_START", "field": "secondary_status", "plain": "submitted", "phase": "submitted"},
  {"word": "AD_STATUS_PARTIAL_AUDIT_DELIVERY_OK", "field": "secondary_status", "plain": "live", "phase": "live"},
  {"word": "AD_STATUS_ADGROUP_AUDIT_DENY", "field": "secondary_status", "plain": "rejected", "phase": "rejected"},
  {"word": "AD_STATUS_REVIEW_PARTIALLY_APPROVED", "field": "secondary_status", "plain": "rejected", "phase": "rejected"},
  {"word": "AD_STATUS_ADVERTISER_AUDIT_DENY", "field": "secondary_status", "plain": "error", "phase": "rejected"},
  {"word": "AD_STATUS_BALANCE_EXCEED", "field": "secondary_status", "plain": "error", "phase": "paused"},
  {"word": "AD_STATUS_BUDGET_EXCEED", "field": "secondary_status", "plain": "live", "phase": "live"},
  {"word": "AD_STATUS_TRANSCODING_FAIL", "field": "secondary_status", "plain": "error", "phase": "paused"},
  {"word": "AD_STATUS_ASSET_AUTHORIZATION_LOST", "field": "secondary_status", "plain": "error", "phase": "paused"},
  {"word": "AD_STATUS_DELETE", "field": "secondary_status", "plain": "ended", "phase": "ended"}
 ]$j$,
 '{business-api.tiktok.com}',
 '7d_click_1d_view',
 'Most numbers arrive within 30 minutes, reach takes up to 16 hours, and TikTok corrects them daily. The 30 day connection applies to the MCP route. Attribution is set on each ad group, so this default is ours to send. Ad groups and campaigns use ADGROUP_STATUS_ and CAMPAIGN_STATUS_ words with the same endings.', '2026-12-12'),
('snapchat', 'Snapchat', 'v1', 3,
 'Mostly people under 35 talking to close friends. Full-screen vertical videos that get to the point in two seconds work best.',
 '#B08D18', 'story', 7, 48, null, '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', 1000000,
 $j$[
  {"word": "PAUSED", "field": "status", "plain": "paused", "phase": "paused"},
  {"word": "PENDING", "field": "review_status", "plain": "submitted", "phase": "submitted"},
  {"word": "INVALID_PENDING_REVIEW_STATUS", "field": "delivery_status", "plain": "in_review", "phase": "in_review"},
  {"word": "LEARNING PHASE", "field": "delivery_status", "plain": "learning", "phase": "learning"},
  {"word": "VALID", "field": "delivery_status", "plain": "live", "phase": "live"},
  {"word": "REJECTED", "field": "review_status", "plain": "rejected", "phase": "rejected"},
  {"word": "INVALID_END_TIME", "field": "delivery_status", "plain": "ended", "phase": "ended"},
  {"word": "INVALID_NOT_ACTIVE", "field": "delivery_status", "plain": "paused", "phase": "paused"},
  {"word": "INVALID_START_TIME", "field": "delivery_status", "plain": "submitted", "phase": "submitted"},
  {"word": "DELIVERING", "field": "delivery_status", "plain": "live", "phase": "live"},
  {"word": "INVALID_NOT_APPROVED_REVIEW_STATUS", "field": "delivery_status", "plain": "rejected", "phase": "rejected"},
  {"word": "INVALID_EFFECTIVE_END_TIME", "field": "delivery_status", "plain": "ended", "phase": "ended"},
  {"word": "INVALID_CREATIVE_PACKAGING_STATUS", "field": "delivery_status", "plain": "error", "phase": "paused"}
 ]$j$,
 '{adsapi.snapchat.com,accounts.snapchat.com,businessapi.snapchat.com}',
 '28d_click_1d_view',
 'Numbers are final 48 hours after the day ends in the account time zone. LEARNING PHASE is written with a space and shows on the ad squad only. A swipe counts as a click in the attribution window (SWIPE_28DAY_VIEW_1DAY).', '2026-12-12'),
('reddit', 'Reddit', 'v3', 4,
 'People here read, compare and ask each other before they buy. Honest, specific posts that sound like a person work best.',
 '#BA3900', 'thread', 7, 24, null, '^(t2|a2)_[a-z0-9]+$', 1000000,
 $j$[
  {"word": "PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "PROCESSING", "field": "effective_status", "plain": "submitted", "phase": "submitted"},
  {"word": "PENDING_APPROVAL", "field": "effective_status", "plain": "in_review", "phase": "in_review"},
  {"word": "ACTIVE", "field": "effective_status", "plain": "live", "phase": "live"},
  {"word": "REJECTED", "field": "effective_status", "plain": "rejected", "phase": "rejected", "reason_field": "rejection_reason"},
  {"word": "COMPLETED", "field": "effective_status", "plain": "ended", "phase": "ended"},
  {"word": "CAMPAIGN_PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "AD_GROUP_PAUSED", "field": "effective_status", "plain": "paused", "phase": "paused"},
  {"word": "PENDING_BILLING_INFO", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "PENDING_ID_VERIFICATION", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "INVALID_DATA_SOURCE", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "MISSING_PERMISSIONS", "field": "effective_status", "plain": "error", "phase": "paused"},
  {"word": "ARCHIVED", "field": "effective_status", "plain": "ended", "phase": "ended"},
  {"word": "DELETED", "field": "effective_status", "plain": "ended", "phase": "ended"}
 ]$j$,
 '{ads-api.reddit.com,www.reddit.com}',
 '28d_click_1d_view',
 'Numbers settle within about 6 hours, and late conversions are picked up by the daily refresh. Review can take up to 48 business hours. Conversion totals are divided by 100, every other money value by 1000000. www.reddit.com only serves the OAuth token call.', '2026-12-12'),
('x', 'X', '12', 5,
 'People following news and live conversations. Short, plain posts with one clear point and a strong image work best.',
 '#5F6873', 'feed', 14, 24, null, '^[a-z0-9]{5,15}$', 1000000,
 $j$[
  {"word": "PAUSED", "field": "entity_status", "plain": "paused", "phase": "paused"},
  {"word": "UNKNOWN", "field": "effective_status", "plain": "submitted", "phase": "submitted"},
  {"word": "UNDER_REVIEW", "field": "approval_status", "plain": "in_review", "phase": "in_review", "verified": false},
  {"word": "RUNNING", "field": "effective_status", "plain": "live", "phase": "live"},
  {"word": "REJECTED", "field": "approval_status", "plain": "rejected", "phase": "rejected", "verified": false},
  {"word": "EXPIRED", "field": "reasons_not_servable", "plain": "ended", "phase": "ended"},
  {"word": "PAUSED_BY_ADVERTISER", "field": "reasons_not_servable", "plain": "paused", "phase": "paused"},
  {"word": "INCOMPLETE", "field": "reasons_not_servable", "plain": "submitted", "phase": "submitted"},
  {"word": "FUNDING_PROBLEM", "field": "reasons_not_servable", "plain": "error", "phase": "paused"}
 ]$j$,
 '{ads-api.x.com,ads-api-sandbox.x.com,api.x.com,upload.x.com,upload.twitter.com}',
 '30d_click_1d_view',
 'Most numbers are final after 24 hours, spend can change for 14 days. X documents no default attribution window, so check the windows on the web event tag. approval_status ACCEPTED with servable true also means live. The review and rejection words are not documented.', '2026-12-12')
on conflict (key) do update set name = excluded.name, api_version = excluded.api_version, launch_order = excluded.launch_order, character = excluded.character, color = excluded.color, feed_style = excluded.feed_style,
  correction_window_days = excluded.correction_window_days, final_after_hours = excluded.final_after_hours, connection_lasts_days = excluded.connection_lasts_days, account_id_format = excluded.account_id_format,
  currency_unit_divisor = excluded.currency_unit_divisor, statuses = excluded.statuses, api_hosts = excluded.api_hosts, default_attribution = excluded.default_attribution, notes = excluded.notes, checked_at = excluded.checked_at;

-- Goals
insert into public.goals (key, label, description, result_singular, result_plural, action_verb, cost_label, sort) values
('awareness', 'Get known', 'Show what you do to as many of the right people as you can.', 'person reached', 'people reached', 'reach', 'Cost per 1,000 people reached', 1),
('traffic', 'Get more visits', 'Bring people to your website, shop or profile.', 'visit', 'visits', 'visit', 'Cost per visit', 2),
('sales', 'Get sales', 'Find people who are likely to buy or book, and bring them to you.', 'sale', 'sales', 'buy', 'Cost per sale', 3),
('leads', 'Get enquiries', 'Find people who will sign up, ask for a price or get in touch.', 'enquiry', 'enquiries', 'sign up', 'Cost per enquiry', 4),
('app_installs', 'Get app installs', 'Find people who will install your app.', 'install', 'installs', 'install', 'Cost per install', 5)
on conflict (key) do update set label = excluded.label, description = excluded.description, result_singular = excluded.result_singular, result_plural = excluded.result_plural, action_verb = excluded.action_verb, cost_label = excluded.cost_label, sort = excluded.sort;

-- Goal to platform mapping
-- objective, optimization, billing_event and result_event hold the exact words each API takes.
-- params, when present:
--   campaign / group / creative / ad: extra fields to merge into that object's body, spelled the platform's way. Only real body fields go in these
--   app_id_fields, app_id_on, pixel_field: where the app ID or pixel ID goes when the platform has a special place for it
--   needs_measurement_partner: installs are only counted through a mobile measurement partner
--   smart_plus_from + smart_plus: from that date TikTok only accepts the Upgraded Smart+ endpoints for this goal. smart_plus has their paths and the extra body fields they take
--   ios / android: fields that depend on which app store the app is in
--   fallback_*: what to use if the account is refused the first choice. with_pixel: a better choice once the account has a pixel
-- An empty optimization means the platform wants null there.
insert into public.goal_platforms (goal, platform, objective, optimization, billing_event, result_event, needs_pixel, needs_app, best_formats, base_weight, reason, params, verified, source_url, checked_at)
select r.goal, r.platform, r.objective, r.optimization, r.billing_event, r.result_event, coalesce(r.needs_pixel, false), coalesce(r.needs_app, false), r.best_formats, r.base_weight, r.reason, coalesce(r.params, '{}'), r.verified, r.source_url, '2026-12-12'
from jsonb_to_recordset($j$[
 {"goal": "awareness", "platform": "meta", "objective": "OUTCOME_AWARENESS", "optimization": "REACH", "billing_event": "IMPRESSIONS", "result_event": "reach",
  "best_formats": ["video", "image"], "base_weight": 1.2, "reason": "The widest reach of any platform, at a low cost per person.",
  "params": {"campaign": {"buying_type": "AUCTION", "is_adset_budget_sharing_enabled": false}, "group": {"bid_strategy": "LOWEST_COST_WITHOUT_CAP", "promoted_object": "page_id", "targeting_automation": {"advantage_audience": 0}}},
  "verified": true, "source_url": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"goal": "traffic", "platform": "meta", "objective": "OUTCOME_TRAFFIC", "optimization": "LANDING_PAGE_VIEWS", "billing_event": "IMPRESSIONS", "result_event": "landing_page_view",
  "best_formats": ["image", "carousel", "video"], "base_weight": 1.2, "reason": "Finds people who wait for the page to load, not just people who tap.",
  "params": {"campaign": {"buying_type": "AUCTION", "is_adset_budget_sharing_enabled": false}, "group": {"bid_strategy": "LOWEST_COST_WITHOUT_CAP", "destination_type": "WEBSITE", "targeting_automation": {"advantage_audience": 0}}, "fallback_optimization": "LINK_CLICKS"},
  "verified": true, "source_url": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"goal": "sales", "platform": "meta", "objective": "OUTCOME_SALES", "optimization": "OFFSITE_CONVERSIONS", "billing_event": "IMPRESSIONS", "result_event": "PURCHASE", "needs_pixel": true,
  "best_formats": ["carousel", "image", "video"], "base_weight": 1.5, "reason": "The best at finding people who buy, once it can see the sales on your website.",
  "params": {"campaign": {"buying_type": "AUCTION", "is_adset_budget_sharing_enabled": false}, "group": {"bid_strategy": "LOWEST_COST_WITHOUT_CAP", "destination_type": "WEBSITE", "promoted_object": {"custom_event_type": "PURCHASE"}, "attribution_spec": [{"event_type": "CLICK_THROUGH", "window_days": 7}, {"event_type": "VIEW_THROUGH", "window_days": 1}], "targeting_automation": {"advantage_audience": 0}}},
  "verified": true, "source_url": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"goal": "leads", "platform": "meta", "objective": "OUTCOME_LEADS", "optimization": "OFFSITE_CONVERSIONS", "billing_event": "IMPRESSIONS", "result_event": "LEAD", "needs_pixel": true,
  "best_formats": ["image", "video", "carousel"], "base_weight": 1.4, "reason": "Finds people who fill in forms, and most ages are here.",
  "params": {"campaign": {"buying_type": "AUCTION", "is_adset_budget_sharing_enabled": false}, "group": {"bid_strategy": "LOWEST_COST_WITHOUT_CAP", "destination_type": "WEBSITE", "promoted_object": {"custom_event_type": "LEAD"}, "attribution_spec": [{"event_type": "CLICK_THROUGH", "window_days": 7}, {"event_type": "VIEW_THROUGH", "window_days": 1}], "targeting_automation": {"advantage_audience": 0}}},
  "verified": true, "source_url": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"goal": "app_installs", "platform": "meta", "objective": "OUTCOME_APP_PROMOTION", "optimization": "APP_INSTALLS", "billing_event": "IMPRESSIONS", "result_event": "mobile_app_install", "needs_app": true,
  "best_formats": ["video", "image"], "base_weight": 1.2, "reason": "Finds people who install and open apps like yours.",
  "params": {"campaign": {"buying_type": "AUCTION", "is_adset_budget_sharing_enabled": false}, "group": {"bid_strategy": "LOWEST_COST_WITHOUT_CAP", "promoted_object": ["application_id", "object_store_url"], "targeting": {"device_platforms": ["mobile"]}, "targeting_automation": {"advantage_audience": 0}}, "ad": {"call_to_action": "INSTALL_MOBILE_APP"}, "ios": {"user_os": ["iOS"], "promoted_object_level": "campaign"}, "android": {"user_os": ["Android"], "promoted_object_level": "group"}},
  "verified": true, "source_url": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},

 {"goal": "awareness", "platform": "tiktok", "objective": "REACH", "optimization": "REACH", "billing_event": "CPM", "result_event": "reach",
  "best_formats": ["video"], "base_weight": 1.2, "reason": "Full-screen video gets more attention here than in a feed.",
  "params": {"group": {"bid_type": "BID_TYPE_NO_BID", "pacing": "PACING_MODE_SMOOTH", "budget_mode": "BUDGET_MODE_DAY", "schedule_type": "SCHEDULE_START_END", "placement_type": "PLACEMENT_TYPE_NORMAL", "placements": ["PLACEMENT_TIKTOK"], "frequency": 3, "frequency_schedule": 7}},
  "verified": true, "source_url": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"goal": "traffic", "platform": "tiktok", "objective": "TRAFFIC", "optimization": "TRAFFIC_LANDING_PAGE_VIEW", "billing_event": "OCPM", "result_event": "total_landing_page_view",
  "best_formats": ["video", "carousel"], "base_weight": 1, "reason": "Low-cost visits from people who like finding new things.",
  "params": {"group": {"promotion_type": "WEBSITE", "bid_type": "BID_TYPE_NO_BID", "pacing": "PACING_MODE_SMOOTH", "budget_mode": "BUDGET_MODE_DAY", "schedule_type": "SCHEDULE_START_END", "placement_type": "PLACEMENT_TYPE_NORMAL", "placements": ["PLACEMENT_TIKTOK"]}, "fallback_optimization": "CLICK", "fallback_billing_event": "CPC"},
  "verified": true, "source_url": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"goal": "sales", "platform": "tiktok", "objective": "WEB_CONVERSIONS", "optimization": "CONVERT", "billing_event": "OCPM", "result_event": "SHOPPING", "needs_pixel": true,
  "best_formats": ["video"], "base_weight": 1, "reason": "People find products here that they were not looking for.",
  "params": {"group": {"promotion_type": "WEBSITE", "optimization_event": "SHOPPING", "bid_type": "BID_TYPE_NO_BID", "budget_mode": "BUDGET_MODE_DAY", "schedule_type": "SCHEDULE_START_END", "placement_type": "PLACEMENT_TYPE_NORMAL", "placements": ["PLACEMENT_TIKTOK"]},
   "smart_plus_from": "2027-01-01", "smart_plus": {"paths": {"campaign": "/open_api/v1.3/smart_plus/campaign/create/", "group": "/open_api/v1.3/smart_plus/adgroup/create/", "ad": "/open_api/v1.3/smart_plus/ad/create/"}, "campaign": {"sales_destination": "WEBSITE", "budget_optimize_on": false}, "group": {"targeting_optimization_mode": "MANUAL"}, "targeting_in": "targeting_spec", "needs_request_id": true}},
  "verified": true, "source_url": "https://business-api.tiktok.com/portal/docs?id=1883396880376834"},
 {"goal": "leads", "platform": "tiktok", "objective": "LEAD_GENERATION", "optimization": "CONVERT", "billing_event": "OCPM", "result_event": "FORM", "needs_pixel": true,
  "best_formats": ["video"], "base_weight": 0.8, "reason": "Works when a short video can explain what people are signing up for.",
  "params": {"group": {"promotion_type": "LEAD_GENERATION", "promotion_target_type": "EXTERNAL_WEBSITE", "optimization_event": "FORM", "bid_type": "BID_TYPE_NO_BID", "budget_mode": "BUDGET_MODE_DAY", "schedule_type": "SCHEDULE_START_END", "placement_type": "PLACEMENT_TYPE_NORMAL", "placements": ["PLACEMENT_TIKTOK"]},
   "smart_plus_from": "2027-01-01", "smart_plus": {"paths": {"campaign": "/open_api/v1.3/smart_plus/campaign/create/", "group": "/open_api/v1.3/smart_plus/adgroup/create/", "ad": "/open_api/v1.3/smart_plus/ad/create/"}, "campaign": {"budget_optimize_on": false}, "group": {"targeting_optimization_mode": "MANUAL"}, "targeting_in": "targeting_spec", "needs_request_id": true}},
  "verified": true, "source_url": "https://business-api.tiktok.com/portal/docs?id=1883396880376834"},
 {"goal": "app_installs", "platform": "tiktok", "objective": "APP_PROMOTION", "optimization": "INSTALL", "billing_event": "OCPM", "result_event": "app_install", "needs_app": true,
  "best_formats": ["video"], "base_weight": 1.4, "reason": "People watch on their phone, so an install is one tap away.",
  "params": {"campaign": {"app_promotion_type": "APP_INSTALL"}, "group": {"bid_type": "BID_TYPE_NO_BID", "budget_mode": "BUDGET_MODE_DAY", "schedule_type": "SCHEDULE_START_END", "placement_type": "PLACEMENT_TYPE_NORMAL", "placements": ["PLACEMENT_TIKTOK"]}, "ios": {"promotion_type": "APP_IOS"}, "android": {"promotion_type": "APP_ANDROID"},
   "smart_plus_from": "2027-01-01", "smart_plus": {"paths": {"campaign": "/open_api/v1.3/smart_plus/campaign/create/", "group": "/open_api/v1.3/smart_plus/adgroup/create/", "ad": "/open_api/v1.3/smart_plus/ad/create/"}, "campaign": {"budget_optimize_on": false}, "group": {"targeting_optimization_mode": "MANUAL"}, "targeting_in": "targeting_spec", "needs_request_id": true}},
  "verified": true, "source_url": "https://business-api.tiktok.com/portal/docs?id=1883396880376834"},

 {"goal": "awareness", "platform": "snapchat", "objective": "AWARENESS_AND_ENGAGEMENT", "optimization": "IMPRESSIONS", "billing_event": "IMPRESSION", "result_event": "uniques",
  "best_formats": ["video", "image"], "base_weight": 1, "reason": "Reaches under-35s who are hard to find elsewhere, for a small daily budget.",
  "params": {"campaign": {"buy_model": "AUCTION"}, "group": {"type": "SNAP_ADS", "placement_v2": {"config": "AUTOMATIC"}, "bid_strategy": "AUTO_BID", "delivery_constraint": "DAILY_BUDGET", "pacing_type": "STANDARD"}, "creative": {"type": "WEB_VIEW"}, "ad": {"type": "REMOTE_WEBPAGE"}},
  "verified": true, "source_url": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"goal": "traffic", "platform": "snapchat", "objective": "TRAFFIC", "optimization": "LANDING_PAGE_VIEW", "billing_event": "IMPRESSION", "result_event": "landing_page_views",
  "best_formats": ["video", "image"], "base_weight": 0.8, "reason": "Low-cost visits from a young audience, with a low minimum budget.",
  "params": {"campaign": {"buy_model": "AUCTION"}, "group": {"type": "SNAP_ADS", "placement_v2": {"config": "AUTOMATIC"}, "bid_strategy": "AUTO_BID", "delivery_constraint": "DAILY_BUDGET", "pacing_type": "STANDARD"}, "creative": {"type": "WEB_VIEW"}, "ad": {"type": "REMOTE_WEBPAGE"}, "fallback_optimization": "SWIPES", "fallback_result_event": "swipes"},
  "verified": true, "source_url": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"goal": "sales", "platform": "snapchat", "objective": "SALES", "optimization": "PIXEL_PURCHASE", "billing_event": "IMPRESSION", "result_event": "conversion_purchases", "needs_pixel": true,
  "best_formats": ["video", "image"], "base_weight": 0.8, "reason": "Good for fashion, beauty and other products that are easy to show in seconds.",
  "params": {"campaign": {"buy_model": "AUCTION"}, "group": {"type": "SNAP_ADS", "placement_v2": {"config": "AUTOMATIC"}, "bid_strategy": "AUTO_BID", "delivery_constraint": "DAILY_BUDGET", "pacing_type": "STANDARD", "conversion_window": "SWIPE_28DAY_VIEW_1DAY"}, "creative": {"type": "WEB_VIEW"}, "ad": {"type": "REMOTE_WEBPAGE"}},
  "verified": true, "source_url": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"goal": "leads", "platform": "snapchat", "objective": "LEADS", "optimization": "PIXEL_SIGNUP", "billing_event": "IMPRESSION", "result_event": "conversion_sign_ups", "needs_pixel": true,
  "best_formats": ["video", "image"], "base_weight": 0.6, "reason": "Works when the people you want to hear from are young.",
  "params": {"campaign": {"buy_model": "AUCTION"}, "group": {"type": "SNAP_ADS", "placement_v2": {"config": "AUTOMATIC"}, "bid_strategy": "AUTO_BID", "delivery_constraint": "DAILY_BUDGET", "pacing_type": "STANDARD", "conversion_window": "SWIPE_28DAY_VIEW_1DAY"}, "creative": {"type": "WEB_VIEW"}, "ad": {"type": "REMOTE_WEBPAGE"}},
  "verified": true, "source_url": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"goal": "app_installs", "platform": "snapchat", "objective": "APP_PROMOTION", "optimization": "APP_INSTALLS", "billing_event": "IMPRESSION", "result_event": "total_installs", "needs_app": true,
  "best_formats": ["video"], "base_weight": 1.1, "reason": "Everyone here is on a phone, and young people try new apps.",
  "params": {"campaign": {"buy_model": "AUCTION", "objective_v2_properties": {"promotion_type": "APP_INSTALL"}}, "app_id_fields": {"ios": "measurement_spec.ios_app_id", "android": "measurement_spec.android_app_url"}, "group": {"type": "SNAP_ADS", "placement_v2": {"config": "AUTOMATIC"}, "bid_strategy": "AUTO_BID", "delivery_constraint": "DAILY_BUDGET", "pacing_type": "STANDARD"}, "creative": {"type": "APP_INSTALL"}, "ad": {"type": "APP_INSTALL"}},
  "verified": true, "source_url": "https://developers.snap.com/marketing-api/Ads-API/campaigns"},

 {"goal": "awareness", "platform": "reddit", "objective": "IMPRESSIONS", "optimization": "", "billing_event": "CPM", "result_event": "reach", "needs_pixel": true,
  "best_formats": ["image", "video"], "base_weight": 0.8, "reason": "Puts you in front of communities that already talk about your subject.",
  "params": {"campaign": {"is_campaign_budget_optimization": false}, "group": {"bid_strategy": "BIDLESS", "goal_type": "DAILY_SPEND", "optimization_goal": null}, "creative": {"allow_comments": false}, "pixel_may_be_silent": true},
  "verified": true, "source_url": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},
 {"goal": "traffic", "platform": "reddit", "objective": "CLICKS", "optimization": "CLICKS", "billing_event": "CPC", "result_event": "clicks", "needs_pixel": true,
  "best_formats": ["image", "carousel", "text"], "base_weight": 1, "reason": "Curious readers who click through and spend time on the page.",
  "params": {"campaign": {"is_campaign_budget_optimization": false}, "group": {"bid_strategy": "BIDLESS", "goal_type": "DAILY_SPEND"}, "creative": {"allow_comments": false}, "pixel_may_be_silent": true},
  "verified": true, "source_url": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},
 {"goal": "sales", "platform": "reddit", "objective": "CONVERSIONS", "optimization": "PURCHASE", "billing_event": "CPM", "result_event": "PURCHASE", "needs_pixel": true,
  "best_formats": ["image", "carousel", "video"], "base_weight": 0.8, "reason": "Reaches people while they compare options and ask for advice.",
  "params": {"campaign": {"is_campaign_budget_optimization": false}, "group": {"bid_strategy": "BIDLESS", "goal_type": "DAILY_SPEND", "view_through_conversion_type": "SEVEN_DAY_CLICKS_ONE_DAY_VIEW"}, "creative": {"allow_comments": false}},
  "verified": true, "source_url": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},
 {"goal": "leads", "platform": "reddit", "objective": "CONVERSIONS", "optimization": "LEAD", "billing_event": "CPM", "result_event": "LEAD", "needs_pixel": true,
  "best_formats": ["image", "text", "video"], "base_weight": 0.9, "reason": "Strong for software and specialist services, where people do their homework first.",
  "params": {"campaign": {"is_campaign_budget_optimization": false}, "group": {"bid_strategy": "BIDLESS", "goal_type": "DAILY_SPEND", "view_through_conversion_type": "SEVEN_DAY_CLICKS_ONE_DAY_VIEW"}, "creative": {"allow_comments": false}},
  "verified": true, "source_url": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},
 {"goal": "app_installs", "platform": "reddit", "objective": "APP_INSTALLS", "optimization": "MOBILE_CONVERSION_INSTALL", "billing_event": "CPM", "result_event": "MOBILE_CONVERSION_INSTALL", "needs_pixel": true, "needs_app": true,
  "best_formats": ["video", "image"], "base_weight": 0.6, "reason": "Good for games and tools with an active community.",
  "params": {"campaign": {"is_campaign_budget_optimization": false}, "group": {"bid_strategy": "BIDLESS", "goal_type": "DAILY_SPEND"}, "app_id_on": ["campaign", "group"], "creative": {"allow_comments": false, "call_to_action": "Install"}, "ios": {"targeting": {"devices": [{"type": "MOBILE", "os": "IOS"}]}}, "android": {"targeting": {"devices": [{"type": "MOBILE", "os": "ANDROID"}]}}, "needs_measurement_partner": true, "pixel_may_be_silent": true},
  "verified": true, "source_url": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},

 {"goal": "awareness", "platform": "x", "objective": "REACH", "optimization": "MAX_REACH", "billing_event": "IMPRESSION", "result_event": "impressions",
  "best_formats": ["image", "video", "text"], "base_weight": 0.8, "reason": "Puts you next to news and live events people are following.",
  "params": {"campaign": {"budget_optimization": "LINE_ITEM"}, "group": {"product_type": "PROMOTED_TWEETS", "placements": ["ALL_ON_TWITTER"], "bid_strategy": "AUTO"}},
  "verified": true, "source_url": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"goal": "traffic", "platform": "x", "objective": "WEBSITE_CLICKS", "optimization": "LINK_CLICKS", "billing_event": "IMPRESSION", "result_event": "url_clicks",
  "best_formats": ["image", "video"], "base_weight": 0.8, "reason": "Reaches people while they follow a subject you have something to say about.",
  "params": {"campaign": {"budget_optimization": "LINE_ITEM"}, "group": {"product_type": "PROMOTED_TWEETS", "placements": ["ALL_ON_TWITTER"], "bid_strategy": "AUTO"}, "with_pixel": {"optimization": "SITE_VISITS", "result_event": "conversion_site_visits"}},
  "verified": true, "source_url": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"goal": "sales", "platform": "x", "objective": "WEBSITE_CLICKS", "optimization": "WEBSITE_CONVERSIONS", "billing_event": "IMPRESSION", "result_event": "conversion_purchases", "needs_pixel": true,
  "best_formats": ["image", "video"], "base_weight": 0.6, "reason": "Works best for products that news, sport or tech followers already want.",
  "params": {"campaign": {"budget_optimization": "LINE_ITEM"}, "group": {"product_type": "PROMOTED_TWEETS", "placements": ["ALL_ON_TWITTER"], "bid_strategy": "AUTO"}, "pixel_field": "primary_web_event_tag"},
  "verified": false, "source_url": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"goal": "leads", "platform": "x", "objective": "WEBSITE_CLICKS", "optimization": "WEBSITE_CONVERSIONS", "billing_event": "IMPRESSION", "result_event": "conversion_sign_ups", "needs_pixel": true,
  "best_formats": ["image", "text", "video"], "base_weight": 0.7, "reason": "Good for reaching people at work, in software, finance and media.",
  "params": {"campaign": {"budget_optimization": "LINE_ITEM"}, "group": {"product_type": "PROMOTED_TWEETS", "placements": ["ALL_ON_TWITTER"], "bid_strategy": "AUTO"}, "pixel_field": "primary_web_event_tag"},
  "verified": false, "source_url": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"goal": "app_installs", "platform": "x", "objective": "APP_INSTALLS", "optimization": "APP_INSTALLS", "billing_event": "IMPRESSION", "result_event": "mobile_conversion_installs", "needs_app": true,
  "best_formats": ["video", "image"], "base_weight": 0.7, "reason": "Most people use X on a phone, so an install is one tap away.",
  "params": {"campaign": {"budget_optimization": "LINE_ITEM"}, "group": {"product_type": "PROMOTED_TWEETS", "placements": ["ALL_ON_TWITTER"], "bid_strategy": "AUTO"}, "creative": {"button": "INSTALL"}, "app_id_fields": {"ios": "ios_app_store_identifier", "android": "android_app_store_identifier"}, "needs_measurement_partner": true},
  "verified": true, "source_url": "https://docs.x.com/x-ads-api/campaign-management/reference"}
]$j$) as r(goal text, platform text, objective text, optimization text, billing_event text, result_event text, needs_pixel boolean, needs_app boolean, best_formats text[], base_weight numeric, reason text, params jsonb, verified boolean, source_url text)
on conflict (goal, platform) do update set objective = excluded.objective, optimization = excluded.optimization, billing_event = excluded.billing_event, result_event = excluded.result_event, needs_pixel = excluded.needs_pixel, needs_app = excluded.needs_app,
  best_formats = excluded.best_formats, base_weight = excluded.base_weight, reason = excluded.reason, params = excluded.params, verified = excluded.verified, source_url = excluded.source_url, checked_at = excluded.checked_at;

-- Special categories
-- platform_values: what to declare, per platform and per object (account / campaign / group / creative), spelled the platform's way. Country lists are filled in from the campaign.
-- limits, per platform (a missing platform has no known limit):
--   allowed = false: the platform does not run these ads at all. banned_countries: not there
--   age_min, age_max, genders: the widest audience the platform insists on. age_min_by_country wins over age_min
--   narrow_interests = false: leave interests out. min_radius_km: smallest circle around a city. exclude_locations, lookalikes = false: not allowed
--   approval: what the advertiser has to get first, in plain words. verified: the platform's own page says so
insert into public.special_categories (key, label, description, limits, platform_values, source_url, checked_at) values
('housing', 'Housing', 'Homes for sale or rent, mortgages, home insurance and estate agents.',
 $j${"meta": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "min_radius_km": 25, "exclude_locations": false, "lookalikes": false, "postcodes": false, "verified": true},
  "tiktok": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "postcodes": false, "declared_in": ["US", "CA"], "verified": false},
  "snapchat": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "auto_expansion": false, "approval": "The ad account has to be marked for housing, job or credit ads first. That cannot be undone.", "verified": true},
  "reddit": {"allowed": true, "genders": "all", "postcodes": false, "approval": "Set this category in Reddit Ads Manager before the campaign goes live. Reddit does not let other apps set it.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "genders": "all", "verified": false}}$j$,
 $j${"meta": {"campaign": {"special_ad_categories": ["HOUSING"]}}, "tiktok": {"campaign": {"special_industries": ["HOUSING"]}}, "snapchat": {"account": {"regulations": {"restricted_delivery_signals": true}}, "campaign": {"regulations": {"restricted_delivery_signals": true}}}, "reddit": {"campaign": {"special_ad_categories": ["HOUSING_EMPLOYMENT_CREDIT"]}}, "x": {}}$j$,
 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category', '2026-12-12'),
('employment', 'Jobs', 'Job openings, internships, recruiting and paid training that leads to a job.',
 $j${"meta": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "min_radius_km": 25, "exclude_locations": false, "lookalikes": false, "postcodes": false, "verified": true},
  "tiktok": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "postcodes": false, "declared_in": ["US", "CA"], "verified": false},
  "snapchat": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "auto_expansion": false, "approval": "The ad account has to be marked for housing, job or credit ads first. That cannot be undone.", "verified": true},
  "reddit": {"allowed": true, "genders": "all", "postcodes": false, "approval": "Set this category in Reddit Ads Manager before the campaign goes live. Reddit does not let other apps set it.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "genders": "all", "verified": false}}$j$,
 $j${"meta": {"campaign": {"special_ad_categories": ["EMPLOYMENT"]}}, "tiktok": {"campaign": {"special_industries": ["EMPLOYMENT"]}}, "snapchat": {"account": {"regulations": {"restricted_delivery_signals": true}}, "campaign": {"regulations": {"restricted_delivery_signals": true}}}, "reddit": {"campaign": {"special_ad_categories": ["HOUSING_EMPLOYMENT_CREDIT"]}}, "x": {}}$j$,
 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category', '2026-12-12'),
('credit', 'Credit and finance', 'Loans, credit cards, insurance, investments, bank accounts and other money services.',
 $j${"meta": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "min_radius_km": 25, "exclude_locations": false, "lookalikes": false, "postcodes": false, "verified": true},
  "tiktok": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "narrow_interests": false, "postcodes": false, "declared_in": ["US", "CA"], "approval": "TikTok may ask for your financial licence.", "verified": false},
  "snapchat": {"allowed": true, "age_min": 18, "age_max": 65, "genders": "all", "auto_expansion": false, "approval": "The ad account has to be marked for housing, job or credit ads first. That cannot be undone.", "verified": true},
  "reddit": {"allowed": true, "genders": "all", "postcodes": false, "approval": "Set this category in Reddit Ads Manager before the campaign goes live. Reddit does not let other apps set it.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "approval": "X has to approve finance advertisers first in many countries.", "verified": false}}$j$,
 $j${"meta": {"campaign": {"special_ad_categories": ["FINANCIAL_PRODUCTS_SERVICES"]}}, "tiktok": {"campaign": {"special_industries": ["CREDIT"]}}, "snapchat": {"account": {"regulations": {"restricted_delivery_signals": true}}, "campaign": {"regulations": {"restricted_delivery_signals": true}}}, "reddit": {"campaign": {"special_ad_categories": ["HOUSING_EMPLOYMENT_CREDIT"]}}, "x": {}}$j$,
 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category', '2026-12-12'),
('politics', 'Politics and social issues', 'Elections, parties, candidates, laws and public debates such as climate or migration.',
 $j${"meta": {"allowed": true, "age_min": 18, "banned_countries": ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"], "approval": "Meta has to confirm who you are and where you live, and the ad has to say who paid for it.", "verified": true},
  "tiktok": {"allowed": false, "verified": true},
  "snapchat": {"allowed": true, "age_min": 18, "banned_countries": ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"], "approval": "Snapchat reviews each political ad, and the ad has to say who paid for it.", "verified": false},
  "reddit": {"allowed": true, "age_min": 18, "approval": "Only advertisers who work with a Reddit sales contact can run political ads.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "approval": "X has to certify you first, and only allows political ads in some countries.", "verified": false}}$j$,
 $j${"meta": {"campaign": {"special_ad_categories": ["ISSUES_ELECTIONS_POLITICS"]}, "creative": {"authorization_category": "POLITICAL"}}, "tiktok": {}, "snapchat": {"account": {"paying_advertiser_name": "legal_name"}}, "reddit": {}, "x": {}}$j$,
 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category', '2026-12-12'),
('alcohol', 'Alcohol', 'Beer, wine, spirits and places that mainly sell them.',
 $j${"meta": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21, "CA": 19, "JP": 20, "TH": 20, "SE": 25, "IN": 25}, "verified": false},
  "tiktok": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 25, "CA": 25, "JP": 25}, "approval": "TikTok only runs alcohol ads in some countries and asks for your licence.", "verified": false},
  "snapchat": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21, "CA": 19, "JP": 20, "TH": 20, "SE": 25, "IN": 25}, "banned_countries": ["DZ","BH","EG","ID","JO","KZ","KW","LT","MA","NG","NO","OM","PK","QA","SA","TN","TR","AE"], "approval": "The ad has to carry a short warning such as please drink responsibly.", "verified": true},
  "reddit": {"allowed": true, "approval": "Reddit only accepts alcohol ads in some countries, and has no age setting on ad groups.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21, "CA": 19, "JP": 20, "TH": 20, "SE": 25, "IN": 25}, "approval": "X has to certify alcohol advertisers first.", "verified": false}}$j$,
 $j${"meta": {}, "tiktok": {}, "snapchat": {"group": {"targeting": {"regulated_content": true}}}, "reddit": {}, "x": {}}$j$,
 'https://values.snap.com/policy/ads-category-requirements/regulated-goods', '2026-12-12'),
('health', 'Health', 'Medicine, treatments, clinics, supplements and weight loss.',
 $j${"meta": {"allowed": true, "age_min": 18, "approval": "Prescription medicine and online pharmacies need Meta's approval. Do not say or hint that you know about the reader's health.", "verified": false},
  "tiktok": {"allowed": true, "age_min": 18, "approval": "TikTok may ask for your licence, and does not accept ads for prescription medicine in most countries.", "verified": false},
  "snapchat": {"allowed": true, "age_min": 18, "approval": "Online pharmacies and prescription medicine need Snapchat's approval.", "verified": false},
  "reddit": {"allowed": true, "approval": "Reddit may ask for your licence before it accepts health ads.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "approval": "X has to approve many health advertisers first, and the rules differ by country.", "verified": false}}$j$,
 $j${"meta": {}, "tiktok": {}, "snapchat": {}, "reddit": {}, "x": {}}$j$,
 null, '2026-12-12'),
('gambling', 'Gambling', 'Betting, casinos, lotteries and games played for money.',
 $j${"meta": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21}, "approval": "Meta has to approve you first, and asks for your licence in each country.", "verified": false},
  "tiktok": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21}, "approval": "TikTok only runs gambling ads in some countries and asks for your licence.", "verified": true},
  "snapchat": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21}, "approval": "Snapchat has to approve you first, and asks for your licence in each country.", "verified": false},
  "reddit": {"allowed": true, "approval": "Reddit has to approve you first, and asks for your licence in each country.", "verified": false},
  "x": {"allowed": true, "age_min": 18, "age_min_by_country": {"US": 21}, "approval": "X only runs gambling ads in some countries and has to approve you first.", "verified": false}}$j$,
 $j${"meta": {"campaign": {"special_ad_categories": ["ONLINE_GAMBLING_AND_GAMING"]}}, "tiktok": {}, "snapchat": {"group": {"targeting": {"regulated_content": true}}}, "reddit": {}, "x": {}}$j$,
 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category', '2026-12-12')
on conflict (key) do update set label = excluded.label, description = excluded.description, limits = excluded.limits, platform_values = excluded.platform_values, source_url = excluded.source_url, checked_at = excluded.checked_at;

-- Platform rules
-- One row per limit. params fits RuleParams in packages/core/src/domain/rules.ts, with the kind inside it too. Extra keys the checker may use:
--   formats: only check ads in these formats. default: what use_default fills in. countries: the limit only counts when one of these is targeted
--   by_currency: the platform's own minimum in each currency, which wins over converting the dollar amount
-- "goals" in this list makes one row per goal. No goals means the row counts for every goal.
create temp table if not exists seed_platform_rules (platform text, rules jsonb) on commit preserve rows;
truncate seed_platform_rules;
insert into seed_platform_rules values
('meta', $j$[
 {"key": "connection_works", "level": "connection", "field": "connection.status", "params": {"kind": "one_of", "values": ["connected", "expiring"]}, "fix": "reconnect", "message": "Your Meta connection has stopped working, so nothing can be published.", "question": "Can you connect your Meta account again?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads"},
 {"key": "permissions_given", "level": "connection", "field": "connection.scopes", "params": {"kind": "required"}, "fix": "reconnect", "message": "We do not have permission to make ads in your Meta account.", "question": "Can you connect Meta again and leave every box ticked?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads"},
 {"key": "page_needed", "level": "connection", "field": "connection.pageId", "params": {"kind": "required"}, "fix": "ask", "message": "Meta shows every ad under a Facebook Page, and none is linked yet.", "question": "Which Facebook Page should your ads come from?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "instagram_missing", "level": "connection", "field": "connection.instagramId", "params": {"kind": "required"}, "fix": "ask", "severity": "warn", "message": "No Instagram account is linked, so Instagram ads will show your Page name instead.", "question": "Do you want to link your Instagram account?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "payment_missing", "level": "connection", "field": "connection.fundingSourceId", "params": {"kind": "required"}, "fix": "ask", "severity": "warn", "message": "We could not see a payment method on your Meta ad account. Ads do not run without one.", "question": "Have you added a card to your Meta ad account?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads"},
 {"key": "pixel_needed", "level": "connection", "goals": ["sales", "leads"], "field": "connection.pixelId", "params": {"kind": "required"}, "fix": "ask", "message": "Meta needs your pixel to find people who buy or sign up.", "question": "Which Meta pixel is on your website?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "app_needed", "level": "campaign", "goals": ["app_installs"], "field": "campaign.appId", "params": {"kind": "required"}, "fix": "ask", "message": "We need your app's store page to count installs.", "question": "What is the App Store or Google Play link of your app?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "eu_payer_name", "level": "campaign", "field": "campaign.advertiserLegalName", "params": {"kind": "required", "countries": ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"]}, "fix": "use_default", "message": "Ads shown in the EU have to name the business that pays for them.", "question": "What is the legal name of the business that pays for these ads?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "eu_payer_name_length", "level": "campaign", "field": "campaign.advertiserLegalName", "params": {"kind": "max_length", "max": 512}, "fix": "ask", "message": "The legal name of the paying business can have up to 512 characters.", "question": "Is there a shorter legal name we can use?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "wide_audience_by_law", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "housing|employment|credit|financial", "flags": "iu", "what": "a narrow audience"}, "fix": "ask", "severity": "warn", "message": "Housing, job and finance ads on Meta have to reach all genders and everyone from 18 up, at least 25 km around a city, without interests.", "question": "Is it fine to show this ad to that wider group?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category"},
 {"key": "politics_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "politic", "flags": "iu", "what": "political ads without approval"}, "fix": "ask", "severity": "warn", "message": "Meta does not run political ads in the EU. Elsewhere it has to confirm who you are first.", "question": "Has Meta already approved you for political ads?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category"},
 {"key": "gambling_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "gambling", "flags": "iu", "what": "gambling ads without approval"}, "fix": "ask", "severity": "warn", "message": "Meta only runs gambling ads from advertisers it has approved.", "question": "Has Meta already approved you for gambling ads?", "v": false, "src": null},
 {"key": "campaign_name_length", "level": "campaign", "field": "campaign.name", "params": {"kind": "max_length", "max": 400}, "fix": "shorten", "message": "The campaign name is too long for Meta. It can have up to 400 characters.", "v": false, "src": null},
 {"key": "group_name_length", "level": "group", "field": "group.name", "params": {"kind": "max_length", "max": 400}, "fix": "shorten", "message": "The audience name is too long for Meta. It can have up to 400 characters.", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "min_daily_budget", "level": "group", "field": "group.dailyBudget", "params": {"kind": "min_value", "min": 1, "currency": "USD"}, "fix": "raise_budget", "message": "Meta needs at least about 1 US dollar a day for each audience.", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/minimum_budgets"},
 {"key": "ads_per_group", "level": "group", "field": "group.adCount", "params": {"kind": "max_count", "max": 50}, "fix": "split_group", "message": "Meta allows up to 50 ads for each audience.", "question": "Can we split this audience into two?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/ads"},
 {"key": "country_needed", "level": "group", "field": "targeting.countries", "params": {"kind": "min_count", "min": 1}, "fix": "ask", "message": "Meta needs to know where to show your ads.", "question": "Which countries should these ads run in?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adsets"},
 {"key": "adults_by_default", "level": "group", "field": "targeting.ageMin", "params": {"kind": "min_value", "min": 18}, "fix": "use_default", "severity": "warn", "message": "Meta limits what people under 18 can be shown, so we start at 18.", "v": false, "src": null},
 {"key": "headline_needed", "level": "ad", "field": "copy.headline", "params": {"kind": "required"}, "fix": "ask", "message": "This ad has no headline.", "question": "What should the headline say?", "v": false, "src": null},
 {"key": "headline_best_length", "level": "ad", "field": "copy.headline", "params": {"kind": "max_length", "max": 40}, "fix": "shorten", "severity": "warn", "message": "Meta cuts off headlines longer than about 40 characters.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/image/instagram-feed/traffic"},
 {"key": "body_best_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 125}, "fix": "shorten", "severity": "warn", "message": "Meta hides text after about 125 characters behind a See more link.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic"},
 {"key": "body_max_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 2200}, "fix": "shorten", "message": "Instagram refuses text longer than 2,200 characters.", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "hashtag_limit", "level": "ad", "field": "copy.body", "params": {"kind": "forbid_pattern", "pattern": "(?:#[^#]*){31}", "what": "more than 30 hashtags"}, "fix": "shorten", "message": "Instagram refuses text with more than 30 hashtags.", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "button_known", "level": "ad", "field": "copy.button", "params": {"kind": "one_of", "default": "LEARN_MORE", "values": ["LEARN_MORE", "SHOP_NOW", "SIGN_UP", "SUBSCRIBE", "DOWNLOAD", "BOOK_NOW", "ORDER_NOW", "BUY_NOW", "GET_OFFER", "GET_QUOTE", "CONTACT_US", "APPLY_NOW", "GET_DIRECTIONS", "DONATE_NOW", "BUY_TICKETS", "PLAY_GAME", "WATCH_MORE", "LISTEN_NOW", "SEE_MENU", "INSTALL_MOBILE_APP", "USE_MOBILE_APP", "NO_BUTTON"]}, "fix": "use_default", "message": "Meta does not offer this button, so we use one that it has.", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/instagram/ads-api/reference/data-cta-requirements"},
 {"key": "link_needed", "level": "ad", "field": "ad.link", "params": {"kind": "required"}, "fix": "ask", "message": "This ad does not lead anywhere yet.", "question": "Which page should people land on?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "link_length", "level": "ad", "field": "ad.link", "params": {"kind": "max_length", "max": 1000}, "fix": "ask", "message": "Meta refuses links longer than 1,000 characters.", "question": "Is there a shorter link to this page?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "format_known", "level": "ad", "field": "ad.format", "params": {"kind": "one_of", "values": ["image", "carousel", "video"]}, "fix": "drop_platform", "message": "Meta needs a picture or a video, and this ad only has text.", "question": "Should we leave Meta out for this ad?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"},
 {"key": "shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["4:5", "1:1", "9:16", "1.91:1", "16:9"], "preferred": "4:5"}, "fix": "crop", "message": "This picture does not fit any Meta placement.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic"},
 {"key": "image_size", "level": "asset", "field": "media.image", "params": {"kind": "media_size", "minWidth": 600, "minHeight": 314, "maxMb": 8, "types": ["jpeg", "png"]}, "fix": "crop", "message": "Meta needs a JPG or PNG that is at least 600 pixels wide and no larger than 8 MB.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic"},
 {"key": "video_size", "level": "asset", "field": "media.video", "params": {"kind": "media_size", "minWidth": 500, "minHeight": 500, "maxMb": 4000, "types": ["mp4", "quicktime"]}, "fix": "crop", "message": "Meta needs an MP4 or MOV video that is at least 500 pixels wide and no larger than 4 GB.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/video/instagram-reels/traffic"},
 {"key": "video_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 1, "max": 900}, "fix": "trim_video", "message": "Videos for Meta have to be between 1 second and 15 minutes to run in every placement.", "v": true, "src": "https://www.facebook.com/business/ads-guide/update/video/instagram-reels/traffic"},
 {"key": "carousel_cards", "level": "asset", "field": "media.count", "params": {"kind": "max_count", "max": 10, "min": 2, "formats": ["carousel"]}, "fix": "ask", "message": "A Meta carousel can have 2 to 10 cards.", "question": "Which 10 cards should we keep?", "v": true, "src": "https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/adcreatives"}
]$j$),
('tiktok', $j$[
 {"key": "connection_works", "level": "connection", "field": "connection.status", "params": {"kind": "one_of", "values": ["connected", "expiring"]}, "fix": "reconnect", "message": "Your TikTok connection has ended. TikTok asks you to connect again every 30 days.", "question": "Can you connect your TikTok account again?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "permissions_given", "level": "connection", "field": "connection.scopes", "params": {"kind": "required"}, "fix": "reconnect", "message": "We do not have permission to make ads in your TikTok account.", "question": "Can you connect TikTok again and leave every box ticked?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "profile_needed", "level": "connection", "field": "connection.profileId", "params": {"kind": "required"}, "fix": "ask", "message": "TikTok shows every ad under a TikTok profile, and none is linked yet.", "question": "Which TikTok profile should your ads come from?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1738958351620097"},
 {"key": "payment_missing", "level": "connection", "field": "connection.fundingSourceId", "params": {"kind": "required"}, "fix": "ask", "severity": "warn", "message": "We could not see a payment method on your TikTok ad account. Ads do not run without money on the account.", "question": "Have you added a card or money to your TikTok ad account?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737174886619138"},
 {"key": "pixel_needed", "level": "connection", "goals": ["sales", "leads"], "field": "connection.pixelId", "params": {"kind": "required"}, "fix": "ask", "message": "TikTok needs your pixel to find people who buy or sign up.", "question": "Which TikTok pixel is on your website?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "app_needed", "level": "campaign", "goals": ["app_installs"], "field": "campaign.appId", "params": {"kind": "required"}, "fix": "ask", "message": "Your app has to be added in TikTok Ads Manager before TikTok can count installs.", "question": "What is the App Store or Google Play link of your app?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "no_politics", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "politic", "flags": "iu", "what": "political ads"}, "fix": "drop_platform", "message": "TikTok does not run political ads.", "question": "Should we leave TikTok out of this campaign?", "v": true, "src": "https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-politics-government-and-elections"},
 {"key": "wide_audience_by_law", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "housing|employment|credit", "flags": "iu", "what": "a narrow audience"}, "fix": "ask", "severity": "warn", "message": "Housing, job and credit ads on TikTok have to reach all genders and everyone from 18 up.", "question": "Is it fine to show this ad to that wider group?", "v": false, "src": "https://business-api.tiktok.com/portal/docs?id=1739318962329602"},
 {"key": "gambling_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "gambling", "flags": "iu", "what": "gambling ads without approval"}, "fix": "ask", "severity": "warn", "message": "TikTok only runs gambling ads in some countries, and asks for a licence.", "question": "Has TikTok already approved you for gambling ads?", "v": true, "src": "https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-gambling-and-games?lang=en"},
 {"key": "campaign_name_length", "level": "campaign", "field": "campaign.name", "params": {"kind": "max_length", "max": 512}, "fix": "shorten", "message": "The campaign name is too long for TikTok. It can have up to 512 characters.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739318962329602"},
 {"key": "campaign_name_emoji", "level": "campaign", "field": "campaign.name", "params": {"kind": "forbid_pattern", "pattern": "[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u200d\\ufe0f\\u20e3]", "what": "emoji"}, "fix": "strip", "message": "TikTok does not allow emoji in campaign names.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739318962329602"},
 {"key": "group_name_length", "level": "group", "field": "group.name", "params": {"kind": "max_length", "max": 512}, "fix": "shorten", "message": "The audience name is too long for TikTok. It can have up to 512 characters.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "group_name_emoji", "level": "group", "field": "group.name", "params": {"kind": "forbid_pattern", "pattern": "[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u200d\\ufe0f\\u20e3]", "what": "emoji"}, "fix": "strip", "message": "TikTok does not allow emoji in audience names.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "min_daily_budget", "level": "group", "field": "group.dailyBudget", "params": {"kind": "min_value", "min": 20, "currency": "USD", "by_currency": {"USD": 20, "EUR": 20, "JPY": 2000, "HKD": 200, "GBP": 20, "MYR": 20, "RUB": 2000, "ZAR": 200, "KRW": 20000, "AED": 20, "SAR": 20, "HUF": 20, "PLN": 80, "DKK": 200, "SEK": 200, "NOK": 200, "TRY": 200, "MXN": 200, "THB": 200, "AUD": 20, "CAD": 20, "NZD": 20, "SGD": 20, "CHF": 20, "CNY": 200, "DZD": 2000, "ARS": 20, "BDT": 2000, "BOB": 200, "BRL": 20, "CLP": 20000, "COP": 20000, "CRC": 20000, "CZK": 200, "EGP": 200, "GTQ": 200, "HNL": 200, "ISK": 2000, "INR": 2000, "IDR": 200000, "ILS": 20, "KES": 2000, "MOP": 200, "TWD": 200, "NIO": 200, "NGN": 2000, "PKR": 2000, "PYG": 200000, "PEN": 20, "PHP": 1000, "QAR": 20, "RON": 20, "UAH": 200, "UYU": 200, "VEF": 2000000, "VND": 200000}}, "fix": "raise_budget", "message": "TikTok needs at least 20 US dollars a day for each audience.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737585839634433"},
 {"key": "ads_per_group", "level": "group", "field": "group.adCount", "params": {"kind": "max_count", "max": 20}, "fix": "split_group", "message": "TikTok takes up to 20 ads at a time for each audience.", "question": "Can we split this audience into two?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "country_needed", "level": "group", "field": "targeting.countries", "params": {"kind": "min_count", "min": 1}, "fix": "ask", "message": "TikTok needs to know where to show your ads.", "question": "Which countries should these ads run in?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "adults_by_default", "level": "group", "field": "targeting.ageMin", "params": {"kind": "min_value", "min": 18}, "fix": "use_default", "severity": "warn", "message": "TikTok limits ads to people under 18, so we start at 18.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "age_bands", "level": "group", "field": "targeting.age", "params": {"kind": "age_bracket", "brackets": [[18, 24], [18, 34], [18, 44], [18, 54], [18, 65], [25, 34], [25, 44], [25, 54], [25, 65], [35, 44], [35, 54], [35, 65], [45, 54], [45, 65], [55, 65], [13, 17], [13, 24], [13, 34], [13, 44], [13, 54], [13, 65]]}, "fix": "nearest_bracket", "message": "TikTok only offers fixed age bands, so we use the closest one.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739499616346114"},
 {"key": "no_headline", "level": "ad", "field": "copy.headline", "params": {"kind": "not_supported", "what": "a separate headline"}, "fix": "drop_field", "severity": "warn", "message": "TikTok ads have no separate headline, so only the text is shown.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "body_needed", "level": "ad", "field": "copy.body", "params": {"kind": "required"}, "fix": "ask", "message": "TikTok needs a short text for this ad.", "question": "What should the ad say?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "body_max_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 100, "cjk_counts_double": true}, "fix": "shorten", "message": "TikTok refuses text longer than 100 characters. Chinese and Japanese words count double.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "body_emoji", "level": "ad", "field": "copy.body", "params": {"kind": "forbid_pattern", "pattern": "[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u200d\\ufe0f\\u20e3]", "what": "emoji"}, "fix": "strip", "message": "TikTok does not allow emoji in ad text.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "brand_name_length", "level": "ad", "field": "copy.brandName", "params": {"kind": "max_length", "max": 40}, "fix": "shorten", "message": "The name shown on a TikTok ad can have up to 40 characters.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "button_known", "level": "ad", "field": "copy.button", "params": {"kind": "one_of", "default": "LEARN_MORE", "values": ["LEARN_MORE", "SHOP_NOW", "SIGN_UP", "SUBSCRIBE", "DOWNLOAD_NOW", "INSTALL_NOW", "BOOK_NOW", "ORDER_NOW", "PREORDER_NOW", "GET_QUOTE", "CONTACT_US", "APPLY_NOW", "VISIT_STORE", "VIEW_NOW", "WATCH_NOW", "READ_MORE"]}, "fix": "use_default", "message": "TikTok does not offer this button, so we use one that it has.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737174886619138"},
 {"key": "link_needed", "level": "ad", "field": "ad.link", "params": {"kind": "required"}, "fix": "ask", "message": "This ad does not lead anywhere yet.", "question": "Which page should people land on?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "format_known", "level": "ad", "field": "ad.format", "params": {"kind": "one_of", "values": ["video", "carousel"]}, "fix": "drop_platform", "message": "TikTok only shows videos and carousels, not single pictures or plain text.", "question": "Should we leave TikTok out for this ad?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739953377508354"},
 {"key": "shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["9:16", "1:1", "16:9"], "preferred": "9:16"}, "fix": "crop", "message": "TikTok needs a vertical, square or wide video, and vertical works best.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737587322856449"},
 {"key": "video_size", "level": "asset", "field": "media.video", "params": {"kind": "media_size", "minWidth": 540, "minHeight": 540, "maxMb": 500, "types": ["mp4", "quicktime"]}, "fix": "crop", "message": "TikTok needs an MP4 or MOV video that is at least 540 pixels wide and no larger than 500 MB.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737587322856449"},
 {"key": "video_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 1, "max": 600}, "fix": "trim_video", "message": "Videos for TikTok can be up to 10 minutes long.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1737587322856449"},
 {"key": "video_best_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 5, "max": 60}, "fix": "trim_video", "severity": "warn", "message": "TikTok videos between 5 and 60 seconds keep people watching.", "v": false, "src": null},
 {"key": "image_size", "level": "asset", "field": "media.image", "params": {"kind": "media_size", "minWidth": 540, "minHeight": 540, "maxMb": 50, "types": ["jpeg", "png"]}, "fix": "crop", "message": "TikTok needs JPG or PNG pictures that are no larger than 50 MB.", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1739067433456642"},
 {"key": "carousel_cards", "level": "asset", "field": "media.count", "params": {"kind": "max_count", "max": 35, "min": 2, "formats": ["carousel"]}, "fix": "ask", "message": "A TikTok carousel can have up to 35 pictures.", "question": "Which 35 pictures should we keep?", "v": true, "src": "https://business-api.tiktok.com/portal/docs?id=1766217791987713"}
]$j$),
('snapchat', $j$[
 {"key": "connection_works", "level": "connection", "field": "connection.status", "params": {"kind": "one_of", "values": ["connected", "expiring"]}, "fix": "reconnect", "message": "Your Snapchat connection has stopped working, so nothing can be published.", "question": "Can you connect your Snapchat account again?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ads"},
 {"key": "permissions_given", "level": "connection", "field": "connection.scopes", "params": {"kind": "required"}, "fix": "reconnect", "message": "We do not have permission to make ads in your Snapchat account.", "question": "Can you connect Snapchat again and allow ads access?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ads"},
 {"key": "profile_needed", "level": "connection", "field": "connection.profileId", "params": {"kind": "required"}, "fix": "ask", "message": "Snapchat shows every ad under a public profile, and we do not have yours yet.", "question": "What is your Snapchat public profile ID?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "payment_missing", "level": "connection", "field": "connection.fundingSourceId", "params": {"kind": "required"}, "fix": "ask", "severity": "warn", "message": "We could not see a payment method on your Snapchat ad account. Ads do not run without one.", "question": "Have you added a card to your Snapchat ad account?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ad-accounts"},
 {"key": "pixel_needed", "level": "connection", "goals": ["sales", "leads"], "field": "connection.pixelId", "params": {"kind": "required"}, "fix": "ask", "message": "Snapchat needs your Snap Pixel to find people who buy or sign up.", "question": "Which Snap Pixel is on your website?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"key": "app_needed", "level": "campaign", "goals": ["app_installs"], "field": "campaign.appId", "params": {"kind": "required"}, "fix": "ask", "message": "We need your app's store page to count installs.", "question": "What is the App Store or Google Play link of your app?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/campaigns"},
 {"key": "wide_audience_by_law", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "housing|employment|credit", "flags": "iu", "what": "a narrow audience"}, "fix": "ask", "severity": "warn", "message": "Housing, job and credit ads need an ad account that Snapchat has marked for them. That choice cannot be undone.", "question": "Is your Snapchat ad account set up for housing, job or credit ads?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ad-accounts"},
 {"key": "politics_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "politic", "flags": "iu", "what": "political ads without a named payer"}, "fix": "ask", "severity": "warn", "message": "Snapchat checks every political ad by hand, and the ad has to say who paid for it.", "question": "Who should the ad name as the payer?", "v": true, "src": "https://www.snap.com/ad-policies/political"},
 {"key": "gambling_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "gambling", "flags": "iu", "what": "gambling ads without approval"}, "fix": "ask", "severity": "warn", "message": "Snapchat only runs gambling ads where they are legal, from advertisers it has approved.", "question": "Has Snapchat already approved you for gambling ads?", "v": false, "src": null},
 {"key": "campaign_name_length", "level": "campaign", "field": "campaign.name", "params": {"kind": "max_length", "max": 375}, "fix": "shorten", "message": "The campaign name is too long for Snapchat. It can have up to 375 characters.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/campaigns"},
 {"key": "group_name_length", "level": "group", "field": "group.name", "params": {"kind": "max_length", "max": 375}, "fix": "shorten", "message": "The audience name is too long for Snapchat. It can have up to 375 characters.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"key": "min_daily_budget", "level": "group", "field": "group.dailyBudget", "params": {"kind": "min_value", "min": 5}, "fix": "raise_budget", "message": "Snapchat needs at least 5 a day for each audience, in your account's currency.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/ad-squads"},
 {"key": "country_needed", "level": "group", "field": "targeting.countries", "params": {"kind": "min_count", "min": 1}, "fix": "ask", "message": "Snapchat needs to know where to show your ads.", "question": "Which countries should these ads run in?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/targeting"},
 {"key": "adults_by_default", "level": "group", "field": "targeting.ageMin", "params": {"kind": "min_value", "min": 18}, "fix": "use_default", "severity": "warn", "message": "Snapchat limits ads to people under 18 in the EU and UK, so we start at 18.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/targeting"},
 {"key": "headline_needed", "level": "ad", "field": "copy.headline", "params": {"kind": "required"}, "fix": "ask", "message": "Snapchat needs a headline for this ad.", "question": "What should the headline say?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "headline_max_length", "level": "ad", "field": "copy.headline", "params": {"kind": "max_length", "max": 34}, "fix": "shorten", "message": "Snapchat refuses headlines longer than 34 characters.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "headline_all_caps", "level": "ad", "field": "copy.headline", "params": {"kind": "forbid_pattern", "pattern": "^(?=.*\\p{Lu})[^\\p{Ll}]+$", "what": "all capital letters"}, "fix": "ask", "message": "Snapchat refuses headlines written only in capital letters.", "question": "How should the headline read in normal letters?", "v": true, "src": "https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US"},
 {"key": "body_not_shown", "level": "ad", "field": "copy.body", "params": {"kind": "not_supported", "what": "a longer text"}, "fix": "drop_field", "severity": "warn", "message": "Snapchat shows your headline and brand name, but no longer text.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "brand_name_needed", "level": "ad", "field": "copy.brandName", "params": {"kind": "required"}, "fix": "use_default", "message": "Snapchat needs your brand name on every ad.", "question": "Which brand name should the ad show?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "brand_name_length", "level": "ad", "field": "copy.brandName", "params": {"kind": "max_length", "max": 32}, "fix": "shorten", "message": "The brand name on a Snapchat ad can have up to 32 characters.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "button_known", "level": "ad", "goals": ["awareness", "traffic", "sales", "leads"], "field": "copy.button", "params": {"kind": "one_of", "default": "MORE", "values": ["MORE", "SHOP_NOW", "SIGN_UP", "ORDER_NOW", "BOOK_NOW", "APPLY_NOW", "GET_NOW", "VIEW", "WATCH", "READ", "PLAY", "LISTEN", "TRY", "SHOW", "BUY_TICKETS", "SHOWTIMES", "VIEW_MENU", "REQUEST_QUOTE", "DONATE", "VOTE", "PRE_REGISTER", "PLAY_GAME"]}, "fix": "use_default", "message": "Snapchat does not offer this button, so we use one that it has.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "button_known", "level": "ad", "goals": ["app_installs"], "field": "copy.button", "params": {"kind": "one_of", "default": "INSTALL_NOW", "values": ["INSTALL_NOW", "DOWNLOAD", "USE_APP", "GET_NOW", "PLAY_GAME", "PLAY", "TRY", "SIGN_UP", "SHOP_NOW", "ORDER_NOW", "BOOK_NOW", "VIEW", "WATCH", "DONATE", "VOTE", "DIRECTIONS"]}, "fix": "use_default", "message": "Snapchat does not offer this button, so we use one that it has.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "link_needed", "level": "ad", "field": "ad.link", "params": {"kind": "required"}, "fix": "ask", "message": "This ad does not lead anywhere yet.", "question": "Which page should people land on?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "link_secure", "level": "ad", "field": "ad.link", "params": {"kind": "forbid_pattern", "pattern": "^http://", "flags": "iu", "what": "links without https"}, "fix": "ask", "message": "Snapchat only accepts links that start with https.", "question": "What is the https address of this page?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "link_length", "level": "ad", "field": "ad.link", "params": {"kind": "max_length", "max": 2048}, "fix": "ask", "message": "Snapchat refuses links longer than 2,048 characters.", "question": "Is there a shorter link to this page?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "format_known", "level": "ad", "field": "ad.format", "params": {"kind": "one_of", "values": ["video", "image"]}, "fix": "drop_platform", "message": "We can only publish single videos and pictures on Snapchat, not carousels or plain text.", "question": "Should we leave Snapchat out for this ad?", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/creatives"},
 {"key": "shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["9:16"], "preferred": "9:16"}, "fix": "crop", "message": "Snapchat ads fill the whole phone screen, so the picture has to be vertical.", "v": true, "src": "https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US"},
 {"key": "image_size", "level": "asset", "field": "media.image", "params": {"kind": "media_size", "minWidth": 720, "minHeight": 1280, "maxMb": 5, "types": ["jpeg", "png"]}, "fix": "crop", "message": "Snapchat needs a JPG or PNG of at least 720 by 1280 pixels and no larger than 5 MB.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/media"},
 {"key": "video_size", "level": "asset", "field": "media.video", "params": {"kind": "media_size", "minWidth": 720, "minHeight": 1280, "maxMb": 1000, "types": ["mp4", "quicktime"]}, "fix": "crop", "message": "Snapchat needs an MP4 or MOV video of at least 720 by 1280 pixels and no larger than 1 GB.", "v": true, "src": "https://developers.snap.com/marketing-api/Ads-API/media"},
 {"key": "video_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 3, "max": 180}, "fix": "trim_video", "message": "Videos for Snapchat have to be between 3 seconds and 3 minutes long.", "v": true, "src": "https://businesshelp.snapchat.com/s/article/top-snap-specs?language=en_US"}
]$j$),
('reddit', $j$[
 {"key": "connection_works", "level": "connection", "field": "connection.status", "params": {"kind": "one_of", "values": ["connected", "expiring"]}, "fix": "reconnect", "message": "Your Reddit connection has stopped working, so nothing can be published.", "question": "Can you connect your Reddit account again?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "permissions_given", "level": "connection", "field": "connection.scopes", "params": {"kind": "required"}, "fix": "reconnect", "message": "We do not have permission to make ads in your Reddit account.", "question": "Can you connect Reddit again and allow ads access?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "profile_needed", "level": "connection", "field": "connection.profileId", "params": {"kind": "required"}, "fix": "ask", "message": "Reddit shows every ad as a post from a profile, and none is linked yet.", "question": "Which Reddit profile should your ads come from?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "payment_missing", "level": "connection", "field": "connection.fundingSourceId", "params": {"kind": "required"}, "fix": "ask", "severity": "warn", "message": "We could not see a payment method on your Reddit ad account. Ads do not run without one.", "question": "Have you added a card to your Reddit ad account?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "pixel_needed", "level": "connection", "field": "connection.pixelId", "params": {"kind": "required"}, "fix": "ask", "message": "Reddit asks for a Reddit Pixel on every campaign, even when you only want visits.", "question": "Which Reddit Pixel should we use?", "v": true, "from": "2026-07-13", "src": "https://ads-api.reddit.com/docs/blog/conversion-pixel-id-requirement-notice"},
 {"key": "app_needed", "level": "campaign", "goals": ["app_installs"], "field": "campaign.appId", "params": {"kind": "required"}, "fix": "ask", "message": "We need your app's store page to count installs.", "question": "What is the App Store or Google Play link of your app?", "v": true, "src": "https://ads-api.reddit.com/docs/v3/guides/programs/campaign/campaign-objective-matrix"},
 {"key": "wide_audience_by_law", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "housing|employment|credit", "flags": "iu", "what": "a narrow audience"}, "fix": "ask", "severity": "warn", "message": "Reddit has to know that this is a housing, job or credit ad, and only you can set that in Reddit Ads Manager.", "question": "Can you set the special ad category in Reddit Ads Manager before this campaign goes live?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "politics_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "politic", "flags": "iu", "what": "political ads without a sales contact"}, "fix": "drop_platform", "message": "Reddit only runs political ads from advertisers who work with its sales team.", "question": "Should we leave Reddit out of this campaign?", "v": false, "src": null},
 {"key": "regulated_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "gambling|alcohol|health", "flags": "iu", "what": "ads that need approval"}, "fix": "ask", "severity": "warn", "message": "Reddit may ask for a licence before it accepts alcohol, health or gambling ads.", "question": "Has Reddit already approved you for these ads?", "v": false, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "campaign_name_length", "level": "campaign", "field": "campaign.name", "params": {"kind": "max_length", "max": 500}, "fix": "shorten", "message": "The campaign name is too long for Reddit. It can have up to 500 characters.", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "campaign_name_min", "level": "campaign", "field": "campaign.name", "params": {"kind": "min_length", "min": 3}, "fix": "ask", "message": "The campaign name is too short for Reddit. It needs at least 3 characters.", "question": "What should we call this campaign?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "group_name_length", "level": "group", "field": "group.name", "params": {"kind": "max_length", "max": 500}, "fix": "shorten", "message": "The audience name is too long for Reddit. It can have up to 500 characters.", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "min_daily_budget", "level": "group", "field": "group.dailyBudget", "params": {"kind": "min_value", "min": 5, "currency": "USD"}, "fix": "raise_budget", "message": "Reddit needs at least 5 US dollars a day for each audience.", "v": false, "src": null},
 {"key": "country_needed", "level": "group", "field": "targeting.countries", "params": {"kind": "min_count", "min": 1}, "fix": "ask", "message": "Reddit needs to know where to show your ads.", "question": "Which countries should these ads run in?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "no_age_targeting", "level": "group", "field": "targeting.age", "params": {"kind": "not_supported", "what": "age targeting"}, "fix": "drop_field", "severity": "warn", "message": "Reddit does not let you choose ages, so this ad can reach people of any age there.", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "headline_needed", "level": "ad", "field": "copy.headline", "params": {"kind": "required"}, "fix": "ask", "message": "Reddit needs a post title for this ad.", "question": "What should the title say?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "headline_max_length", "level": "ad", "field": "copy.headline", "params": {"kind": "max_length", "max": 300}, "fix": "shorten", "message": "A Reddit post title can have up to 300 characters.", "v": false, "src": null},
 {"key": "headline_best_length", "level": "ad", "field": "copy.headline", "params": {"kind": "max_length", "max": 150}, "fix": "shorten", "severity": "warn", "message": "Short titles do better on Reddit. Try to stay under 150 characters.", "v": false, "src": null},
 {"key": "body_max_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 40000}, "fix": "shorten", "message": "The text of a Reddit post can have up to 40,000 characters.", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "button_known", "level": "ad", "field": "copy.button", "params": {"kind": "one_of", "default": "Learn More", "values": ["Learn More", "Shop Now", "Sign Up", "Subscribe", "Download", "Install", "Book Now", "Order Now", "Pre-order Now", "Get a Quote", "Contact Us", "Apply Now", "View More", "Read More", "Watch Now", "Listen Now", "Play Now", "Get Directions", "Visit Store", "Buy Tickets", "Get Showtimes", "See Menu", "Donate Now", "Remind Me"]}, "fix": "use_default", "message": "Reddit does not offer this button, so we use one that it has.", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "link_needed", "level": "ad", "field": "ad.link", "params": {"kind": "required"}, "fix": "ask", "message": "This ad does not lead anywhere yet.", "question": "Which page should people land on?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "link_length", "level": "ad", "field": "ad.link", "params": {"kind": "max_length", "max": 5000}, "fix": "ask", "message": "Reddit refuses links longer than 5,000 characters.", "question": "Is there a shorter link to this page?", "v": true, "src": "https://ads-api.reddit.com/api/v3/openapi.json"},
 {"key": "shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["4:5", "1:1", "1.91:1", "16:9", "9:16"], "preferred": "4:5"}, "fix": "crop", "message": "This picture does not fit a Reddit post.", "v": false, "src": null},
 {"key": "image_size", "level": "asset", "field": "media.image", "params": {"kind": "media_size", "minWidth": 400, "minHeight": 300, "maxMb": 3, "types": ["jpeg", "png"]}, "fix": "crop", "message": "Reddit needs a JPG or PNG no larger than 3 MB.", "v": false, "src": null},
 {"key": "video_size", "level": "asset", "field": "media.video", "params": {"kind": "media_size", "minWidth": 400, "minHeight": 400, "maxMb": 1000, "types": ["mp4", "quicktime"]}, "fix": "crop", "message": "Reddit needs an MP4 or MOV video no larger than 1 GB.", "v": false, "src": null},
 {"key": "video_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 2, "max": 900}, "fix": "trim_video", "message": "Videos for Reddit have to be between 2 seconds and 15 minutes long.", "v": false, "src": null},
 {"key": "carousel_cards", "level": "asset", "field": "media.count", "params": {"kind": "max_count", "max": 6, "min": 2, "formats": ["carousel"]}, "fix": "ask", "message": "A Reddit carousel can have 2 to 6 cards.", "question": "Which 6 cards should we keep?", "v": false, "src": null}
]$j$),
('x', $j$[
 {"key": "connection_works", "level": "connection", "field": "connection.status", "params": {"kind": "one_of", "values": ["connected", "expiring"]}, "fix": "reconnect", "message": "Your X connection has stopped working, so nothing can be published.", "question": "Can you connect your X account again?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "permissions_given", "level": "connection", "field": "connection.scopes", "params": {"kind": "required"}, "fix": "reconnect", "message": "We do not have permission to make ads in your X account.", "question": "Can you connect X again and allow ads access?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "profile_needed", "level": "connection", "field": "connection.profileId", "params": {"kind": "required"}, "fix": "ask", "message": "X shows every ad as a post from an account, and none is linked yet.", "question": "Which X account should your ads come from?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "payment_needed", "level": "connection", "field": "connection.fundingSourceId", "params": {"kind": "required"}, "fix": "ask", "message": "X cannot make a campaign until a card is on your X Ads account.", "question": "Can you add a card in X Ads, then tell us when it is there?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "pixel_needed", "level": "connection", "goals": ["sales", "leads"], "field": "connection.pixelId", "params": {"kind": "required"}, "fix": "ask", "message": "X needs your X Pixel to find people who buy or sign up.", "question": "Which X Pixel event counts as a sale or sign-up?", "v": false, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "app_needed", "level": "campaign", "goals": ["app_installs"], "field": "campaign.appId", "params": {"kind": "required"}, "fix": "ask", "message": "We need your app's store page to count installs.", "question": "What is the App Store or Google Play link of your app?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "regulated_approval", "level": "campaign", "field": "campaign.specialCategories", "params": {"kind": "forbid_pattern", "pattern": "politic|gambling|alcohol|health|credit|financial", "flags": "iu", "what": "ads that need approval"}, "fix": "ask", "severity": "warn", "message": "X has to approve political, gambling, alcohol, health and finance ads first, and the rules differ by country.", "question": "Has X already approved you for these ads?", "v": false, "src": "https://business.x.com/en/help/ads-policies/ads-content-policies/political-content"},
 {"key": "campaign_name_length", "level": "campaign", "field": "campaign.name", "params": {"kind": "max_length", "max": 255}, "fix": "shorten", "message": "The campaign name is too long for X. It can have up to 255 characters.", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "group_name_length", "level": "group", "field": "group.name", "params": {"kind": "max_length", "max": 255}, "fix": "shorten", "message": "The audience name is too long for X. It can have up to 255 characters.", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "min_daily_budget", "level": "group", "field": "group.dailyBudget", "params": {"kind": "min_value", "min": 5, "currency": "USD"}, "fix": "raise_budget", "severity": "warn", "message": "X publishes no minimum budget. Under 5 US dollars a day, an ad is unlikely to be shown enough to learn anything.", "v": false, "src": null},
 {"key": "country_needed", "level": "group", "field": "targeting.countries", "params": {"kind": "min_count", "min": 1}, "fix": "ask", "message": "X needs to know where to show your ads.", "question": "Which countries should these ads run in?", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "age_bands", "level": "group", "field": "targeting.age", "params": {"kind": "age_bracket", "brackets": [[18, 34], [18, 49], [18, 54], [18, 65], [21, 34], [21, 49], [21, 54], [21, 65], [25, 49], [25, 54], [25, 65], [35, 49], [35, 54], [35, 65], [50, 65], [13, 24], [13, 34], [13, 49], [13, 54], [13, 65]]}, "fix": "nearest_bracket", "message": "X only offers fixed age bands, so we use the closest one.", "v": true, "src": "https://docs.x.com/x-ads-api/campaign-management/reference"},
 {"key": "body_needed", "level": "ad", "field": "copy.body", "params": {"kind": "required"}, "fix": "ask", "message": "X needs a text for this post.", "question": "What should the post say?", "v": false, "src": null},
 {"key": "body_max_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 280}, "fix": "shorten", "message": "A post on X can have up to 280 characters.", "v": false, "src": null},
 {"key": "text_ad_body_max_length", "level": "ad", "field": "copy.body", "params": {"kind": "max_length", "max": 255, "formats": ["text"]}, "fix": "shorten", "message": "On X, a text ad can have up to 255 characters, because its link counts towards the 280.", "v": false, "src": null},
 {"key": "headline_max_length", "level": "ad", "field": "copy.headline", "params": {"kind": "max_length", "max": 70}, "fix": "shorten", "message": "The title under the picture on X can have up to 70 characters.", "v": false, "src": "https://docs.x.com/x-ads-api/creatives/reference"},
 {"key": "no_button", "level": "ad", "goals": ["awareness", "traffic", "sales", "leads"], "field": "copy.button", "params": {"kind": "not_supported", "what": "buttons on website ads"}, "fix": "drop_field", "severity": "warn", "message": "Website ads on X have no button. People tap the picture or the title instead.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "button_known", "level": "ad", "goals": ["app_installs"], "field": "copy.button", "params": {"kind": "one_of", "default": "INSTALL", "values": ["INSTALL", "OPEN", "PLAY", "SHOP", "BOOK", "ORDER", "CONNECT"]}, "fix": "use_default", "message": "X does not offer this button, so we use one that it has.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "link_needed", "level": "ad", "field": "ad.link", "params": {"kind": "required"}, "fix": "ask", "message": "This ad does not lead anywhere yet.", "question": "Which page should people land on?", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["1:1", "1.91:1"], "preferred": "1:1", "formats": ["image", "carousel"]}, "fix": "crop", "message": "Pictures on X website ads have to be square or wide.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "video_shape", "level": "asset", "field": "media.aspect", "params": {"kind": "aspect", "allowed": ["1:1", "16:9"], "preferred": "1:1", "formats": ["video"]}, "fix": "crop", "message": "Videos on X website ads have to be square or wide.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "image_size", "level": "asset", "field": "media.image", "params": {"kind": "media_size", "minWidth": 800, "minHeight": 418, "maxMb": 3, "types": ["jpeg", "png"]}, "fix": "crop", "message": "X needs a JPG or PNG that is at least 800 pixels wide and no larger than 3 MB.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "video_size", "level": "asset", "field": "media.video", "params": {"kind": "media_size", "minWidth": 320, "minHeight": 320, "maxMb": 512, "types": ["mp4", "quicktime"]}, "fix": "crop", "message": "X needs an MP4 or MOV video no larger than 512 MB.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "video_length", "level": "asset", "field": "media.duration", "params": {"kind": "duration", "min": 0.5, "max": 1200}, "fix": "trim_video", "message": "Videos for X can be up to 20 minutes long.", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"},
 {"key": "carousel_cards", "level": "asset", "field": "media.count", "params": {"kind": "max_count", "max": 6, "min": 2, "formats": ["carousel"]}, "fix": "ask", "message": "A carousel on X can have 2 to 6 cards.", "question": "Which 6 cards should we keep?", "v": true, "src": "https://docs.x.com/x-ads-api/creatives"}
]$j$);

insert into public.platform_rules (platform, api_version, rule_key, level, goal, kind, field, params, fix, severity, message, question, effective_from, verified, source_url, checked_at)
select p.key, p.api_version, r.key, r.level, g.goal, r.params ->> 'kind', r.field, r.params, r.fix, coalesce(r.severity, 'block'), r.message, r.question, r."from", r.v, r.src, '2026-12-12'
from seed_platform_rules s
join public.platforms p on p.key = s.platform
cross join lateral jsonb_to_recordset(s.rules) as r(key text, level text, goals text[], field text, params jsonb, fix text, severity text, message text, question text, "from" date, v boolean, src text)
cross join lateral unnest(coalesce(r.goals, array[null]::text[])) as g(goal)
on conflict (platform, rule_key, goal) do update set api_version = excluded.api_version, level = excluded.level, kind = excluded.kind, field = excluded.field, params = excluded.params, fix = excluded.fix, severity = excluded.severity,
  message = excluded.message, question = excluded.question, effective_from = excluded.effective_from, verified = excluded.verified, source_url = excluded.source_url, checked_at = excluded.checked_at;

-- Take out rules this file no longer lists
delete from public.platform_rules pr using seed_platform_rules s
where s.platform = pr.platform and not exists (
  select 1 from jsonb_array_elements(s.rules) r where r ->> 'key' = pr.rule_key and case when pr.goal is null then r -> 'goals' is null else r -> 'goals' ? pr.goal end
);
drop table seed_platform_rules;

-- Setup guides
-- questions: [{key, question, options: [{value, label}]}]. Answers are saved in setup_progress.answers under the same key.
-- steps: applies_if {key: [values]} means the step only shows when every listed answer matches. The key "goals" reads the goals the user picked; any other key is one of the questions above. No applies_if means always.
--   needs: what to have at hand: none, code (a code sent by the platform), phone, card, id (a passport or business papers).
-- gotchas: [{title, detail}]. permissions: [{scope, plain}]. scope is what the connection asks for; TikTok uses numbers for its permission groups.
insert into public.setup_guides (platform, intro, minutes, questions, steps, gotchas, permissions, checked_at) values
('meta', 'You need a Facebook Page, an ad account with a card, and a pixel if you want sales or leads. One account covers Facebook and Instagram.', 20,
 $j$[
  {"key": "has_page", "question": "Does your business have a Facebook Page?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Not yet"}]},
  {"key": "has_ad_account", "question": "Have you run ads on Facebook or Instagram before?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "has_instagram", "question": "Is your business on Instagram?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "site_tool", "question": "What is your website made with?", "options": [{"value": "shopify", "label": "Shopify"}, {"value": "wordpress", "label": "WordPress"}, {"value": "wix", "label": "Wix"}, {"value": "other", "label": "Something else"}]}
 ]$j$,
 $j$[
  {"key": "business_portfolio", "title": "Open a Meta business portfolio", "detail": "Go to Meta Business Suite and sign in with your own Facebook login. Choose Create, then enter your business name, your name and your work email. Click the link Meta sends you.", "where": "Meta Business Suite", "url": "https://business.facebook.com/", "needs": "code", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "create_page", "title": "Make a Facebook Page", "detail": "Open the link, type your business name and a category such as Clothing shop, then choose Create Page. Add your logo as the profile picture. Meta does not let any app do this step for you.", "where": "Facebook", "url": "https://www.facebook.com/pages/create", "needs": "none", "applies_if": {"has_page": ["no"]}},
  {"key": "add_page", "title": "Add the Page to your business", "detail": "In Settings, open Accounts, then Pages. Choose Add and pick your Page.", "where": "Meta Business Settings", "url": "https://business.facebook.com/settings/pages", "needs": "none"},
  {"key": "ad_account", "title": "Make an ad account", "detail": "In Settings, open Accounts, then Ad accounts. Choose Add, then Create a new ad account. Pick the currency you pay in and your time zone. You cannot change them later.", "where": "Meta Business Settings", "url": "https://business.facebook.com/settings/ad-accounts", "needs": "none", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "payment", "title": "Add a card", "detail": "Open Billing and payments, choose Add payment method and enter your card. Meta charges it after your ads run, never before.", "where": "Meta Billing", "url": "https://business.facebook.com/billing_hub/payment_settings", "needs": "card"},
  {"key": "instagram", "title": "Link your Instagram account", "detail": "In Settings, open Accounts, then Instagram accounts. Choose Add and sign in to Instagram. It has to be a business or creator account, which you can switch to in the Instagram app for free.", "where": "Meta Business Settings", "url": "https://business.facebook.com/settings/instagram-account-v2s", "needs": "none", "applies_if": {"has_instagram": ["yes"]}},
  {"key": "pixel", "title": "Make a pixel", "detail": "Open Events Manager, choose Connect data, then Web. Give it your website's name. The pixel tells Meta when someone buys or signs up.", "where": "Meta Events Manager", "url": "https://business.facebook.com/events_manager2", "needs": "none", "applies_if": {"goals": ["sales", "leads"]}},
  {"key": "pixel_shopify", "title": "Turn on the pixel in Shopify", "detail": "In Shopify, add the Facebook and Instagram app. Sign in, choose your pixel and set data sharing to Maximum. No code is needed.", "where": "Shopify admin", "url": "https://apps.shopify.com/facebook", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["shopify"]}},
  {"key": "pixel_wordpress", "title": "Put the pixel on WordPress", "detail": "In WordPress, open Plugins, then Add New, and install Meta pixel for WordPress. Open its settings and connect it to your pixel.", "where": "WordPress admin", "url": "https://wordpress.org/plugins/official-facebook-pixel/", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["wordpress"]}},
  {"key": "pixel_wix", "title": "Put the pixel on Wix", "detail": "In Wix, open Marketing Integrations, find Meta pixel, choose Connect and paste your pixel ID.", "where": "Wix dashboard", "url": "https://manage.wix.com/", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["wix"]}},
  {"key": "pixel_other", "title": "Put the pixel on your website", "detail": "Copy the snippet we show you and paste it before the closing head tag on every page, or send it to the person who looks after your website. Google Tag Manager works too.", "where": "Your website", "url": null, "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["other"]}},
  {"key": "connect", "title": "Connect Meta here", "detail": "Press Connect Meta and sign in. Pick your business, your Page, your Instagram account and your ad account, and leave every box ticked.", "where": "This app", "url": null, "needs": "none"}
 ]$j$,
 $j$[
  {"title": "Use your real Facebook login", "detail": "New or empty Facebook profiles are often blocked when they open an ad account. Use the login you have had for a while."},
  {"title": "New accounts start small", "detail": "Meta puts a low daily spending limit on new ad accounts and raises it as you pay your bills."},
  {"title": "Check the currency", "detail": "The currency and time zone of an ad account are fixed once it is made."},
  {"title": "Ads in the EU name who pays", "detail": "If you show ads in the EU, your legal business name is shown with them. We ask you for it once."}
 ]$j$,
 $j$[
  {"scope": "ads_management", "plain": "Make, change and pause ads in the ad account you pick"},
  {"scope": "ads_read", "plain": "Read how your ads are doing"},
  {"scope": "business_management", "plain": "See which ad accounts and pixels your business has"},
  {"scope": "pages_show_list", "plain": "See the list of your Pages so you can pick one"},
  {"scope": "pages_read_engagement", "plain": "Read your Page's name and picture"},
  {"scope": "pages_manage_ads", "plain": "Show ads under your Page's name"},
  {"scope": "instagram_basic", "plain": "See your Instagram account's name and picture"}
 ]$j$, '2026-12-12'),
('tiktok', 'You need a TikTok for Business account with a card, and a TikTok profile for your ads to come from. TikTok asks you to connect again every 30 days.', 25,
 $j$[
  {"key": "has_ad_account", "question": "Have you run ads on TikTok before?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "has_profile", "question": "Does your business have a TikTok profile?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Not yet"}]},
  {"key": "site_tool", "question": "What is your website made with?", "options": [{"value": "shopify", "label": "Shopify"}, {"value": "wordpress", "label": "WordPress"}, {"value": "wix", "label": "Wix"}, {"value": "other", "label": "Something else"}]}
 ]$j$,
 $j$[
  {"key": "create_profile", "title": "Make a TikTok profile for your business", "detail": "Install the TikTok app, sign up with your work email and pick your business name. Then open Settings, Account, and choose Switch to Business Account. It is free.", "where": "TikTok app", "url": "https://www.tiktok.com/signup", "needs": "phone", "applies_if": {"has_profile": ["no"]}},
  {"key": "business_account", "title": "Open a TikTok for Business account", "detail": "Open the link and sign up with your work email. Type the 6-digit code TikTok sends you. Enter your country, time zone, business name and currency. You cannot change the currency later.", "where": "TikTok Ads Manager", "url": "https://ads.tiktok.com/i18n/signup", "needs": "code", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "verify_business", "title": "Show that your business is real", "detail": "TikTok may ask for your website and a business registration or tax document. Upload a clear photo or PDF. Most accounts are checked within a day.", "where": "TikTok Ads Manager", "url": "https://ads.tiktok.com/", "needs": "id", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "payment", "title": "Add a card", "detail": "Open Tools, then Billing, and add a card. Some countries pay first and spend later, so add enough for your first week.", "where": "TikTok Ads Manager", "url": "https://ads.tiktok.com/", "needs": "card"},
  {"key": "link_profile", "title": "Link your TikTok profile", "detail": "Open Tools, then TikTok accounts. Choose Link account, scan the code with your phone and allow access. This lets your ads come from your own profile.", "where": "TikTok Business Center", "url": "https://business.tiktok.com/", "needs": "phone"},
  {"key": "pixel", "title": "Make a pixel", "detail": "Open Tools, then Events, choose Web events and Create pixel. Pick Standard mode and add the events for a purchase or a form.", "where": "TikTok Events Manager", "url": "https://ads.tiktok.com/", "needs": "none", "applies_if": {"goals": ["sales", "leads"]}},
  {"key": "pixel_shopify", "title": "Turn on the pixel in Shopify", "detail": "In Shopify, add the TikTok app, sign in and choose your pixel. Set data sharing to Maximum. No code is needed.", "where": "Shopify admin", "url": "https://apps.shopify.com/tiktok", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["shopify"]}},
  {"key": "pixel_other", "title": "Put the pixel on your website", "detail": "Copy the snippet we show you and paste it before the closing head tag on every page, or send it to the person who looks after your website. Google Tag Manager works too.", "where": "Your website", "url": null, "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["wordpress", "wix", "other"]}},
  {"key": "add_app", "title": "Add your app to TikTok", "detail": "Open Tools, then Events, choose App events and paste the store link of your app. TikTok counts installs through a measurement partner such as AppsFlyer or Adjust.", "where": "TikTok Events Manager", "url": "https://ads.tiktok.com/", "needs": "none", "applies_if": {"goals": ["app_installs"]}},
  {"key": "connect", "title": "Connect TikTok here", "detail": "Press Connect TikTok and sign in with the same email. Pick your ad account and your TikTok profile, and allow everything on the list.", "where": "This app", "url": null, "needs": "none"}
 ]$j$,
 $j$[
  {"title": "Connect again every 30 days", "detail": "TikTok ends every connection after 30 days. Your ads keep running, and we remind you a few days before."},
  {"title": "The least you can spend", "detail": "TikTok needs about 20 US dollars a day for each audience. Start with one or two audiences."},
  {"title": "Videos only, or carousels", "detail": "TikTok does not show single pictures. We make a video or a carousel for it."},
  {"title": "Businesses in Singapore", "detail": "From 21 November 2026, TikTok checks the business papers of every advertiser in Singapore before ads can run."}
 ]$j$,
 $j$[
  {"scope": "1", "plain": "See your ad accounts so you can pick one"},
  {"scope": "2", "plain": "Make, change and pause ads in the ad account you pick"},
  {"scope": "4", "plain": "Read how your ads are doing"},
  {"scope": "5", "plain": "Read what people did after they saw an ad"},
  {"scope": "6", "plain": "Upload the videos and pictures you approve here"},
  {"scope": "7", "plain": "See the apps you have added to TikTok"},
  {"scope": "8", "plain": "See which pixels you have"},
  {"scope": "18000000", "plain": "Show ads under your TikTok profile"}
 ]$j$, '2026-12-12'),
('snapchat', 'You need a Snapchat business account with a card, and a public profile for your ads to come from. You paste one ID, and we show you where to find it.', 20,
 $j$[
  {"key": "has_ad_account", "question": "Have you run ads on Snapchat before?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "has_profile", "question": "Does your business have a Snapchat public profile?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Not yet"}, {"value": "unsure", "label": "I am not sure"}]},
  {"key": "site_tool", "question": "What is your website made with?", "options": [{"value": "shopify", "label": "Shopify"}, {"value": "wordpress", "label": "WordPress"}, {"value": "wix", "label": "Wix"}, {"value": "other", "label": "Something else"}]}
 ]$j$,
 $j$[
  {"key": "business_account", "title": "Open a Snapchat business account", "detail": "Open the link and sign in or sign up. Enter your business name, email, country and currency. Type the code Snapchat sends you. This also makes your first ad account.", "where": "Snapchat Ads Manager", "url": "https://ads.snapchat.com/", "needs": "code", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "payment", "title": "Add a card or PayPal", "detail": "Open the menu, then Billing and Payments. Choose Add payment method and enter your card or PayPal.", "where": "Snapchat Ads Manager", "url": "https://ads.snapchat.com/", "needs": "card"},
  {"key": "public_profile", "title": "Make a public profile", "detail": "Open the menu, then Public Profiles, and choose Create. Add your business name, your logo and one line about what you do. Snapchat shows every ad under this profile.", "where": "Snapchat Business Manager", "url": "https://business.snapchat.com/", "needs": "none", "applies_if": {"has_profile": ["no", "unsure"]}},
  {"key": "profile_id", "title": "Copy your profile ID", "detail": "Open your public profile in Business Manager and choose Settings. Copy the long ID with dashes in it and keep it for the last step.", "where": "Snapchat Business Manager", "url": "https://business.snapchat.com/", "needs": "none"},
  {"key": "pixel", "title": "Make a Snap Pixel", "detail": "Open the menu, then Events Manager. Choose New Event Source, then Web, and give it your website's name.", "where": "Snapchat Events Manager", "url": "https://ads.snapchat.com/", "needs": "none", "applies_if": {"goals": ["sales", "leads"]}},
  {"key": "pixel_shopify", "title": "Turn on the pixel in Shopify", "detail": "In Shopify, add the Snapchat Ads app, sign in and choose your pixel. No code is needed.", "where": "Shopify admin", "url": "https://apps.shopify.com/snapchat-ads", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["shopify"]}},
  {"key": "pixel_other", "title": "Put the pixel on your website", "detail": "Copy the snippet we show you and paste it before the closing head tag on every page, or send it to the person who looks after your website. Google Tag Manager works too.", "where": "Your website", "url": null, "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["wordpress", "wix", "other"]}},
  {"key": "connect", "title": "Connect Snapchat here", "detail": "Press Connect Snapchat and sign in. Pick your ad account, then paste the profile ID you copied.", "where": "This app", "url": null, "needs": "none"}
 ]$j$,
 $j$[
  {"title": "Public profile and ad account are two things", "detail": "Your ads need both. A personal Snapchat profile does not work."},
  {"title": "Housing, jobs or credit", "detail": "If you advertise any of these, tell Snapchat when you make the ad account. It cannot be turned on later without a new account, and it cannot be turned off."},
  {"title": "Headlines are short", "detail": "A Snapchat headline can only have 34 characters. We write a shorter one for you."}
 ]$j$,
 $j$[
  {"scope": "snapchat-marketing-api", "plain": "Make, change and pause ads, and read how they are doing"},
  {"scope": "snapchat-profile-api", "plain": "Show ads under your public profile"}
 ]$j$, '2026-12-12'),
('reddit', 'You need a Reddit Ads account with a card, a Reddit profile for your ads to come from, and a Reddit Pixel. Reddit asks for the pixel on every campaign.', 20,
 $j$[
  {"key": "has_ad_account", "question": "Have you run ads on Reddit before?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "has_profile", "question": "Does your business have a Reddit account?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Not yet"}]},
  {"key": "site_tool", "question": "What is your website made with?", "options": [{"value": "shopify", "label": "Shopify"}, {"value": "wordpress", "label": "WordPress"}, {"value": "wix", "label": "Wix"}, {"value": "other", "label": "Something else"}]}
 ]$j$,
 $j$[
  {"key": "create_profile", "title": "Make a Reddit account for your business", "detail": "Sign up with your work email and type the code Reddit sends you. Pick a name people will link to your business, because you cannot change it later. Add your logo.", "where": "Reddit", "url": "https://www.reddit.com/register/", "needs": "code", "applies_if": {"has_profile": ["no"]}},
  {"key": "ads_account", "title": "Open a Reddit Ads account", "detail": "Open the link while you are signed in to Reddit. Enter your business name, country, time zone and currency.", "where": "Reddit Ads", "url": "https://ads.reddit.com/", "needs": "none", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "payment", "title": "Add a card", "detail": "Open Billing, choose Add payment method and enter your card. Reddit charges it as your ads run.", "where": "Reddit Ads", "url": "https://ads.reddit.com/", "needs": "card"},
  {"key": "pixel", "title": "Make a Reddit Pixel", "detail": "Open Events Manager and choose the Reddit Pixel. Copy its ID. Reddit asks for it on every campaign, even if you only want visits.", "where": "Reddit Events Manager", "url": "https://ads.reddit.com/", "needs": "none"},
  {"key": "pixel_shopify", "title": "Turn on the pixel in Shopify", "detail": "In Shopify, add the Reddit Ads app, sign in and choose your pixel. No code is needed.", "where": "Shopify admin", "url": "https://apps.shopify.com/reddit-ads", "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["shopify"]}},
  {"key": "pixel_other", "title": "Put the pixel on your website", "detail": "Copy the snippet we show you and paste it before the closing head tag on every page, or send it to the person who looks after your website. Google Tag Manager works too.", "where": "Your website", "url": null, "needs": "none", "applies_if": {"goals": ["sales", "leads"], "site_tool": ["wordpress", "wix", "other"]}},
  {"key": "connect", "title": "Connect Reddit here", "detail": "Press Connect Reddit and sign in with the account that owns the ads. Pick your ad account, your profile and your pixel.", "where": "This app", "url": null, "needs": "none"}
 ]$j$,
 $j$[
  {"title": "No age setting", "detail": "Reddit does not let advertisers choose ages. If your product is only for adults, Reddit may not be the right place."},
  {"title": "Review takes longer", "detail": "Reddit can take up to 48 working hours to check an ad. Plan your start date with that in mind."},
  {"title": "Make the pixel yourself", "detail": "Reddit stops making pixels for new accounts on its own from 8 February 2027."},
  {"title": "Comments are off", "detail": "We turn comments off on your ads. You can turn them on in Reddit Ads if you want to answer people."}
 ]$j$,
 $j$[
  {"scope": "adsread", "plain": "See your ad accounts and read how your ads are doing"},
  {"scope": "adsedit", "plain": "Make, change and pause ads in the ad account you pick"}
 ]$j$, '2026-12-12'),
('x', 'You need an X account for your business and an X Ads account with a card on it. X will not make a campaign until the card is there.', 15,
 $j$[
  {"key": "has_profile", "question": "Does your business have an X account?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Not yet"}]},
  {"key": "has_ad_account", "question": "Have you run ads on X before?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "No"}]},
  {"key": "owns_login", "question": "Can you sign in to the business X account yourself?", "options": [{"value": "yes", "label": "Yes"}, {"value": "no", "label": "Someone else does"}]},
  {"key": "site_tool", "question": "What is your website made with?", "options": [{"value": "shopify", "label": "Shopify"}, {"value": "wordpress", "label": "WordPress"}, {"value": "wix", "label": "Wix"}, {"value": "other", "label": "Something else"}]}
 ]$j$,
 $j$[
  {"key": "create_profile", "title": "Make an X account for your business", "detail": "Sign up with your work email and type the code X sends you. Add your logo, one line about what you do and your website.", "where": "X", "url": "https://x.com/i/flow/signup", "needs": "code", "applies_if": {"has_profile": ["no"]}},
  {"key": "ads_account", "title": "Open an X Ads account", "detail": "Open the link while you are signed in to your business account. Choose your country and time zone. You cannot change them later.", "where": "X Ads", "url": "https://ads.x.com/", "needs": "none", "applies_if": {"has_ad_account": ["no"]}},
  {"key": "payment", "title": "Add a card", "detail": "Open the account menu, then Payment methods, and add your card. X does not let any app do this, and campaigns cannot be made without it.", "where": "X Ads", "url": "https://ads.x.com/", "needs": "card"},
  {"key": "access", "title": "Ask for access", "detail": "Ask the person who owns the account to open Edit access to account in X Ads, add your handle and choose Account administrator or Ad manager.", "where": "X Ads", "url": "https://ads.x.com/", "needs": "none", "applies_if": {"owns_login": ["no"]}},
  {"key": "pixel", "title": "Make an X Pixel event", "detail": "Open Tools, then Events Manager. Choose Add event source, then add an event for a purchase or a sign-up.", "where": "X Events Manager", "url": "https://ads.x.com/", "needs": "none", "applies_if": {"goals": ["sales", "leads"]}},
  {"key": "pixel_install", "title": "Put the pixel on your website", "detail": "Copy the snippet we show you and paste it before the closing head tag on every page, or send it to the person who looks after your website. Google Tag Manager works too.", "where": "Your website", "url": null, "needs": "none", "applies_if": {"goals": ["sales", "leads"]}},
  {"key": "connect", "title": "Connect X here", "detail": "Press Connect X and sign in with the account you use for X Ads. Pick your ad account and the handle your ads should come from.", "where": "This app", "url": null, "needs": "none"}
 ]$j$,
 $j$[
  {"title": "The card comes first", "detail": "Most X setups stop here. Without a card on the ads account, X refuses every campaign."},
  {"title": "Website ads have no button", "detail": "People tap the picture or the title. We write the title so it says what happens next."},
  {"title": "Wide age bands", "detail": "X only offers set age bands such as 18 to 34 or 25 and over. We pick the closest one."}
 ]$j$,
 $j$[
  {"scope": "ads.read", "plain": "See your ad accounts and read how your ads are doing"},
  {"scope": "ads.write", "plain": "Make, change and pause ads in the ad account you pick"},
  {"scope": "media.write", "plain": "Upload the pictures and videos you approve here"},
  {"scope": "offline.access", "plain": "Stay connected so your numbers update every day"}
 ]$j$, '2026-12-12')
on conflict (platform) do update set intro = excluded.intro, minutes = excluded.minutes, questions = excluded.questions, steps = excluded.steps, gotchas = excluded.gotchas, permissions = excluded.permissions, checked_at = excluded.checked_at;
