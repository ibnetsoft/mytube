BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
-- Only the authenticated web server may supply the resolved owner. No JSON
-- project payload or chat result is expanded by these bounded metadata reads.
CREATE FUNCTION public.std_ai_chat_read_head(p_owner text,p_before bigint DEFAULT NULL,p_after bigint DEFAULT NULL,p_include uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE messages jsonb; ids uuid[]; pairing jsonb; worker_ids text[]; history jsonb; active jsonb; actions jsonb; workers jsonb;
BEGIN
 IF p_owner IS NULL OR length(p_owner)<3 OR length(p_owner)>320 OR coalesce(cardinality(p_include),0)>100 OR (p_before IS NOT NULL AND p_after IS NOT NULL) THEN RAISE EXCEPTION 'Invalid chat read'; END IF;
 PERFORM public.std_execution_server_pair(p_owner);
 IF p_after IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.seq),'[]') INTO messages FROM
   (SELECT seq,role,text,request_id,attempt,created_at FROM public.std_ai_chat_messages WHERE owner_email=p_owner AND seq>p_after ORDER BY seq ASC LIMIT 60) m;
 ELSE
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.seq DESC),'[]') INTO messages FROM
   (SELECT seq,role,text,request_id,attempt,created_at FROM public.std_ai_chat_messages WHERE owner_email=p_owner AND (p_before IS NULL OR seq<p_before) ORDER BY seq DESC LIMIT 60) m;
 END IF;
 SELECT coalesce(array_agg(DISTINCT id),'{}') INTO ids FROM
  (SELECT (value->>'request_id')::uuid id FROM jsonb_array_elements(messages) UNION ALL SELECT unnest(p_include)) s WHERE id IS NOT NULL;
 SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]'),coalesce(array_agg(p.worker_id),'{}') INTO pairing,worker_ids FROM
  (SELECT worker_id FROM public.std_ai_chat_worker_owners WHERE owner_email=p_owner AND enabled LIMIT 50) p;
 SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') INTO history FROM
  (SELECT id,poll_revision FROM public.std_ai_chat_requests WHERE owner_email=p_owner AND id=ANY(ids)) r;
 SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') INTO active FROM
  (SELECT id,poll_revision FROM public.std_ai_chat_requests WHERE owner_email=p_owner AND state NOT IN ('completed','failed','interrupted','result_failed','cancelled') LIMIT 1) r;
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC),'[]') INTO actions FROM
  (SELECT id,poll_revision,created_at FROM public.std_ai_chat_requests WHERE owner_email=p_owner AND mode='version' AND parent_request_id=ANY(ids) ORDER BY created_at DESC LIMIT 60) r;
 SELECT coalesce(jsonb_agg(to_jsonb(w)),'[]') INTO workers FROM
  (SELECT id,label,heartbeat_at,status FROM public.std_ai_chat_workers WHERE id=ANY(worker_ids) AND heartbeat_at>clock_timestamp()-interval '90 seconds' AND status<>'stopped' LIMIT 50) w;
 RETURN jsonb_build_object('messages',messages,'ids',ids,'pairing',pairing,'history',history,'active',active,'actions',actions,'workers',workers);
END $$;
REVOKE ALL ON FUNCTION public.std_ai_chat_read_head(text,bigint,bigint,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.std_ai_chat_read_head(text,bigint,bigint,uuid[]) TO service_role;

CREATE FUNCTION public.std_ai_chat_read_links(p_owner text,p_sources uuid[],p_requests uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE projects jsonb; images jsonb;
BEGIN
 IF p_owner IS NULL OR length(p_owner)<3 OR length(p_owner)>320 OR coalesce(cardinality(p_sources),0)>200 OR coalesce(cardinality(p_requests),0)>200 THEN RAISE EXCEPTION 'Invalid chat read'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(l)),'[]') INTO projects FROM
  (SELECT source_request_id,project_id FROM public.std_ai_chat_project_links WHERE owner_email=p_owner AND source_request_id=ANY(p_sources)) l;
 SELECT coalesce(jsonb_agg(to_jsonb(l)),'[]') INTO images FROM
  (SELECT l.request_id,l.attempt,l.project_id,l.scene_number FROM public.std_ai_chat_image_links l
   JOIN public.std_ai_chat_requests r ON r.id=l.request_id AND r.owner_email=p_owner AND r.attempt=l.attempt
   WHERE l.owner_email=p_owner AND l.request_id=ANY(p_requests)) l;
 RETURN jsonb_build_object('projects',projects,'images',images);
END $$;
REVOKE ALL ON FUNCTION public.std_ai_chat_read_links(text,uuid[],uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.std_ai_chat_read_links(text,uuid[],uuid[]) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
