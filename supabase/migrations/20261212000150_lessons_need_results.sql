-- A lesson needs enough results and a gap that is not just luck. Numbers somebody already set by hand stay as they are.
update public.learning_rules set params = '{"minResults": 10, "clearResults": 30, "sure": 1.28}'::jsonb || params, updated_at = now() where key = 'lessons';
-- The proof of a lesson keeps ads from both sides, each on all its platforms, which needs more rows than before.
update public.learning_rules set params = params || '{"maxEvidence": 60}'::jsonb, updated_at = now() where key = 'lessons' and (params->>'maxEvidence')::int = 24;
