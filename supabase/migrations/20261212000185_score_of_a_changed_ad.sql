-- A score belongs to the ad the test audience saw. When an ad is changed in place, what they saw is kept here with its score,
-- and judge_score is emptied until the change is taken back or the ad is tested again. Null while the ad is still the one they saw.
alter table public.ads add column if not exists tested jsonb;
