-- Repair script handoff without granting access to auth.users or changing project rows.
-- Preserve the deployed function, its version checks, locks, ownership checks and ACL.
BEGIN;
SET LOCAL statement_timeout = '5s';
DO $migration$
DECLARE
  target regprocedure := 'public.std_script_worker_deliver(text,bigint,jsonb,jsonb)'::regprocedure;
  definition text;
  old_lookup text := 'select id into owner_id from auth.users where lower(email)=''supapitmusic@gmail.com'';';
  new_lookup text := 'select id into owner_id from public.profiles where lower(email)=''supapitmusic@gmail.com'';';
BEGIN
  IF (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid=target::oid) THEN
    RAISE EXCEPTION 'Unexpected definer function; refusing automatic replacement';
  END IF;
  definition := pg_catalog.pg_get_functiondef(target::oid);
  IF pg_catalog.strpos(definition, old_lookup) = 0 THEN
    IF pg_catalog.strpos(definition, new_lookup) > 0 THEN
      RAISE NOTICE 'Profile owner lookup is already applied';
      RETURN;
    END IF;
    RAISE EXCEPTION 'Owner lookup changed; inspect current definition before migrating';
  END IF;
  IF pg_catalog.strpos(pg_catalog.substr(definition, pg_catalog.strpos(definition, old_lookup)+length(old_lookup)), old_lookup) > 0 THEN
    RAISE EXCEPTION 'Ambiguous owner lookup; refusing replacement';
  END IF;
  EXECUTE pg_catalog.replace(definition, old_lookup, new_lookup);
END
$migration$;
COMMIT;
