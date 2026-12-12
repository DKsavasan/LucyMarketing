-- How much one report call may ask for. Sources: docs/research_notes and the platforms' public reporting docs, checked 12 December 2026.
insert into public.report_limits (platform, granularity, max_days, max_ids, calls, per_seconds, note, verified, checked_at) values
  ('meta', 'day', 90, 50, 60, 300, 'No fixed limit; kept short so a call never has to become an async job. Real headroom comes from the x-fb-ads-insights-throttle header', false, '2026-12-12'),
  ('meta', 'hour', 7, 50, 60, 300, 'Hourly rows come through a breakdown', false, '2026-12-12'),
  ('meta', 'breakdown', 30, 50, 60, 300, 'Some breakdowns need an async job', false, '2026-12-12'),
  ('meta', 'total', null, 50, 60, 300, 'One figure for the whole period', false, '2026-12-12'),
  ('tiktok', 'day', 30, 100, 600, 60, 'Up to 30 days per call with daily rows', true, '2026-12-12'),
  ('tiktok', 'hour', 1, 100, 600, 60, 'Hourly rows cover one day per call', false, '2026-12-12'),
  ('tiktok', 'breakdown', 30, 100, 600, 60, 'Audience report', false, '2026-12-12'),
  ('tiktok', 'total', null, 100, 600, 60, 'One figure for the whole period', false, '2026-12-12'),
  ('snapchat', 'day', 31, 50, 600, 60, '10 requests a second per token', false, '2026-12-12'),
  ('snapchat', 'hour', 7, 50, 600, 60, 'Hourly rows cover at most 7 days per call', true, '2026-12-12'),
  ('snapchat', 'breakdown', 31, 50, 600, 60, 'Not available with hourly rows', false, '2026-12-12'),
  ('snapchat', 'total', null, 50, 600, 60, 'TOTAL or LIFETIME', false, '2026-12-12'),
  ('reddit', 'day', 90, 100, 60, 60, '60 report requests a minute', false, '2026-12-12'),
  ('reddit', 'hour', 7, 100, 60, 60, '60 report requests a minute', false, '2026-12-12'),
  ('reddit', 'breakdown', 30, 100, 60, 60, 'A date or hour breakdown is required as well', false, '2026-12-12'),
  ('reddit', 'total', null, 100, 60, 60, 'One figure for the whole period', false, '2026-12-12'),
  ('x', 'day', 7, 20, 250, 900, '20 IDs and 7 days per call; 250 calls per 15 minutes', true, '2026-12-12'),
  ('x', 'hour', 7, 20, 250, 900, '20 IDs and 7 days per call; 250 calls per 15 minutes', true, '2026-12-12'),
  ('x', 'breakdown', 45, 20, 100, 900, 'Async jobs only, one breakdown per job, 45 days at most', true, '2026-12-12'),
  ('x', 'total', null, 20, 250, 900, 'Reach has its own endpoint', false, '2026-12-12')
on conflict (platform, granularity) do update set max_days = excluded.max_days, max_ids = excluded.max_ids, calls = excluded.calls, per_seconds = excluded.per_seconds, note = excluded.note, verified = excluded.verified, checked_at = excluded.checked_at;
