BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
-- Keep the existing public-client role and its DB privileges unchanged. The
-- broker JWT has no user subject/email and only adds this private topic grant.
CREATE POLICY air_chat_private_receive ON realtime.messages FOR SELECT TO anon
USING (
  extension='broadcast'
  AND (current_setting('request.jwt.claims',true)::jsonb->>'purpose')='air_chat_realtime/v1'
  AND (current_setting('request.jwt.claims',true)::jsonb->>'chat_topic')=(SELECT realtime.topic())
  AND (SELECT realtime.topic()) LIKE 'air-chat:v1:%'
);

CREATE OR REPLACE FUNCTION air_internal.chat_topic(owner_email text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
  SELECT 'air-chat:v1:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(owner_email),'UTF8')),'hex');
$$;
REVOKE ALL ON FUNCTION air_internal.chat_topic(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION air_internal.chat_broadcast_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner text; request_id uuid; hint jsonb;
BEGIN
  IF TG_OP='DELETE' THEN owner:=OLD.owner_email; ELSE owner:=NEW.owner_email; END IF;
  IF TG_TABLE_NAME='std_ai_chat_requests' THEN
    IF TG_OP='DELETE' THEN request_id:=OLD.id; ELSE request_id:=NEW.id; END IF;
  ELSIF TG_TABLE_NAME='std_ai_chat_project_links' THEN
    IF TG_OP='DELETE' THEN request_id:=OLD.source_request_id; ELSE request_id:=NEW.source_request_id; END IF;
  ELSIF TG_TABLE_NAME NOT IN ('std_ai_chat_worker_owners','std_ai_chat_production_runs') THEN
    IF TG_OP='DELETE' THEN request_id:=OLD.request_id; ELSE request_id:=NEW.request_id; END IF;
  END IF;
  hint:=pg_catalog.jsonb_build_object('kind','changed','request_id',request_id);
  -- Hints carry no script, message text, context, result, lease or credentials.
  PERFORM realtime.send(hint,'chat-change',air_internal.chat_topic(owner),true);
  IF TG_OP='UPDATE' AND OLD.owner_email IS DISTINCT FROM NEW.owner_email THEN
    PERFORM realtime.send(pg_catalog.jsonb_build_object('kind','changed'),'chat-change',air_internal.chat_topic(OLD.owner_email),true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION air_internal.chat_broadcast_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER air_chat_broadcast_request_insert_delete AFTER INSERT OR DELETE ON public.std_ai_chat_requests
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
-- Lease renewals alone do not generate chat invalidations or read large JSON.
CREATE TRIGGER air_chat_broadcast_request_update AFTER UPDATE OF state,progress,context,receipt,attempt,mode,reply_locale,parent_request_id,cancel_requested ON public.std_ai_chat_requests
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
CREATE TRIGGER air_chat_broadcast_message AFTER INSERT OR UPDATE OR DELETE ON public.std_ai_chat_messages
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
CREATE TRIGGER air_chat_broadcast_project AFTER INSERT OR UPDATE OR DELETE ON public.std_ai_chat_project_links
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
CREATE TRIGGER air_chat_broadcast_image AFTER INSERT OR UPDATE OR DELETE ON public.std_ai_chat_image_links
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
CREATE TRIGGER air_chat_broadcast_pairing AFTER INSERT OR UPDATE OR DELETE ON public.std_ai_chat_worker_owners
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();
CREATE TRIGGER air_chat_broadcast_production AFTER INSERT OR UPDATE OR DELETE ON public.std_ai_chat_production_runs
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_change();

CREATE OR REPLACE FUNCTION air_internal.chat_broadcast_worker() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner text;
BEGIN
  FOR owner IN SELECT owner_email FROM public.std_ai_chat_worker_owners WHERE worker_id=NEW.id AND enabled LOOP
    PERFORM realtime.send(pg_catalog.jsonb_build_object('kind','worker','id',NEW.id,'status',NEW.status,'heartbeat_at',NEW.heartbeat_at),
      'chat-change',air_internal.chat_topic(owner),true);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION air_internal.chat_broadcast_worker() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER air_chat_broadcast_worker AFTER INSERT OR UPDATE OF heartbeat_at,status ON public.std_ai_chat_workers
FOR EACH ROW EXECUTE FUNCTION air_internal.chat_broadcast_worker();
COMMIT;
