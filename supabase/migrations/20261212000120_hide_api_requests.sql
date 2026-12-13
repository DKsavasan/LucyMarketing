-- The log of requests sent to each platform is for the people who run Lucy. New workspaces see their ads there instead.
alter table public.demo_settings alter column show_api_requests set default false;
