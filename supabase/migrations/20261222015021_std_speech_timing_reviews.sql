-- Advisory only: never update project/audio/assets/timeline/render fingerprints.
create table public.std_speech_timing_reviews (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.std_projects(id) on delete cascade,
 user_id uuid not null references auth.users(id),
 source_hash text not null, input jsonb not null,
 state text not null default 'queued' check(state in ('queued','processing','completed','retry_wait','obsolete')),
 result jsonb, attempts integer not null default 0,
 lease_token uuid, lease_until timestamptz, next_run_at timestamptz not null default now(),
 error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(project_id,source_hash)
);
alter table public.std_speech_timing_reviews enable row level security;
revoke all on public.std_speech_timing_reviews from anon,authenticated;
grant all on public.std_speech_timing_reviews to service_role;
create index std_speech_timing_pending on public.std_speech_timing_reviews(next_run_at)
 where state in ('queued','retry_wait','processing');

-- Materialize each selected JSON array once, for one known project only.
create function public.std_speech_timing_source(p_project_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p record; a record; aid uuid; recorded jsonb; edited jsonb; rows jsonb; source jsonb;
begin
 select id,user_id,language,status,
   progress_payload->>'tts_asset_id' as audio_id,
   project_payload->>'subtitle_source_audio_id' as source_audio_id,
   project_payload->'subtitles' as subtitles
 into p from public.std_projects where id=p_project_id;
 if not found or p.status in ('canceled','cancelled') then return null; end if;
 if coalesce(p.audio_id,p.source_audio_id,'') !~ '^[a-fA-F0-9-]{36}$' then return null; end if;
 if p.audio_id is not null and p.source_audio_id is not null and p.audio_id<>p.source_audio_id then return null; end if;
 aid:=coalesce(p.audio_id,p.source_audio_id)::uuid;
 select id,metadata->>'sha256' as sha,metadata->>'gcs_bucket' as bucket,
   metadata->>'gcs_path' as path,metadata->'subtitle_timeline' as timeline
 into a from public.std_project_assets where id=aid and project_id=p.id
   and asset_type='audio' and status in ('uploaded','assigned');
 if not found or coalesce(a.sha,'') !~ '^[a-fA-F0-9]{64}$'
   or coalesce(a.bucket,'')='' or coalesce(a.path,'')='' then return null; end if;
 if a.bucket='__local__' or '..'=any(string_to_array(a.path,'/'))
   or not (a.path like 'std/'||p.id::text||'/%' or a.path like 'std-projects/'||p.id::text||'/%') then return null; end if;
 recorded:=a.timeline; edited:=p.subtitles;
 if jsonb_typeof(recorded) is distinct from 'array' or jsonb_typeof(edited) is distinct from 'array' then return null; end if;
 if jsonb_array_length(recorded)=0 or jsonb_array_length(recorded)>2000
   or jsonb_array_length(recorded)<>jsonb_array_length(edited) then return null; end if;
 if exists(select 1 from jsonb_array_elements(recorded) with ordinality r(v,n)
   join jsonb_array_elements(edited) with ordinality e(v,n) using(n)
   where coalesce(r.v->>'text','')<>coalesce(e.v->>'text','')) then return null; end if;
 select jsonb_agg(jsonb_build_object('row',r.n-1,'text',r.v->>'text',
   'start',r.v->'start','end',r.v->'end','voiceId',r.v->>'voice_id',
   'speaker',coalesce(nullif(e.v->>'dialogue_speaker',''),nullif(e.v#>>'{editor_speaker,name}',''),
                      nullif(r.v->>'dialogue_speaker',''),'내레이션'),
   'scene_number',coalesce(e.v->'scene_number',r.v->'scene_number'),
   'kind',coalesce(e.v->>'dialogue_kind','narration'),
   'editor_voice_id',e.v->'voice_id','editor_voice_direction',e.v->'voice_direction',
   'editor_voice_performance',e.v->'voice_performance',
   'editor_start',e.v->'start','editor_end',e.v->'end') order by r.n)
 into rows from jsonb_array_elements(recorded) with ordinality r(v,n)
 join jsonb_array_elements(edited) with ordinality e(v,n) using(n);
 source:=jsonb_build_object('contract','std_speech_timing_source/v1','project_id',p.id,
   'user_id',p.user_id,'language',coalesce(p.language,'ko'),'audio_id',a.id,
   'audio_sha256',lower(a.sha),'gcs_bucket',a.bucket,'gcs_path',a.path,'rows',rows);
 return source;
end $$;
create function public.std_speech_timing_hash(p_source jsonb) returns text
language sql immutable set search_path=public,pg_temp as $$
 select encode(sha256(convert_to(p_source::text,'UTF8')),'hex')
$$;
create function public.enqueue_std_speech_timing(p_project_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare s jsonb; h text;
begin
 s:=public.std_speech_timing_source(p_project_id); if s is null then return; end if;
 h:=public.std_speech_timing_hash(s);
 insert into public.std_speech_timing_reviews(project_id,user_id,source_hash,input)
 values(p_project_id,(s->>'user_id')::uuid,h,s) on conflict(project_id,source_hash) do nothing;
end $$;
create function public.trigger_std_speech_timing_project() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' then
   if old.progress_payload->>'tts_asset_id' is not distinct from new.progress_payload->>'tts_asset_id'
    and old.project_payload->>'subtitle_source_audio_id' is not distinct from new.project_payload->>'subtitle_source_audio_id'
    and old.project_payload->'subtitles' is not distinct from new.project_payload->'subtitles'
    and old.user_id is not distinct from new.user_id and old.language is not distinct from new.language then return new; end if;
 end if;
 perform public.enqueue_std_speech_timing(new.id); return new;
 -- An advisory enqueue must not fail voice saving or production. The GET API
 -- exposes a missing current request rather than claiming a clean review.
 exception when others then raise warning 'Speech timing advisory enqueue failed (%)',sqlstate; return new;
end $$;
create trigger std_speech_timing_after_project after insert or update of project_payload,progress_payload,user_id,language
 on public.std_projects for each row execute function public.trigger_std_speech_timing_project();
create function public.trigger_std_speech_timing_audio() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.asset_type='audio' then perform public.enqueue_std_speech_timing(new.project_id); end if;
 return new;
 exception when others then raise warning 'Speech timing advisory enqueue failed (%)',sqlstate; return new;
end $$;
create trigger std_speech_timing_after_audio after insert or update of metadata,status
 on public.std_project_assets for each row execute function public.trigger_std_speech_timing_audio();

create function public.claim_std_speech_timing() returns setof public.std_speech_timing_reviews
language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.std_speech_timing_reviews; s jsonb;
begin
 for j in select * from public.std_speech_timing_reviews
  where (state in ('queued','retry_wait') and next_run_at<=now())
    or (state='processing' and lease_until<now())
  order by next_run_at,id limit 5 for update skip locked loop
  s:=public.std_speech_timing_source(j.project_id);
  if s is null or public.std_speech_timing_hash(s)<>j.source_hash then
   update public.std_speech_timing_reviews set state='obsolete',lease_token=null,lease_until=null,updated_at=now() where id=j.id;
  else
   update public.std_speech_timing_reviews set state='processing',lease_token=gen_random_uuid(),
    lease_until=now()+interval '20 minutes',attempts=attempts+1,updated_at=now() where id=j.id returning * into j;
   return next j; return;
  end if;
 end loop;
end $$;
create function public.finish_std_speech_timing(p_id uuid,p_token uuid,p_result jsonb,p_error text default null,p_complete boolean default true) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.std_speech_timing_reviews; s jsonb;
begin
 select * into j from public.std_speech_timing_reviews where id=p_id for update;
 if not found or j.state<>'processing' or j.lease_token is distinct from p_token or j.lease_until<now() then return false; end if;
 -- A shared project row lock serializes the final source fence with user edits.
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
  next_run_at=case when p_error is null then now() else now()+least(60*power(2,least(j.attempts,8)),21600)*interval '1 second' end,
  lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 return true;
end $$;
create function public.current_std_speech_timing(p_project_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s jsonb; j public.std_speech_timing_reviews;
begin
 perform 1 from public.std_projects where id=p_project_id and user_id=p_user_id for share;
 if not found then return null; end if;
 s:=public.std_speech_timing_source(p_project_id);
 if s is null then return jsonb_build_object('state','not_applicable','quality_notes','[]'::jsonb); end if;
 select * into j from public.std_speech_timing_reviews where project_id=p_project_id and source_hash=public.std_speech_timing_hash(s);
 return jsonb_build_object('state',coalesce(j.state,'not_queued'),'source_hash',public.std_speech_timing_hash(s),
  'audio_id',s->>'audio_id','updated_at',j.updated_at,
  'quality_notes',coalesce(j.result->'quality_notes','[]'::jsonb),
  'error',case when j.error is not null then '타이밍 보조 검증을 재시도 중입니다. 원본 음성과 확정 타이밍은 유지됩니다.' else null end);
end $$;
-- No authenticated caller may claim, forge, enqueue or read another owner's source.
do $$declare n text; begin
 for n in select p.oid::regprocedure::text from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
  where ns.nspname='public' and p.proname in ('std_speech_timing_source','std_speech_timing_hash',
   'enqueue_std_speech_timing','trigger_std_speech_timing_project','trigger_std_speech_timing_audio',
   'claim_std_speech_timing','finish_std_speech_timing','current_std_speech_timing') loop
  execute 'revoke all on function '||n||' from public,anon,authenticated';
  execute 'grant execute on function '||n||' to service_role';
 end loop;
end $$;
