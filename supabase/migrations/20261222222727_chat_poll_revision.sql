BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE public.std_ai_chat_requests
  ADD COLUMN IF NOT EXISTS poll_revision uuid NOT NULL DEFAULT gen_random_uuid();
CREATE SCHEMA IF NOT EXISTS air_internal;
REVOKE ALL ON SCHEMA air_internal FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION air_internal.chat_poll_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  NEW.poll_revision := pg_catalog.gen_random_uuid();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION air_internal.chat_poll_revision() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS chat_poll_revision ON public.std_ai_chat_requests;
CREATE TRIGGER chat_poll_revision BEFORE INSERT OR UPDATE ON public.std_ai_chat_requests
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_poll_revision();
COMMENT ON COLUMN public.std_ai_chat_requests.poll_revision IS
  'Changes on every row write, independently of timestamps; server-side owner-scoped poll cache only.';
COMMIT;
