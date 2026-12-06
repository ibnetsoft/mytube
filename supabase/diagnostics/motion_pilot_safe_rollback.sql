-- Prepared only: explicit operator/CTO approval is required before execution.
-- Safe feature rollback: disable Native admission without erasing cohort scope,
-- data, jobs, receipts or the server-only ACL/RLS hardening migration.
-- Do NOT roll back by granting queue/settings/RPC access to browser roles.
-- Web environment master OFF is a separate approved deployment operation.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '5s';
WITH setting AS MATERIALIZED (
    SELECT key, value::jsonb AS policy
    FROM public.global_settings
    WHERE key = 'air_motion_pilot'
)
UPDATE public.global_settings AS target
SET value = jsonb_set(setting.policy, '{enabled}', 'false'::jsonb, false)::text
FROM setting
WHERE target.key = setting.key
  AND setting.policy->>'contract' = 'air_motion_pilot/v1'
  AND jsonb_typeof(setting.policy->'enabled') = 'boolean';
COMMIT;
-- An invalid/missing policy already denies Native; malformed JSON aborts this
-- transaction and requires a bounded read-only diagnosis, never a default ON.
-- Then cancel exact-owned active jobs through the existing owner API and let
-- Workers acknowledge failure/clean partial output. No manual lease rewrites.
-- Re-run motion_pilot_control_acl_preflight.sql to confirm privileges remain
-- restricted. Restoring a web/Worker version must keep Native OFF and must not
-- restore exposed key files, browser grants, or unverified output registration.
