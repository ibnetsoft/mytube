-- One immutable sound per scene/prompt/duration; ready audio remains available during later requests.
create table public.std_scene_sfx_requests (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.std_projects(id) on delete cascade,
    scene_id uuid not null references public.std_project_scenes(id) on delete cascade,
    fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
    prompt text not null check (length(prompt) between 1 and 2000),
    seconds numeric not null check (seconds > 0 and seconds <= 30),
    phase text not null check (phase in ('reserved','processing','ready','failed')),
    token uuid not null default gen_random_uuid(),
    storage_bucket text,
    retryable boolean not null default false,
    regeneration_id uuid,
    message text,
    requested_at timestamptz not null default clock_timestamp(),
    phase_at timestamptz not null default clock_timestamp(),
    selected_at timestamptz,
    unique(scene_id,fingerprint)
);
create index std_scene_sfx_latest on public.std_scene_sfx_requests(scene_id,requested_at desc);
create index std_scene_sfx_ready on public.std_scene_sfx_requests(scene_id,selected_at desc) where phase='ready';
alter table public.std_scene_sfx_requests enable row level security;
revoke all on public.std_scene_sfx_requests from public,anon,authenticated;
grant select,insert,update on public.std_scene_sfx_requests to service_role;

create function public.std_scene_sfx_request(p_project uuid, p_owner text, p_scene integer, p_action text,
    p_fingerprint text default null,p_prompt text default null,p_seconds numeric default null,
    p_token uuid default null,p_result jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
    project_status text; sid uuid; editable boolean; t public.std_scene_sfx_requests%rowtype;
    latest public.std_scene_sfx_requests%rowtype; asset jsonb; operation text; response jsonb;
begin
    if p_action not in ('read','claim','dispatch','finish','fail') or p_action is null or p_scene is null or p_scene<1
        then return jsonb_build_object('error','invalid'); end if;
    -- Hold project and scene locks only during the DB transition, never across the provider call.
    if p_action='read' then
        select status into project_status from public.std_projects where id=p_project and lower(employee_email)=lower(p_owner);
        if found then select id into sid from public.std_project_scenes where project_id=p_project and scene_number=p_scene; end if;
    else
        select status into project_status from public.std_projects where id=p_project and lower(employee_email)=lower(p_owner) for share;
        if found then select id into sid from public.std_project_scenes where project_id=p_project and scene_number=p_scene for update; end if;
    end if;
    if sid is null then return jsonb_build_object('error','not_found'); end if;
    editable := project_status not in ('approved','canceled','cancelled','deleted');
    if project_status='review_requested' then editable:=public.std_has_completed_scene_delivery(p_project); end if;
    if not editable and p_action in ('claim','dispatch','finish') then return jsonb_build_object('error','locked'); end if;

    if p_action='claim' then
        if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or coalesce(length(btrim(p_prompt)),0) not between 1 and 2000
            or p_seconds is null or not(p_seconds>0 and p_seconds<=30) then return jsonb_build_object('error','invalid'); end if;
        select * into t from public.std_scene_sfx_requests where scene_id=sid and phase in ('reserved','processing')
            order by requested_at desc limit 1;
        if t.phase='reserved' and t.phase_at<clock_timestamp()-interval '2 minutes' then
            -- No HTTP dispatch occurred; safe to return this slot to the normal retry path.
            update public.std_scene_sfx_requests set phase='failed',retryable=true,message='생성 요청을 다시 시도해 주세요.' where id=t.id;
            t:=null;
        end if;
        if t.id is null then
            select * into t from public.std_scene_sfx_requests where scene_id=sid and fingerprint=p_fingerprint;
            if not found then
                if p_result->>'retry_id' is not null then return jsonb_build_object('error','stale'); end if;
                insert into public.std_scene_sfx_requests(project_id,scene_id,fingerprint,prompt,seconds,phase)
                    values(p_project,sid,p_fingerprint,p_prompt,p_seconds,'reserved') returning * into t;
                operation:='generate';
            elsif t.phase='failed' and ((t.retryable and p_result->>'retry_id' is null)
                or t.regeneration_id::text=p_result->>'retry_id') then
                update public.std_scene_sfx_requests set phase='reserved',retryable=false,regeneration_id=null,message=null,storage_bucket=null,token=gen_random_uuid(),
                    phase_at=clock_timestamp(),requested_at=clock_timestamp() where id=t.id returning * into t;
                operation:='generate';
            elsif t.phase='ready' and not exists (select 1 from public.std_project_assets a
                where a.id=t.id and a.project_id=p_project and a.scene_id=sid and a.status in ('uploaded','assigned')) then
                return jsonb_build_object('error','unavailable');
            else
                update public.std_scene_sfx_requests set requested_at=clock_timestamp(),
                    selected_at=case when phase='ready' then clock_timestamp() else selected_at end where id=t.id;
            end if;
        end if;
    elsif p_action in ('dispatch','finish','fail') then
        select * into t from public.std_scene_sfx_requests where scene_id=sid and token=p_token;
        if not found then return jsonb_build_object('error','stale'); end if;
        if p_action='dispatch' then
            if t.phase <> 'reserved' or t.phase_at<clock_timestamp()-interval '2 minutes' then return jsonb_build_object('error','stale'); end if;
            if coalesce(p_result->>'bucket','')='' then return jsonb_build_object('error','invalid'); end if;
            update public.std_scene_sfx_requests set phase='processing',phase_at=clock_timestamp(),storage_bucket=p_result->>'bucket' where id=t.id;
            operation:='dispatched';
        elsif p_action='fail' and t.phase in ('reserved','processing')
            and (p_result->>'phase' is null or t.phase=p_result->>'phase') then
            update public.std_scene_sfx_requests set phase='failed',retryable=(p_result->>'retryable')::boolean,
                regeneration_id=case when (p_result->>'can_regenerate')::boolean is true then gen_random_uuid() end,
                storage_bucket=case when (p_result->>'no_upload')::boolean is true then null else storage_bucket end,
                message=left(coalesce(nullif(p_result->>'error',''),'효과음 생성 상태를 확인해 주세요.'),300),phase_at=clock_timestamp() where id=t.id;
        elsif p_action='finish' and (t.phase='processing' or (t.phase='failed' and not t.retryable)) then
            if p_result->>'path' is distinct from 'std-projects/'||p_project||'/scene-sfx/'||sid||'/'||t.id||'.wav'
                or p_result->>'bucket' is distinct from t.storage_bucket or coalesce(p_result->>'sha256','') !~ '^[0-9a-f]{64}$'
                or coalesce((p_result->>'size')::int,0) not between 45 and 12000000
                or not coalesce((p_result->>'duration')::numeric > 0 and (p_result->>'duration')::numeric<=30.05,false)
                then return jsonb_build_object('error','invalid'); end if;
            insert into public.std_project_assets(id,project_id,scene_id,scene_number,asset_type,status,file_name,mime_type,file_size,metadata)
                values(t.id,p_project,sid,p_scene,'other','uploaded','씬 '||p_scene||' 효과음 · '||left(t.prompt,45)||'.wav','audio/wav',
                    (p_result->>'size')::int,jsonb_build_object('kind','generated_sfx','audio_role','sfx','source','scene_sfx_editor',
                        'provider','elevenlabs','model_id','eleven_text_to_sound_v3','prompt',t.prompt,'fingerprint',t.fingerprint,
                        'requested_duration_seconds',t.seconds,'duration_seconds',(p_result->>'duration')::numeric,
                        'storage_provider','gcs','gcs_bucket',p_result->>'bucket','gcs_path',p_result->>'path',
                        'storage_bucket',p_result->>'bucket','storage_path',p_result->>'path','sha256',p_result->>'sha256'));
            update public.std_scene_sfx_requests set phase='ready',phase_at=clock_timestamp(),selected_at=requested_at,
                message=null,retryable=false where id=t.id;
        end if;
    end if;

    select * into latest from public.std_scene_sfx_requests where scene_id=sid order by requested_at desc limit 1;
    select to_jsonb(a) into asset from public.std_scene_sfx_requests r join public.std_project_assets a on a.id=r.id
        where r.scene_id=sid and r.phase='ready' and a.project_id=p_project and a.scene_id=sid and a.status in ('uploaded','assigned')
        order by r.selected_at desc limit 1;
    response:=jsonb_build_object('scene',p_scene,'can_generate',editable,'asset',asset,'operation',operation,'request',null);
    if latest.id is not null and latest.phase<>'ready' then
        response:=response||jsonb_build_object('request',jsonb_build_object('state',case when latest.phase='failed' or not editable then 'failed' else 'processing' end,
            'prompt',latest.prompt,'duration_seconds',latest.seconds,'retryable',latest.retryable,
            'can_regenerate',editable and latest.regeneration_id is not null,'retry_id',case when editable then latest.regeneration_id end,
            'error',case when editable then latest.message else '현재 프로젝트 상태에서는 효과음을 생성할 수 없습니다.' end));
    end if;
    if operation='generate' then
        response:=response||jsonb_build_object('work',jsonb_build_object('id',t.id,'scene_id',sid,'token',t.token));
    elsif latest.phase='reserved' and latest.phase_at<clock_timestamp()-interval '2 minutes' then
        response:=response||jsonb_build_object('release',latest.token);
    elsif editable and latest.storage_bucket is not null and ((latest.phase='processing' and latest.phase_at<clock_timestamp()-interval '8 seconds')
        or (latest.phase='failed' and not latest.retryable)) then
        response:=response||jsonb_build_object('recover',jsonb_build_object('id',latest.id,'scene_id',sid,'token',latest.token,
            'bucket',latest.storage_bucket,'stale',latest.phase='processing' and latest.phase_at<clock_timestamp()-interval '4 minutes'));
    end if;
    return response;
end $$;
revoke all on function public.std_scene_sfx_request(uuid,text,integer,text,text,text,numeric,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.std_scene_sfx_request(uuid,text,integer,text,text,text,numeric,uuid,jsonb) to service_role;
