-- Successful slices are checkpoints, not failed retry attempts.
create or replace function public.finish_std_speech_timing(p_id uuid,p_token uuid,p_result jsonb,p_error text default null,p_complete boolean default true) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.std_speech_timing_reviews; s jsonb;
begin
 select * into j from public.std_speech_timing_reviews where id=p_id for update;
 if not found or j.state<>'processing' or j.lease_token is distinct from p_token or j.lease_until<now() then return false; end if;
 perform 1 from public.std_projects where id=j.project_id for share;
 s:=public.std_speech_timing_source(j.project_id);
 if s is null or public.std_speech_timing_hash(s)<>j.source_hash then
  update public.std_speech_timing_reviews set state='obsolete',lease_token=null,lease_until=null,updated_at=now() where id=j.id; return false;
 end if;
 if p_error is null and (p_result->>'contract' is distinct from 'std_speech_timing_result/v1'
   or p_result->>'source_hash' is distinct from j.source_hash
   or jsonb_typeof(p_result->'quality_notes') is distinct from 'array'
   or octet_length(p_result::text)>8000000) then raise exception 'Invalid advisory result'; end if;
 update public.std_speech_timing_reviews set
  state=case when p_error is null then case when p_complete then 'completed' else 'queued' end else 'retry_wait' end,
  result=case when p_error is null then p_result else j.result end,error=left(p_error,300),
  attempts=case when p_error is null then 0 else attempts end,
  next_run_at=case when p_error is null then now() else now()+least(60*power(2,least(j.attempts,8)),21600)*interval '1 second' end,
  lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 return true;
end $$;
