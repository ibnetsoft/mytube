-- Preparation only: read-only plans; EXPLAIN does not execute the asset scans.
-- Confirm the pica project and current predicates before running in SQL Editor.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';

EXPLAIN (FORMAT JSON)
SELECT id
FROM public.std_project_assets
WHERE mime_type = 'application/vnd.air.scene-video-generation-flow+json'
  AND asset_type = 'other'
  AND status = 'uploaded'
ORDER BY created_at ASC
LIMIT 20;

EXPLAIN (FORMAT JSON)
SELECT id
FROM public.std_project_assets
WHERE mime_type = 'application/vnd.air.shopping-scene-video-generation-flow+json'
  AND asset_type = 'other'
  AND status = 'uploaded'
  AND (metadata->'input'->'shopping_motion_policy'->>'prepare_from_current_source' = 'true'
       OR metadata->'input'->>'execution_scope' = 'shopping_product/v1')
ORDER BY created_at ASC
LIMIT 20;

COMMIT;
