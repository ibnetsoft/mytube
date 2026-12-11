begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
alter table public.std_ai_chat_production_runs add column voice_repairs integer not null default 0,add column voice_history jsonb not null default '[]'::jsonb;
create table public.std_story_supervision_jobs (
 id uuid primary key default gen_random_uuid(),run_id uuid not null references public.std_ai_chat_production_runs(id),
 owner_email text not null,kind text not null check(kind in ('artwork','cast','voice','sound')),
 source_hash text not null check(source_hash ~ '^[a-f0-9]{64}$'),input jsonb not null,
 state text not null default 'queued' check(state in ('queued','working','completed','failed','cancelled')),
 worker_id text,lease_token uuid,lease_until timestamptz,process_name text,
 attempts integer not null default 0,next_run_at timestamptz not null default now(),
 result jsonb,error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(run_id,kind,source_hash)
);
create index std_story_supervision_due on public.std_story_supervision_jobs(next_run_at) where state='queued';
alter table public.std_story_supervision_jobs enable row level security;
revoke all on public.std_story_supervision_jobs from public,anon,authenticated;
grant all on public.std_story_supervision_jobs to service_role;

-- The current web worker is the unified server; retired script-only pairings
-- must not prevent a confirmed story plan from starting there.
create function public.std_story_supervision_start(p_owner text,p_plan uuid,p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare plan public.std_ai_chat_production_plans;r public.std_ai_chat_production_runs;server text;
begin
 perform pg_advisory_xact_lock(hashtextextended('chat-production:'||p_owner,0));
 select * into plan from public.std_ai_chat_production_plans where id=p_plan and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 if plan.settings_sha256 is distinct from p_hash then return jsonb_build_object('error','stale');end if;
 if plan.settings#>>'{script,script_style}' is distinct from 'story_animation_2d' then return public.std_ai_chat_production_start(p_owner,p_plan,p_hash);end if;
 if plan.settings#>>'{voice,strategy}' is distinct from 'codex_supervised' then return jsonb_build_object('error','invalid');end if;
 select * into r from public.std_ai_chat_production_runs where plan_id=p_plan;
 if found then return jsonb_build_object('id',r.id);end if;
 if exists(select 1 from public.std_ai_chat_production_runs where owner_email=p_owner and state in ('queued','running','waiting_input','failed','cancelling')) then return jsonb_build_object('error','busy');end if;
 server:=public.std_execution_server_pair(p_owner);
 if server is null then return jsonb_build_object('error','worker');end if;
 insert into public.std_ai_chat_production_runs(plan_id,owner_email,plan_sha256) values(p_plan,p_owner,p_hash) returning * into r;
 return jsonb_build_object('id',r.id);
end $$;

create function public.std_story_supervision_source_current(p_project uuid,p_input jsonb)
returns boolean language sql security invoker set search_path='' as $$
 select p_input->'scenes' is not null and not exists (
  select 1 from (select scene_number,updated_at from public.std_project_scenes where project_id=p_project) s
  full join jsonb_to_recordset(p_input->'scenes') as x(scene_number integer,updated_at timestamptz)
  using(scene_number) where s.updated_at is distinct from x.updated_at
 )
$$;

create function public.std_story_supervision_queue(p_run uuid,p_lease uuid,p_kind text,p_hash text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;p public.std_projects;j public.std_story_supervision_jobs;s jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return null;end if;
 select settings into s from public.std_ai_chat_production_plans where id=r.plan_id and owner_email=r.owner_email;
 if s#>>'{voice,strategy}' is distinct from 'codex_supervised' or p_kind not in ('artwork','cast','voice','sound')
 or (p_kind='artwork' and (r.stage<>'images' or s#>>'{script,script_style}' is distinct from 'story_animation_2d'))
 or (p_kind in ('cast','voice') and r.stage<>'voice') or (p_kind='sound' and r.stage<>'postproduction') then raise exception 'Unconfirmed supervision scope';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email;
 if not found or p.status in ('approved','canceled','cancelled') or p.updated_at::text is null
 or (p_input->>'project_revision')::timestamptz is distinct from p.updated_at or p_input->>'project_id' is distinct from p.id::text or p_input->'settings' is distinct from s
 or not public.std_story_supervision_source_current(p.id,p_input) then raise exception 'Supervision source changed';end if;
 insert into public.std_story_supervision_jobs(run_id,owner_email,kind,source_hash,input)
 values(r.id,r.owner_email,p_kind,p_hash,p_input) on conflict(run_id,kind,source_hash) do nothing;
 update public.std_story_supervision_jobs set state='cancelled',updated_at=now(),error='Source version changed; previous results preserved' where run_id=r.id and kind=p_kind and source_hash<>p_hash and state='queued';
 select * into j from public.std_story_supervision_jobs where run_id=r.id and kind=p_kind and source_hash=p_hash;
 return jsonb_build_object('id',j.id,'state',j.state,'source_hash',j.source_hash,'result',j.result,'error',j.error);
end $$;

create function public.std_story_supervision_claim(p_worker text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.std_story_supervision_jobs;
begin
 select q.* into j from public.std_story_supervision_jobs q join public.std_ai_chat_production_runs r on r.id=q.run_id
 where q.state='queued' and q.next_run_at<=now() and not r.cancel_requested and r.state in ('queued','running')
 and exists(select 1 from public.std_ai_chat_worker_owners o where o.owner_email=q.owner_email and o.worker_id=p_worker and o.enabled)
 order by q.next_run_at,q.id for update of q skip locked limit 1;
 if not found then return null;end if;
 update public.std_story_supervision_jobs set state='working',worker_id=p_worker,lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds',attempts=attempts+1,updated_at=now() where id=j.id returning * into j;
 return to_jsonb(j);
end $$;

create function public.std_story_supervision_pending(p_worker text)
returns boolean language sql security invoker set search_path='' as $$
 select exists(select 1 from public.std_story_supervision_jobs j join public.std_ai_chat_production_runs r on r.id=j.run_id
 where (j.state='working' and j.lease_until<now() and j.worker_id=p_worker)
 or (j.state='queued' and j.next_run_at<=now() and not r.cancel_requested and r.state in ('queued','running')
 and exists(select 1 from public.std_ai_chat_worker_owners o where o.owner_email=j.owner_email and o.worker_id=p_worker and o.enabled)))
$$;

create function public.std_story_supervision_renew(p_id uuid,p_worker text,p_lease uuid,p_process text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.std_story_supervision_jobs j set lease_until=now()+interval '90 seconds',process_name=p_process,updated_at=now()
 where j.id=p_id and j.worker_id=p_worker and j.lease_token=p_lease and j.state='working' and j.lease_until>now()
 and exists(select 1 from public.std_ai_chat_production_runs r join public.std_projects p on p.id=r.project_id where r.id=j.run_id and not r.cancel_requested and r.state in ('queued','running') and p.updated_at=(j.input->>'project_revision')::timestamptz and public.std_story_supervision_source_current(p.id,j.input));
 return found;
end $$;

create function public.std_story_supervision_publish(p_id uuid,p_worker text,p_lease uuid,p_result jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare j public.std_story_supervision_jobs;r public.std_ai_chat_production_runs;p public.std_projects;
begin
 select * into j from public.std_story_supervision_jobs where id=p_id for update;
 if not found or j.state<>'working' or j.worker_id<>p_worker or j.lease_token is distinct from p_lease or j.lease_until<=now() then return false;end if;
 select * into r from public.std_ai_chat_production_runs where id=j.run_id for update;
 select * into p from public.std_projects where id=r.project_id and employee_email=j.owner_email;
 if r.cancel_requested or r.state not in ('queued','running') or p.id is null or p.updated_at is distinct from (j.input->>'project_revision')::timestamptz or not public.std_story_supervision_source_current(p.id,j.input) then raise exception 'Supervision source or cancellation changed';end if;
 if p_result->>'contract' is distinct from 'story_supervision_result/v1' or p_result->>'source_hash' is distinct from j.source_hash then raise exception 'Source-bound result required';end if;
 update public.std_story_supervision_jobs set state='completed',result=p_result,error=null,lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 return true;
end $$;

create function public.std_story_supervision_stop(p_id uuid,p_worker text,p_lease uuid,p_error text,p_stopped boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_stopped is distinct from true then return false;end if;
 update public.std_story_supervision_jobs j set state=case when r.cancel_requested or not exists(select 1 from public.std_projects p where p.id=r.project_id and p.updated_at=(j.input->>'project_revision')::timestamptz and public.std_story_supervision_source_current(p.id,j.input)) then 'cancelled' when j.attempts<3 then 'queued' else 'failed' end,
 error=left(p_error,1000),lease_token=null,lease_until=null,next_run_at=now()+make_interval(secs=>least(300,10*(2^least(j.attempts,5))::integer)),updated_at=now()
 from public.std_ai_chat_production_runs r where j.id=p_id and j.run_id=r.id and j.worker_id=p_worker and j.lease_token=p_lease and j.state='working';
 return found;
end $$;

create function public.std_story_supervision_control(p_owner text,p_run uuid,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.std_ai_chat_production_runs where id=p_run and owner_email=p_owner for update;if not found then return false;end if;
 if p_action='retry' then update public.std_story_supervision_jobs set state='queued',attempts=0,next_run_at=now(),error=null where run_id=p_run and state in ('failed','cancelled');
 elsif p_action='cancel' then update public.std_story_supervision_jobs set state='cancelled',updated_at=now() where run_id=p_run and state='queued';end if;
 return true;
end $$;

create function public.std_story_supervision_control_run(p_owner text,p_id uuid,p_revision integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 result:=public.std_ai_chat_production_control(p_owner,p_id,p_revision,p_action);
 if result ? 'error' then return result;end if;
 if not public.std_story_supervision_control(p_owner,p_id,p_action) then raise exception 'Supervision control changed';end if;
 return result;
end $$;

create function public.std_story_supervision_adopt(p_run uuid,p_lease uuid,p_job uuid,p_revision timestamptz,p_assets jsonb,p_draft jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;p public.std_projects;a jsonb;m jsonb;s jsonb;image_id uuid;scene public.std_project_scenes;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or r.stage<>'images' or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=r.id and kind='artwork' and state='completed';
 if not found or j.result->'assets' is distinct from p_assets or j.result->'draft' is distinct from p_draft then raise exception 'Actual artwork result required';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at<>p_revision or p.submitted_at is not null then raise exception 'Project changed';end if;
 perform 1 from public.std_project_scenes where project_id=p.id for update;
 if p.updated_at is distinct from (j.input->>'project_revision')::timestamptz or not public.std_story_supervision_source_current(p.id,j.input) then raise exception 'Artwork scenes changed';end if;
 for a in select value from jsonb_array_elements(p_assets) loop
  m:=a->'metadata';
  if a->>'project_id'<>p.id::text or a->>'asset_type'<>'other' or m->>'kind'<>'video_toon_library'
  or m->>'gcs_path' not like 'std-projects/'||p.id::text||'/story-supervision/'||p_job::text||'/%'
  or m#>>'{review,sha256}' is distinct from m->>'sha256' or m#>'{review,passed}' is distinct from 'true'::jsonb then raise exception 'Invalid reviewed artwork';end if;
  insert into public.std_project_assets(id,project_id,scene_number,asset_type,file_name,mime_type,file_size,status,metadata)
  values((a->>'id')::uuid,p.id,(a->>'scene_number')::integer,'other',a->>'file_name','image/png',(a->>'file_size')::bigint,'uploaded',m);
 end loop;
 -- The same actual empty background supplies the ordinary scene-image prerequisite.
 for s in select value from jsonb_each(p_draft->'scenes') loop
  select * into a from jsonb_array_elements(p_assets) where value->>'id'=s->>'background_asset_id';
  if a is null then raise exception 'Every scene needs an actual background';end if;
 end loop;
 for a in select value from jsonb_array_elements(p_assets) where value#>>'{metadata,role}'='background' loop
  image_id:=gen_random_uuid();m:=a->'metadata';
  select * into scene from public.std_project_scenes where project_id=p.id and scene_number=(a->>'scene_number')::integer;
  if not found or nullif(scene.metadata->>'image_asset_id','') is not null then raise exception 'Scene image selection changed';end if;
  insert into public.std_project_assets(id,project_id,scene_id,scene_number,asset_type,file_name,mime_type,file_size,status,metadata)
  values(image_id,p.id,scene.id,scene.scene_number,'image',a->>'file_name','image/png',(a->>'file_size')::bigint,'assigned',m||jsonb_build_object('kind','story_animation_background','source_toon_asset_id',a->>'id'));
  update public.std_project_scenes set metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('image_asset_id',image_id,'image_url','/api/std/projects/'||p.id||'/assets/file?assetId='||image_id,'storage_provider','gcs','cowork_image_asset',m,'gcs_bucket',m->>'gcs_bucket','gcs_path',m->>'gcs_path','sha256',m->>'sha256'),asset_status='ready',updated_at=clock_timestamp() where id=scene.id;
 end loop;
 update public.std_projects set project_payload=jsonb_set(project_payload,'{render_settings}',coalesce(project_payload->'render_settings','{}'::jsonb)||jsonb_build_object('video_toon',p_draft),true),
 progress_payload=coalesce(progress_payload,'{}'::jsonb)||jsonb_build_object('story_artwork',jsonb_build_object('run_id',r.id,'job_id',j.id)),updated_at=clock_timestamp() where id=p.id;
 return true;
end $$;

-- These are explicitly Codex-supervised receipts, never a fabricated user listen.
create function public.std_story_supervision_voice_receipt(p_run uuid,p_job uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=p_run and state='completed' and kind in ('cast','voice');
 if not found or r.cancel_requested or j.owner_email<>r.owner_email then return false;end if;
 if j.kind='cast' then update public.std_ai_chat_voice_cast set selection_receipt=coalesce(selection_receipt,'{}'::jsonb)||jsonb_build_object('method','codex_actual_audio_comparison','supervision_job_id',j.id,'comparisons',j.result->'comparisons') where run_id=p_run;
 else update public.std_ai_chat_production_runs set voice_review=coalesce(voice_review,'{}'::jsonb)||jsonb_build_object('method','codex_actual_audio_model_input_review','supervision_job_id',j.id,'quality_notes',j.result->'quality_notes') where id=p_run;end if;
 return true;
end $$;
create function public.std_story_supervision_select_cast(p_run uuid,p_lease uuid,p_job uuid,p_revision timestamptz,p_payload jsonb,p_next_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=p_run and kind='cast' and state='completed';
 if not found or r.cancel_requested or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 if (j.input->>'project_revision')::timestamptz is distinct from p_revision or not public.std_story_supervision_source_current(r.project_id,j.input) then raise exception 'Cast source changed';end if;
 perform public.std_ai_chat_select_cast(r.owner_email,r.id,r.revision,r.speech_hash,p_revision,p_payload,p_next_hash,j.result->'choices');
 perform public.std_story_supervision_voice_receipt(r.id,j.id);
 return true;
end $$;
create function public.std_story_supervision_review_voice(p_run uuid,p_lease uuid,p_job uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=p_run and kind='voice' and state='completed';
 if not found or r.cancel_requested or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) or j.result->>'voice_sha256' is distinct from r.voice_sha256 then return false;end if;
 if not exists(select 1 from public.std_projects where id=r.project_id and updated_at=(j.input->>'project_revision')::timestamptz) or not public.std_story_supervision_source_current(r.project_id,j.input) then raise exception 'Voice source changed';end if;
 perform public.std_ai_chat_review_voice(r.owner_email,r.id,r.revision,r.voice_asset_id,r.voice_sha256,r.speech_hash);
 perform public.std_story_supervision_voice_receipt(r.id,j.id);
 return true;
end $$;
create function public.std_story_supervision_repair_voice(p_run uuid,p_lease uuid,p_job uuid,p_revision timestamptz,p_payload jsonb,p_hash text,p_previous uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;p public.std_projects;h jsonb;compact jsonb;original jsonb;changed jsonb;idx integer;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=p_run and kind='voice' and state='completed';
 if not found or r.cancel_requested or r.stage<>'voice' or r.voice_phase<>'review' or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at<>p_revision or p.submitted_at is not null then raise exception 'Voice repair source changed';end if;
 if p.updated_at is distinct from (j.input->>'project_revision')::timestamptz or not public.std_story_supervision_source_current(p.id,j.input) then raise exception 'Voice scenes changed';end if;
 if jsonb_array_length(p_payload->'subtitles')<>jsonb_array_length(p.project_payload->'subtitles') or p_payload->>'script' is distinct from p.project_payload->>'script' then raise exception 'Repair must preserve words';end if;
 for idx in 0..jsonb_array_length(p_payload->'subtitles')-1 loop
  original:=p.project_payload->'subtitles'->idx;changed:=p_payload->'subtitles'->idx;
  if changed->>'text' is distinct from original->>'text' or changed->>'voice_id' is distinct from original->>'voice_id' or changed->>'dialogue_speaker' is distinct from original->>'dialogue_speaker' then raise exception 'Repair must preserve script and cast';end if;
 end loop;
 if p_previous is not null then
  select value into h from jsonb_array_elements(r.voice_history) where value->>'asset_id'=p_previous::text;
  if h is null or h->>'sha256' is distinct from j.result->>'preferred_voice_sha256' then raise exception 'Unknown previous recording';end if;
  update public.std_projects set project_payload=p_payload,progress_payload=coalesce(progress_payload,'{}'::jsonb)||coalesce(h->'progress_binding','{}'::jsonb)||jsonb_build_object('tts_asset_id',p_previous,'subtitle_tts_completed',true),updated_at=clock_timestamp() where id=p.id;
  update public.std_ai_chat_production_runs set voice_asset_id=p_previous,voice_sha256=h->>'sha256',speech_hash=p_hash,voice_repairs=2,revision=revision+1 where id=r.id;
 else
  if r.voice_repairs>=2 or jsonb_array_length(coalesce(j.result->'repairs','[]'::jsonb)) not between 1 and 8 then raise exception 'Bounded repair required';end if;
  select jsonb_agg(jsonb_build_object('voice_direction',s->'voice_direction','voice_performance',s->'voice_performance','start_num',s->'start_num','end_num',s->'end_num','start_time',s->'start_time','end_time',s->'end_time')) into compact from jsonb_array_elements(p.project_payload->'subtitles')s;
  h:=jsonb_build_object('asset_id',r.voice_asset_id,'sha256',r.voice_sha256,'rows',compact,'repair_job_id',j.id,
    'audio_binding',jsonb_build_object('subtitle_source_audio_id',p.project_payload->'subtitle_source_audio_id','audio_url',p.project_payload->'audio_url','tts_url',p.project_payload->'tts_url','voice_segments',p.project_payload->'voice_segments'),
    'progress_binding',jsonb_build_object('tts_file_name',p.progress_payload->'tts_file_name','voice_segments',p.progress_payload->'voice_segments'));
  update public.std_projects set project_payload=p_payload,updated_at=clock_timestamp() where id=p.id;
  update public.std_ai_chat_production_runs set voice_history=voice_history||jsonb_build_array(h),voice_repairs=voice_repairs+1,voice_job_id=null,voice_asset_id=null,voice_sha256=null,voice_review=null,speech_hash=p_hash,voice_phase='synthesize',revision=revision+1 where id=r.id;
 end if;
 return true;
end $$;
create function public.std_story_supervision_adopt_sound(p_run uuid,p_lease uuid,p_job uuid,p_revision timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;j public.std_story_supervision_jobs;p public.std_projects;a jsonb;m jsonb;settings jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 select * into j from public.std_story_supervision_jobs where id=p_job and run_id=p_run and kind='sound' and state='completed';
 if not found or r.cancel_requested or r.stage<>'postproduction' or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at<>p_revision or p.submitted_at is not null then raise exception 'Sound source changed';end if;
 perform 1 from public.std_project_scenes where project_id=p.id for update;
 if p.updated_at is distinct from (j.input->>'project_revision')::timestamptz or not public.std_story_supervision_source_current(p.id,j.input) then raise exception 'Sound scenes changed';end if;
 for a in select value from jsonb_array_elements(coalesce(j.result->'assets','[]'::jsonb)) loop
  m:=a->'metadata';
  if a->>'project_id'<>p.id::text or a->>'asset_type'<>'other' or m->>'audio_role' not in ('bgm','sfx') or m->>'gcs_path' not like 'std-projects/'||p.id::text||'/story-supervision/'||p_job::text||'/%' or m->>'sha256' !~ '^[a-f0-9]{64}$' then raise exception 'Actual sound asset required';end if;
  insert into public.std_project_assets(id,project_id,scene_number,asset_type,file_name,mime_type,file_size,status,metadata)
  values((a->>'id')::uuid,p.id,(a->>'scene_number')::integer,'other',a->>'file_name',a->>'mime_type',(a->>'file_size')::bigint,'uploaded',m);
 end loop;
 settings:=coalesce(p.project_payload->'render_settings','{}'::jsonb);
 if j.result ? 'bgm_asset_id' then
  perform 1 from public.std_project_assets where id=(j.result->>'bgm_asset_id')::uuid and project_id=p.id and metadata->>'audio_role'='bgm';if not found then raise exception 'BGM not registered';end if;
  settings:=settings||jsonb_build_object('bgm_asset_id',j.result->>'bgm_asset_id','bgm_volume',0.08,'bgm_loop',true,'bgm_fade_in',1,'bgm_fade_out',2);
 end if;
 if j.result ? 'sfx_cues' then settings:=settings||jsonb_build_object('sfx_cues',j.result->'sfx_cues');end if;
 update public.std_projects set project_payload=jsonb_set(project_payload,'{render_settings}',settings,true),
 progress_payload=coalesce(progress_payload,'{}'::jsonb)||jsonb_build_object('story_sound',jsonb_build_object('run_id',r.id,'job_id',j.id,'quality_notes',j.result->'quality_notes')),updated_at=clock_timestamp() where id=p.id;
 return true;
end $$;
do $$declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'std_story_supervision_%' loop
 execute 'revoke all on function '||f.signature||' from public,anon,authenticated';execute 'grant execute on function '||f.signature||' to service_role';end loop;
end $$;
commit;
