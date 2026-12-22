-- Separate local Blender queue; existing provider/AE queues are unchanged.
create table public.std_blender_scene_jobs (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.std_projects(id) on delete cascade,
 scene_id uuid not null references public.std_project_scenes(id) on delete cascade,
 scene_number integer not null check(scene_number>0), owner_email text not null,
 fingerprint text not null unique, input jsonb not null, result jsonb,
 status text not null default 'queued' check(status in ('queued','processing','needs_review','completed','failed','cancelled')),
 error text, lease_token uuid, lease_until timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index std_blender_scene_jobs_pending on public.std_blender_scene_jobs(created_at) where status in ('queued','processing');
create index std_blender_scene_jobs_project on public.std_blender_scene_jobs(project_id,created_at desc);
alter table public.std_blender_scene_jobs enable row level security;
revoke all on public.std_blender_scene_jobs from public,anon,authenticated;
grant all on public.std_blender_scene_jobs to service_role;
create table public.std_blender_workers (
 id text primary key, ready boolean not null, director_ready boolean not null default false,
 last_seen_at timestamptz not null default now()
);
alter table public.std_blender_workers enable row level security;
revoke all on public.std_blender_workers from public,anon,authenticated;
grant all on public.std_blender_workers to service_role;

create function public.claim_std_blender_scene_job(p_director boolean default false)
returns setof public.std_blender_scene_jobs language plpgsql security invoker set search_path='' as $$
begin
 return query with candidate as (
  select j.id from public.std_blender_scene_jobs j join public.std_projects p on p.id=j.project_id
  where (j.status='queued' or (j.status='processing' and j.lease_until<now()))
   and p.employee_email=j.owner_email and p.submitted_at is null
   and p.status not in ('approved','cancelled','canceled','review_requested','completed','paid')
   and (p_director or not coalesce((j.input->'settings'->>'director')::boolean,false))
  order by j.created_at for update of j skip locked limit 1
 ) update public.std_blender_scene_jobs j set status='processing',lease_token=gen_random_uuid(),
 lease_until=now()+interval '3 minutes',updated_at=now() from candidate c where j.id=c.id returning j.*;
end $$;

create function public.complete_std_blender_scene_job(p_job_id uuid,p_token uuid,p_result jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.std_blender_scene_jobs; p public.std_projects; s public.std_project_scenes;
begin
 select * into j from public.std_blender_scene_jobs where id=p_job_id for update;
 if j.id is null or j.status<>'processing' or j.lease_token is distinct from p_token or j.lease_until<=now() then raise exception 'Blender lease stopped'; end if;
 select * into p from public.std_projects where id=j.project_id for update;
 select * into s from public.std_project_scenes where id=j.scene_id and project_id=j.project_id for update;
 if p.employee_email is distinct from j.owner_email or p.submitted_at is not null
  or p.status in ('approved','cancelled','canceled','review_requested','completed','paid')
  or p.updated_at is distinct from (j.input->>'project_updated_at')::timestamptz
  or s.id is null or s.updated_at is distinct from (j.input->>'scene_updated_at')::timestamptz then raise exception 'Blender input changed'; end if;
 if not coalesce(p_result @> '{"full_decode_passed":true,"storage_roundtrip_verified":true,"generated_audio_used":false}'::jsonb
  and p_result->>'sha256' ~ '^[a-f0-9]{64}$' and (p_result->>'file_size')::bigint>0
  and p_result->>'gcs_path' like ('std-projects/'||j.project_id||'/blender/'||j.id||'/%'),false)
  or p_result->'frames' is distinct from j.input->'clock'->'frames'
  or p_result->'fps' is distinct from j.input->'clock'->'fps'
  or p_result->'width' is distinct from j.input->'size'->'width'
  or p_result->'height' is distinct from j.input->'size'->'height' then raise exception 'Verified Blender output required'; end if;
 insert into public.std_project_assets(id,project_id,scene_id,scene_number,asset_type,status,file_name,mime_type,file_size,metadata)
 values(j.id,j.project_id,j.scene_id,j.scene_number,'other','uploaded','blender-scene-'||j.scene_number||'.mp4','video/mp4',(p_result->>'file_size')::bigint,
  p_result||jsonb_build_object('kind','blender_scene_video','generation_job_id',j.id,'content_identity',j.input->'content_identity',
   'source_image_sha256',j.input->'source_sha256','visual_review','not_reviewed','recordings_preserved',true));
 update public.std_blender_scene_jobs set status='needs_review',result=p_result,lease_token=null,lease_until=null,error=null,updated_at=now() where id=j.id;
 return jsonb_build_object('asset_id',j.id,'selected',false);
end $$;

create function public.apply_std_blender_scene_job(p_job_id uuid,p_owner text,p_sha256 text,p_project_updated_at timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.std_blender_scene_jobs; p public.std_projects; s public.std_project_scenes; preview jsonb; file_url text;
begin
 select * into j from public.std_blender_scene_jobs where id=p_job_id for update;
 if j.id is null or j.owner_email is distinct from p_owner or j.status<>'needs_review' or j.result->>'sha256' is distinct from p_sha256 then raise exception 'Blender review changed'; end if;
 select * into p from public.std_projects where id=j.project_id for update;
 select * into s from public.std_project_scenes where id=j.scene_id and project_id=j.project_id for update;
 if p.employee_email is distinct from p_owner or p.submitted_at is not null
  or p.status in ('approved','cancelled','canceled','review_requested','completed','paid')
  or p.updated_at is distinct from p_project_updated_at or p.updated_at is distinct from (j.input->>'project_updated_at')::timestamptz
  or s.id is null or s.updated_at is distinct from (j.input->>'scene_updated_at')::timestamptz then raise exception 'Blender scene changed'; end if;
 if not exists(select 1 from public.std_project_assets a where a.id=j.id and a.project_id=j.project_id and a.scene_id=j.scene_id
  and a.metadata->>'sha256'=p_sha256 and a.metadata->>'full_decode_passed'='true') then raise exception 'Blender asset missing'; end if;
 file_url='/api/std/projects/'||j.project_id||'/assets/file?assetId='||j.id;
 preview=j.result||jsonb_build_object('contract','scene_directed_visual_preview/v1','asset_id',j.id,'stage','blender_generated_visual',
  'source_image_sha256',j.input->'source_sha256','review_status','owner_reviewed');
 update public.std_project_scenes set metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('video_asset_id',j.id,'video_url',file_url,
  'director_visual_preview',preview,'scene_video_version_history',coalesce(metadata->'scene_video_version_history','[]'::jsonb)||jsonb_build_array(
   jsonb_build_object('captured_at',now(),'reason','Blender scene generation','generation_job_id',j.id,'previous_video_asset_id',metadata->'video_asset_id',
    'previous_video_url',metadata->'video_url','previous_director_visual_preview',metadata->'director_visual_preview','new_asset_id',j.id))),updated_at=now() where id=s.id;
 update public.std_project_assets set asset_type='video',metadata=metadata||jsonb_build_object('visual_review','owner_reviewed',
  'owner_visual_review',jsonb_build_object('reviewer_email',p_owner,'output_sha256',p_sha256,'actual_playback_reviewed',true,'reviewed_at',now())) where id=j.id;
 update public.std_blender_scene_jobs set status='completed',updated_at=now() where id=j.id;
 return jsonb_build_object('asset_id',j.id,'selected',true);
end $$;
revoke all on function public.claim_std_blender_scene_job(boolean),public.complete_std_blender_scene_job(uuid,uuid,jsonb),public.apply_std_blender_scene_job(uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_std_blender_scene_job(boolean),public.complete_std_blender_scene_job(uuid,uuid,jsonb),public.apply_std_blender_scene_job(uuid,text,text,timestamptz) to service_role;
