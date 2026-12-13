-- Which model does each task. Changing a model, its settings or its price is an edit here, never in code.
-- Prices are US dollars. unit 'tokens': per million tokens. unit 'image': output = each image made, input = each image sent in.
-- fallback_params carries the fallback model's own settings plus its price under "price".
-- params.cacheWritePrice: what writing a million tokens to the prompt cache costs. Anthropic charges 1.25 times the input price for a cache that lasts five minutes, the kind src/llm.ts asks for.
-- params.input on fal rows maps our neutral names to the model's fields; the shape is described above those rows.

-- Text and vision tasks
with models (name, model_id, price) as (values
  ('strong', 'claude-opus-5-5', '{"unit": "tokens", "input": 4, "output": 20, "cachedInput": 0.2}'::jsonb),
  ('middle', 'claude-sonnet-5-5', '{"unit": "tokens", "input": 2, "output": 10, "cachedInput": 0.1}'::jsonb),
  ('small', 'claude-haiku-5-5', '{"unit": "tokens", "input": 0.1, "output": 0.5, "note": "Prompts up to 100K tokens. Longer prompts cost 0.5 in and 2.5 out."}'::jsonb)
), settings (name, params) as (
  select name, jsonb_build_object('cacheWritePrice', trim_scale((price ->> 'input')::numeric * 1.25)) from models
), tasks (task, model, effort) as (values
  ('brand_card', 'strong', 'low'),
  ('positioning', 'strong', 'low'),
  ('design_profile', 'strong', 'low'),
  ('market_map', 'strong', 'medium'),
  ('personas', 'strong', 'medium'),
  ('campaign_plan', 'strong', 'low'),
  ('concepts', 'strong', 'medium'),
  ('visual_spec', 'strong', 'low'),
  ('copy', 'strong', 'low'),
  ('video_script', 'strong', 'low'),
  ('critic', 'strong', 'low'),
  ('ad_edit', 'strong', 'low'),
  ('insight_text', 'strong', 'low'),
  ('lessons', 'strong', 'high'),
  ('digest', 'strong', 'medium'),
  ('chat', 'strong', 'low'),
  ('page_sort', 'small', 'low'),
  ('offer_extract', 'small', 'low'),
  ('facts_extract', 'small', 'low'),
  ('competitor_find', 'small', 'low'),
  ('competitor_card', 'small', 'low'),
  ('buyer_voice', 'small', 'low'),
  ('critic_fast', 'small', 'low'),
  ('trait_tag', 'small', 'low'),
  ('generic_baseline', 'small', 'low'),
  ('twin_profile', 'small', 'low'),
  ('twin_answer', 'small', 'low'),
  ('study_summary', 'small', 'low')
)
insert into public.model_registry (task, provider, model_id, params, price, fallback_provider, fallback_model_id, fallback_params, enabled, checked_at)
select t.task, 'anthropic', m.model_id, jsonb_build_object('effort', t.effort) || ms.params, m.price,
       'anthropic', f.model_id, jsonb_build_object('effort', t.effort, 'price', f.price) || fs.params, true, date '2026-12-12'
from tasks t join models m on m.name = t.model join settings ms on ms.name = t.model
  join models f on f.name = 'middle' join settings fs on fs.name = 'middle'
on conflict (task) do update set provider = excluded.provider, model_id = excluded.model_id, params = excluded.params, price = excluded.price,
  fallback_provider = excluded.fallback_provider, fallback_model_id = excluded.fallback_model_id, fallback_params = excluded.fallback_params,
  enabled = excluded.enabled, checked_at = excluded.checked_at, updated_at = now();

-- Embeddings run inside the memory service, at no cost per call
insert into public.model_registry (task, provider, model_id, params, price, enabled, checked_at) values
  ('embedding', 'memory', 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', '{"dimensions": 384}', '{"unit": "call", "input": 0, "output": 0, "note": "Runs in the memory service"}', true, '2026-12-12')
on conflict (task) do update set provider = excluded.provider, model_id = excluded.model_id, params = excluded.params, price = excluded.price, enabled = excluded.enabled, checked_at = excluded.checked_at, updated_at = now();

-- Images, video, voice and music on fal. Schemas and prices read from each model's page and OpenAPI file on 2026-12-12.
-- params.input:
--   required  neutral names the model cannot run without
--   fields    neutral name -> { name, format, maxLength?, maxItems?, min?, max?, allowed?, map?, default?, options? }
--             format: string | list | first (first list item as one string) | integer | integer_string ("5") | seconds_suffix ("8s") | milliseconds
--             allowed: send the nearest allowed value that is not shorter. map: neutral value -> the model's own value.
--             default: send this when the caller gives nothing.
--   defaults  sent on every call, in the model's own names and values
-- A neutral name with no entry in fields is not supported by that model and is left out of the request.
insert into public.model_registry (task, provider, model_id, params, price, fallback_provider, fallback_model_id, fallback_params, enabled, checked_at) values
('image_final', 'fal', 'fal-ai/nano-banana-pro/edit',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 50000},
      "imageUrls": {"name": "image_urls", "format": "list", "maxItems": 14},
      "aspect": {"name": "aspect_ratio", "format": "string", "map": {"9:16": "9:16", "4:5": "4:5", "1:1": "1:1", "16:9": "16:9", "1.91:1": "16:9"}, "default": "1:1"},
      "seed": {"name": "seed", "format": "integer"}
    },
    "defaults": {"resolution": "2K", "num_images": 1, "output_format": "png"}
  }}',
 '{"unit": "image", "output": 0.15, "note": "Same price at 1K and 2K; 4K costs double"}',
 'fal', 'bytedance/seedream/v5.5/edit',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string"},
      "imageUrls": {"name": "image_urls", "format": "list", "maxItems": 10},
      "aspect": {"name": "image_size", "format": "string", "map": {"9:16": {"width": 1080, "height": 1920}, "4:5": {"width": 1080, "height": 1350}, "1:1": {"width": 1080, "height": 1080}, "16:9": {"width": 1920, "height": 1080}, "1.91:1": {"width": 1920, "height": 1080}}, "default": "1:1"}
    },
    "defaults": {"num_images": 1, "output_format": "png", "watermark": false, "background": "opaque"}
  },
  "price": {"unit": "image", "input": 0.012, "output": 0.03, "note": "0.03 up to 2.6 million pixels, plus 0.012 for each image sent in"}}',
 true, '2026-12-12'),

('image_draft', 'fal', 'bytedance/seedream/v5.5/edit',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string"},
      "imageUrls": {"name": "image_urls", "format": "list", "maxItems": 10},
      "aspect": {"name": "image_size", "format": "string", "map": {"9:16": {"width": 1080, "height": 1920}, "4:5": {"width": 1080, "height": 1350}, "1:1": {"width": 1080, "height": 1080}, "16:9": {"width": 1920, "height": 1080}, "1.91:1": {"width": 1920, "height": 1080}}, "default": "1:1"}
    },
    "defaults": {"num_images": 1, "output_format": "png", "watermark": false, "background": "opaque"}
  }}',
 '{"unit": "image", "input": 0.012, "output": 0.03, "note": "0.03 up to 2.6 million pixels, plus 0.012 for each image sent in"}',
 'fal', 'fal-ai/flux-2-pro/edit',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string"},
      "imageUrls": {"name": "image_urls", "format": "list", "maxItems": 9},
      "aspect": {"name": "image_size", "format": "string", "map": {"9:16": {"width": 1088, "height": 1920}, "4:5": {"width": 1088, "height": 1360}, "1:1": {"width": 1088, "height": 1088}, "16:9": {"width": 1920, "height": 1088}, "1.91:1": {"width": 1920, "height": 1088}}, "default": "1:1"},
      "seed": {"name": "seed", "format": "integer"}
    },
    "defaults": {"output_format": "png"}
  },
  "price": {"unit": "image", "input": 0.015, "output": 0.045, "note": "0.03 for the first megapixel of output, then 0.015 for each extra megapixel in or out, rounded up"}}',
 true, '2026-12-12'),

('image_scene', 'fal', 'blackforestlabs/flux-3.1/text-to-image',
 '{"input": {
    "required": ["prompt"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string"},
      "aspect": {"name": "aspect_ratio", "format": "string", "map": {"9:16": "9:16", "4:5": "4:5", "1:1": "1:1", "16:9": "16:9", "1.91:1": "16:9"}, "default": "1:1"}
    },
    "defaults": {"resolution": "2k", "output_format": "png", "enable_prompt_expansion": false}
  }}',
 '{"unit": "image", "output": 0.06, "note": "0.03 at 1k, 0.06 at 2k, 0.28 at 4k"}',
 'fal', 'fal-ai/nano-banana-pro',
 '{"input": {
    "required": ["prompt"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 50000},
      "aspect": {"name": "aspect_ratio", "format": "string", "map": {"9:16": "9:16", "4:5": "4:5", "1:1": "1:1", "16:9": "16:9", "1.91:1": "16:9"}, "default": "1:1"},
      "seed": {"name": "seed", "format": "integer"}
    },
    "defaults": {"resolution": "2K", "num_images": 1, "output_format": "png"}
  },
  "price": {"unit": "image", "output": 0.15, "note": "Price taken from the edit version of this model"}}',
 true, '2026-12-12'),

('video_standard', 'fal', 'fal-ai/kling-video/v3/standard/image-to-video',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 2500},
      "imageUrls": {"name": "start_image_url", "format": "first"},
      "endImageUrl": {"name": "end_image_url", "format": "string"},
      "durationSeconds": {"name": "duration", "format": "integer_string", "allowed": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], "default": 5},
      "negativePrompt": {"name": "negative_prompt", "format": "string", "maxLength": 2500}
    },
    "defaults": {"generate_audio": false}
  }}',
 '{"unit": "second", "output": 0.084, "note": "Without sound. With sound 0.126. The video keeps the shape of the first image."}',
 'fal', 'fal-ai/veo3.1/fast/image-to-video',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 20000},
      "imageUrls": {"name": "image_url", "format": "first"},
      "aspect": {"name": "aspect_ratio", "format": "string", "map": {"9:16": "9:16", "4:5": "9:16", "1:1": "9:16", "16:9": "16:9", "1.91:1": "16:9"}, "default": "9:16"},
      "durationSeconds": {"name": "duration", "format": "seconds_suffix", "allowed": [4, 6, 8], "default": 6},
      "negativePrompt": {"name": "negative_prompt", "format": "string"},
      "seed": {"name": "seed", "format": "integer"}
    },
    "defaults": {"generate_audio": false, "resolution": "1080p"}
  },
  "price": {"unit": "second", "output": 0.1, "note": "Without sound at 720p or 1080p. With sound 0.15."}}',
 true, '2026-12-12'),

('video_premium', 'fal', 'fal-ai/veo3.1/image-to-video',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 20000},
      "imageUrls": {"name": "image_url", "format": "first"},
      "aspect": {"name": "aspect_ratio", "format": "string", "map": {"9:16": "9:16", "4:5": "9:16", "1:1": "9:16", "16:9": "16:9", "1.91:1": "16:9"}, "default": "9:16"},
      "durationSeconds": {"name": "duration", "format": "seconds_suffix", "allowed": [4, 6, 8], "default": 6},
      "negativePrompt": {"name": "negative_prompt", "format": "string"},
      "seed": {"name": "seed", "format": "integer"}
    },
    "defaults": {"generate_audio": false, "resolution": "1080p"}
  }}',
 '{"unit": "second", "output": 0.2, "note": "Without sound at 720p or 1080p. With sound 0.40. At 4k 0.40 without and 0.60 with sound."}',
 'fal', 'fal-ai/kling-video/v3/standard/image-to-video',
 '{"input": {
    "required": ["prompt", "imageUrls"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 2500},
      "imageUrls": {"name": "start_image_url", "format": "first"},
      "endImageUrl": {"name": "end_image_url", "format": "string"},
      "durationSeconds": {"name": "duration", "format": "integer_string", "allowed": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], "default": 5},
      "negativePrompt": {"name": "negative_prompt", "format": "string", "maxLength": 2500}
    },
    "defaults": {"generate_audio": false}
  },
  "price": {"unit": "second", "output": 0.084, "note": "Without sound"}}',
 true, '2026-12-12'),

('voiceover', 'fal', 'fal-ai/elevenlabs/tts/eleven-v3',
 '{"input": {
    "required": ["text"],
    "fields": {
      "text": {"name": "text", "format": "string", "maxLength": 5000},
      "voice": {"name": "voice", "format": "string", "default": "Sarah",
        "allowed": ["Rachel", "Aria", "Roger", "Sarah", "Laura", "Charlie", "George", "Callum", "River", "Liam", "Charlotte", "Alice", "Matilda", "Will", "Jessica", "Eric", "Chris", "Brian", "Daniel", "Lily", "Bill"],
        "options": [
          {"value": "Sarah", "label": "Young woman, warm and reassuring"},
          {"value": "Laura", "label": "Young woman, sunny and quirky"},
          {"value": "Jessica", "label": "Young woman, expressive and chatty"},
          {"value": "Alice", "label": "Woman, clear and friendly, British"},
          {"value": "Liam", "label": "Young man, energetic and warm"},
          {"value": "Charlie", "label": "Young man, confident, Australian"},
          {"value": "Eric", "label": "Man in his 40s, smooth"},
          {"value": "Roger", "label": "Man, easy-going and casual"},
          {"value": "Brian", "label": "Middle-aged man, deep"},
          {"value": "Bill", "label": "Older man, trustworthy"},
          {"value": "River", "label": "Neutral and relaxed"}
        ]},
      "language": {"name": "language_code", "format": "string"}
    },
    "defaults": {"timestamps": true, "output_format": "mp3_44100_128"}
  }}',
 '{"unit": "thousand_chars", "output": 0.1}',
 'fal', 'fal-ai/elevenlabs/tts/multilingual-v2',
 '{"input": {
    "required": ["text"],
    "fields": {
      "text": {"name": "text", "format": "string"},
      "voice": {"name": "voice", "format": "string", "default": "Sarah"},
      "language": {"name": "language_code", "format": "string"}
    },
    "defaults": {"timestamps": true}
  },
  "price": {"unit": "thousand_chars", "output": 0.1}}',
 true, '2026-12-12'),

('music', 'fal', 'sonilo/v1.1/text-to-music',
 '{"input": {
    "required": ["prompt"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 2000},
      "durationSeconds": {"name": "duration", "format": "integer", "min": 10, "max": 600, "default": 15}
    },
    "defaults": {"num_samples": 1}
  }}',
 '{"unit": "second", "output": 0.0025, "note": "At least 10 seconds are charged. A short film costs about 0.03, against 0.60 for a started minute elsewhere"}',
 'fal', 'fal-ai/elevenlabs/music',
 '{"input": {
    "required": ["prompt"],
    "fields": {
      "prompt": {"name": "prompt", "format": "string", "maxLength": 4100},
      "durationSeconds": {"name": "music_length_ms", "format": "milliseconds", "min": 3, "max": 600, "default": 15}
    },
    "defaults": {"force_instrumental": true, "output_format": "mp3_44100_128"}
  },
  "price": {"unit": "minute", "output": 0.6, "note": "Rounded up to the next whole minute"}}',
 true, '2026-12-12'),

('background_remove', 'fal', 'fal-ai/bria/background/remove',
 '{"input": {
    "required": ["imageUrls"],
    "fields": {"imageUrls": {"name": "image_url", "format": "first"}},
    "defaults": {}
  }}',
 '{"unit": "image", "output": 0.018, "note": "Sending a prompt as well raises it to 0.03"}',
 'fal', 'fal-ai/birefnet/v2',
 '{"input": {
    "required": ["imageUrls"],
    "fields": {"imageUrls": {"name": "image_url", "format": "first"}},
    "defaults": {"output_format": "png", "refine_foreground": true}
  },
  "price": {"unit": "image", "output": 0, "note": "Listed at 0 per compute second"}}',
 true, '2026-12-12'),

('upscale', 'fal', 'fal-ai/seedvr/upscale/image',
 '{"input": {
    "required": ["imageUrls"],
    "fields": {"imageUrls": {"name": "image_url", "format": "first"}, "seed": {"name": "seed", "format": "integer"}},
    "defaults": {"upscale_mode": "factor", "upscale_factor": 2, "output_format": "png"}
  }}',
 '{"unit": "image", "output": 0.009, "note": "0.001 per megapixel. 0.009 covers a 1080 by 1920 image doubled in size."}',
 null, null, null, true, '2026-12-12')
on conflict (task) do update set provider = excluded.provider, model_id = excluded.model_id, params = excluded.params, price = excluded.price,
  fallback_provider = excluded.fallback_provider, fallback_model_id = excluded.fallback_model_id, fallback_params = excluded.fallback_params,
  enabled = excluded.enabled, checked_at = excluded.checked_at, updated_at = now();
