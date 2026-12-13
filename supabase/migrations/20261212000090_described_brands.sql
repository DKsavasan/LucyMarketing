-- Someone without a website tells us about their work instead. Their own words are kept here: {"name", "offer", "at"}.
-- brands.url then holds the link people should go to, such as a shop, a booking page or a profile. It is never read.
-- Null for a brand that was read from a website.
alter table public.brands add column if not exists described jsonb check (described is null or jsonb_typeof(described) = 'object');
comment on column public.brands.described is 'What the owner told us when there is no website: {name, offer, at}. Null when the brand was read from its website';
