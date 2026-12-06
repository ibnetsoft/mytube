-- Initialize only newly inserted manual Shorts projects. Existing projects,
-- approved recordings, ownership checks, locks and function ACL stay intact.
BEGIN;
SET LOCAL statement_timeout = '5s';
DO $migration$
DECLARE
  target regprocedure := 'public.std_script_worker_deliver(text,bigint,jsonb,jsonb)'::regprocedure;
  definition text;
  old_fragment text := '''source_script_job_id'',p_job_id,''render_settings'',''{}''::jsonb)';
  new_fragment text := $replacement$'source_script_job_id',p_job_id,'render_settings',case when base_structure->>'manual_workflow_contract'='script_manual_workflow/v1' and base_structure#>>'{render_settings,output_format,mode}'='shorts' and base_structure#>>'{render_settings,output_format,aspect_ratio}'='9:16' then coalesce(base_structure->'render_settings','{}'::jsonb) else '{}'::jsonb end)$replacement$;
BEGIN
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid=target::oid) THEN
    RAISE EXCEPTION 'Unexpected definer function; refusing replacement';
  END IF;
  definition := pg_catalog.pg_get_functiondef(target::oid);
  IF pg_catalog.strpos(definition, new_fragment)>0 THEN RETURN; END IF;
  IF pg_catalog.strpos(definition, old_fragment)=0
    OR pg_catalog.strpos(pg_catalog.substr(definition,pg_catalog.strpos(definition,old_fragment)+length(old_fragment)),old_fragment)>0 THEN
    RAISE EXCEPTION 'Initial project settings changed; inspect function before migrating';
  END IF;
  EXECUTE pg_catalog.replace(definition,old_fragment,new_fragment);
END
$migration$;
COMMIT;
