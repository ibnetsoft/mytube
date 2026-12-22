-- Also fence the web editor snapshot, which may be stale in another tab.
create or replace function public.current_std_speech_timing(p_project_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s jsonb; j public.std_speech_timing_reviews; version timestamptz;
begin
 select updated_at into version from public.std_projects where id=p_project_id and user_id=p_user_id for share;
 if not found then return null; end if;
 s:=public.std_speech_timing_source(p_project_id);
 if s is null then return jsonb_build_object('state','not_applicable','quality_notes','[]'::jsonb,'project_updated_at',version); end if;
 select * into j from public.std_speech_timing_reviews where project_id=p_project_id and source_hash=public.std_speech_timing_hash(s);
 return jsonb_build_object('state',coalesce(j.state,'not_queued'),'source_hash',public.std_speech_timing_hash(s),
  'audio_id',s->>'audio_id','project_updated_at',version,'updated_at',j.updated_at,
  'quality_notes',coalesce(j.result->'quality_notes','[]'::jsonb),
  'error',case when j.error is not null then '타이밍 보조 검증을 재시도 중입니다. 원본 음성과 확정 타이밍은 유지됩니다.' else null end);
end $$;
