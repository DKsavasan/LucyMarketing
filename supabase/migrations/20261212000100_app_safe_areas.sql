-- How much of a full-screen vertical picture each app draws over, as shares of its width and height: its bars at the top, the caption and link at the foot,
-- and the button column at the lower right. Words, logos and the product stay clear of them. Null means the usual margins. Values are in seeds/50_creative.sql.
alter table public.platforms add column if not exists safe_area jsonb;
