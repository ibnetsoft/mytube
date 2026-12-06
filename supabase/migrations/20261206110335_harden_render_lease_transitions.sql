-- AIR-MOTION-SECURITY-CLEARANCE-001. Prepared locally; no operating apply.
-- Prerequisites: existing AIR-0227D tables/RLS and AIR-0235 claim RPC; apply the
-- server-only control-table/RPC ACL migration before this function-only repair.
-- Existing signatures/events/queue/Worker contracts are preserved.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';
DO $prerequisite$
BEGIN
 IF to_regclass('public.worker_job_events') IS NULL OR to_regclass('public.worker_idempotency_keys') IS NULL THEN
  RAISE EXCEPTION 'Existing Worker protocol tables are required';
 END IF;
END
$prerequisite$;

CREATE OR REPLACE FUNCTION public.renew_worker_render_job_lease(
    p_job_id UUID,
    p_lease_id UUID,
    p_worker_instance_id TEXT,
    p_lease_ttl_seconds INTEGER DEFAULT 300
) RETURNS SETOF public.remote_render_queue AS $$
BEGIN
    UPDATE public.remote_render_queue
    SET lease_expires_at = NOW() + make_interval(secs => p_lease_ttl_seconds),
        heartbeat_at = NOW(),
        updated_at = NOW()
    WHERE id = p_job_id
      AND lease_id = p_lease_id
      AND worker_instance_id = p_worker_instance_id
      AND status = 'rendering'
      AND lease_expires_at > NOW();

    IF FOUND THEN
        INSERT INTO public.worker_job_events (job_id, worker_instance_id, event_type, lease_id)
        VALUES (p_job_id, p_worker_instance_id, 'renew_lease', p_lease_id);
    END IF;

    RETURN QUERY SELECT * FROM public.remote_render_queue
    WHERE id = p_job_id AND lease_id = p_lease_id
      AND worker_instance_id = p_worker_instance_id
      AND status = 'rendering' AND lease_expires_at > NOW();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

CREATE OR REPLACE FUNCTION public.report_worker_render_job_progress(
    p_job_id UUID,
    p_lease_id UUID,
    p_worker_instance_id TEXT,
    p_worker_status TEXT,
    p_progress INTEGER,
    p_message TEXT
) RETURNS SETOF public.remote_render_queue AS $$
DECLARE
    v_from_status TEXT;
BEGIN
    SELECT worker_status INTO v_from_status FROM public.remote_render_queue
    WHERE id = p_job_id AND lease_id = p_lease_id AND worker_instance_id = p_worker_instance_id
      AND status = 'rendering' AND lease_expires_at > NOW()
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    -- Server-owned state transition table (docs/AIR_WORKER_CENTRAL_API.md).
    IF NOT (
        (v_from_status = 'CLAIMED' AND p_worker_status IN ('PREPARING', 'CLAIMED'))
        OR (v_from_status = 'PREPARING' AND p_worker_status IN ('RENDERING', 'PREPARING'))
        OR (v_from_status = 'RENDERING' AND p_worker_status IN ('UPLOADING', 'RENDERING'))
        OR (v_from_status = p_worker_status)
    ) THEN
        INSERT INTO public.worker_job_events (job_id, worker_instance_id, event_type, from_status, to_status, lease_id, detail)
        VALUES (p_job_id, p_worker_instance_id, 'reject_invalid_transition', v_from_status, p_worker_status, p_lease_id, jsonb_build_object('endpoint', 'progress'));
        RETURN; -- empty result set signals 409 to the route handler
    END IF;

    UPDATE public.remote_render_queue
    SET worker_status = p_worker_status,
        progress = p_progress,
        message = p_message,
        heartbeat_at = NOW(),
        updated_at = NOW()
    WHERE id = p_job_id AND lease_id = p_lease_id AND worker_instance_id = p_worker_instance_id;

    IF p_worker_status IS DISTINCT FROM v_from_status THEN
        INSERT INTO public.worker_job_events (job_id, worker_instance_id, event_type, from_status, to_status, lease_id)
        VALUES (p_job_id, p_worker_instance_id, 'progress', v_from_status, p_worker_status, p_lease_id);
    END IF;

    RETURN QUERY SELECT * FROM public.remote_render_queue WHERE id = p_job_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

CREATE OR REPLACE FUNCTION public.report_worker_render_job_outcome(
    p_job_id UUID,
    p_lease_id UUID,
    p_worker_instance_id TEXT,
    p_worker_id TEXT,
    p_success BOOLEAN,
    p_idempotency_key TEXT,
    p_request_hash TEXT,
    p_result_reference TEXT,
    p_error_code TEXT,
    p_error_message TEXT
) RETURNS JSON AS $$
DECLARE
    v_from_status TEXT;
    v_current_status TEXT;
    v_current_lease UUID;
    v_current_worker TEXT;
    v_current_instance TEXT;
    v_current_expiry TIMESTAMPTZ;
    v_existing_hash TEXT;
    v_existing_response JSON;
    v_to_status TEXT := CASE WHEN p_success THEN 'COMPLETED' ELSE 'FAILED' END;
    v_response JSON;
BEGIN
    -- Lock before idempotency lookup: concurrent duplicate completion must
    -- serialize, and a foreign Worker must never replay another lease's reply.
    SELECT status, worker_status, lease_id, worker_id, worker_instance_id, lease_expires_at
    INTO v_current_status, v_from_status, v_current_lease, v_current_worker, v_current_instance, v_current_expiry
    FROM public.remote_render_queue WHERE id = p_job_id FOR UPDATE;
    IF NOT FOUND OR v_current_lease IS DISTINCT FROM p_lease_id
       OR v_current_worker IS DISTINCT FROM p_worker_id
       OR v_current_instance IS DISTINCT FROM p_worker_instance_id THEN
        IF v_current_status IS NOT NULL THEN
            INSERT INTO public.worker_job_events (job_id, worker_id, worker_instance_id, event_type, lease_id, detail)
            VALUES (p_job_id, p_worker_id, p_worker_instance_id, 'reject_stale_lease', p_lease_id,
                    jsonb_build_object('reason', 'lease ownership mismatch'));
        END IF;
        RETURN json_build_object('outcome', 'stale_lease', 'http_status', 409, 'detail', 'lease ownership mismatch');
    END IF;

    SELECT request_hash, response_snapshot INTO v_existing_hash, v_existing_response
    FROM public.worker_idempotency_keys
    WHERE job_id = p_job_id AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
        IF v_existing_hash = p_request_hash THEN
            INSERT INTO public.worker_job_events (job_id, worker_id, worker_instance_id, event_type, lease_id, detail)
            VALUES (p_job_id, p_worker_id, p_worker_instance_id, 'idempotent_replay', p_lease_id, jsonb_build_object('idempotency_key', p_idempotency_key));
            RETURN v_existing_response;
        ELSE
            INSERT INTO public.worker_job_events (job_id, worker_id, worker_instance_id, event_type, lease_id, detail)
            VALUES (p_job_id, p_worker_id, p_worker_instance_id, 'idempotent_conflict', p_lease_id, jsonb_build_object('idempotency_key', p_idempotency_key));
            RETURN json_build_object('outcome', 'conflict', 'http_status', 409, 'detail', 'idempotency key reused with a different payload');
        END IF;
    END IF;

    IF v_current_status IS DISTINCT FROM 'rendering' OR v_current_expiry IS NULL OR v_current_expiry <= NOW() THEN
        INSERT INTO public.worker_job_events (job_id, worker_id, worker_instance_id, event_type, lease_id, detail)
        VALUES (p_job_id, p_worker_id, p_worker_instance_id, 'reject_stale_lease', p_lease_id, jsonb_build_object('current_status', v_current_status, 'current_lease', v_current_lease));
        RETURN json_build_object('outcome', 'stale_lease', 'http_status', 409, 'detail', 'job is not in leased state', 'current_status', v_current_status);
    END IF;

    UPDATE public.remote_render_queue
    SET status = CASE WHEN p_success THEN 'completed' ELSE 'failed' END,
        worker_status = v_to_status,
        result_reference = COALESCE(p_result_reference, result_reference),
        result_file_id = COALESCE(p_result_reference, result_file_id),
        error_code = p_error_code,
        error_message = COALESCE(p_error_message, error_message),
        completed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_job_id;

    INSERT INTO public.worker_job_events (job_id, worker_id, worker_instance_id, event_type, from_status, to_status, lease_id, detail)
    VALUES (p_job_id, p_worker_id, p_worker_instance_id, CASE WHEN p_success THEN 'complete' ELSE 'fail' END, v_from_status, v_to_status, p_lease_id,
            jsonb_build_object('result_reference', p_result_reference, 'error_code', p_error_code));

    v_response := json_build_object('outcome', 'ok', 'http_status', 200, 'job_id', p_job_id, 'status', v_to_status, 'idempotent_replay', false);

    INSERT INTO public.worker_idempotency_keys (job_id, idempotency_key, request_hash, response_snapshot)
    VALUES (p_job_id, p_idempotency_key, p_request_hash, v_response);

    RETURN v_response;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';
REVOKE ALL ON FUNCTION public.renew_worker_render_job_lease(uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.renew_worker_render_job_lease(uuid,uuid,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text) TO service_role;
COMMIT;
