-- AIR-MOTION-PILOT-RELEASE-001: server-only control tables.
-- Prepared locally; requires explicit CTO/user approval before any operating apply.
-- Existing web/Worker APIs use service_role; no membership/token/PRO policy change.
-- Snapshot live ACLs/policies first. Do not roll back by reopening client access.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.global_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_render_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.global_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.remote_render_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.global_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.remote_render_queue TO service_role;
DROP POLICY IF EXISTS motion_pilot_control_service_all ON public.global_settings;
CREATE POLICY motion_pilot_control_service_all ON public.global_settings
    FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS motion_pilot_queue_service_all ON public.remote_render_queue;
CREATE POLICY motion_pilot_queue_service_all ON public.remote_render_queue
    FOR ALL TO service_role USING (true) WITH CHECK (true);
-- Existing Supabase default ACLs may grant named browser roles directly,
-- so revoking PUBLIC alone is insufficient. Preserve only server execution.
DO $guard$
DECLARE signature TEXT; routine REGPROCEDURE;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.claim_worker_render_job(text,text,text[],text,integer)',
    'public.claim_worker_render_job(text,text,text[],text,integer,integer)',
    'public.renew_worker_render_job_lease(uuid,uuid,text,integer)',
    'public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text)',
    'public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text)'
  ] LOOP
    routine := to_regprocedure(signature);
    IF routine IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',routine);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',routine);
    END IF;
  END LOOP;
END
$guard$;
COMMIT;
