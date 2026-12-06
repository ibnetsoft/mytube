-- Read-only operator preflight. Do not include settings values or project payloads.
-- Run only after permission to inspect the target environment; save its identity
-- separately without copying secrets. No migration is applied by this script.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT current_database() AS database_name, current_user AS inspected_as;
SELECT n.nspname AS schema_name, c.relname, c.relrowsecurity,
       c.relforcerowsecurity, c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('global_settings', 'remote_render_queue');
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('global_settings', 'remote_render_queue');
SELECT r.role_name, t.table_name,
       has_table_privilege(r.role_name, t.table_name, 'SELECT') AS can_select,
       has_table_privilege(r.role_name, t.table_name, 'INSERT') AS can_insert,
       has_table_privilege(r.role_name, t.table_name, 'UPDATE') AS can_update,
       has_table_privilege(r.role_name, t.table_name, 'DELETE') AS can_delete
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) r(role_name)
CROSS JOIN (VALUES ('public.global_settings'), ('public.remote_render_queue')) t(table_name);
SELECT p.oid::regprocedure::text AS routine, p.prosecdef AS security_definer,
       p.proacl,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
    'claim_worker_render_job', 'renew_worker_render_job_lease',
    'report_worker_render_job_progress', 'report_worker_render_job_outcome'
);
ROLLBACK;
