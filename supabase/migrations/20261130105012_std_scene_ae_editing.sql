-- Store the preference independently of frequent full media/subtitle payload saves.
alter table public.std_projects add column scene_ae_editing boolean not null default false;

create function public.std_set_scene_ae_editing(p_project_id uuid, p_owner text, p_enabled boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare project_status text; previous boolean;
begin
    if p_enabled is null then return jsonb_build_object('error','invalid'); end if;
    select status,scene_ae_editing into project_status,previous from public.std_projects
        where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found or project_status in ('cancelled','canceled') then return jsonb_build_object('error','not_found'); end if;
    if project_status='approved' or (project_status='review_requested' and not public.std_has_completed_scene_delivery(p_project_id))
        then return jsonb_build_object('error','locked'); end if;
    if previous is distinct from p_enabled then
        update public.std_projects set scene_ae_editing=p_enabled,updated_at=clock_timestamp() where id=p_project_id;
    end if;
    return jsonb_build_object('success',true,'enabled',p_enabled);
end $$;

revoke all on function public.std_set_scene_ae_editing(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.std_set_scene_ae_editing(uuid,text,boolean) to service_role;

create or replace function public.std_commit_scene_ae_requests(
    p_project_id uuid,p_owner text,p_updated_at timestamptz,p_mode text,p_batch jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
    project_status text; revision_at timestamptz; item jsonb; n integer; current_draft jsonb; prior uuid; job jsonb;
    saved jsonb; drafts jsonb:='{}'; registered jsonb:='[]'; stamp timestamptz; editing_allowed boolean; numbers integer[];
begin
    if p_mode is null or p_mode not in ('render','draft') or jsonb_typeof(p_batch) is distinct from 'array'
        or jsonb_array_length(p_batch) not between 1 and 500 then return jsonb_build_object('error','invalid'); end if;
    select status, updated_at, case when scene_ae_editing then true else
        coalesce(project_payload#>>'{structure,wuxia_ae_package,contract}'='wuxia_still_ae_episode/v1',false)
        or coalesce(nullif(project_payload#>>'{structure,image_style}',''),nullif(project_payload->>'image_style',''),
            project_payload#>>'{structure,effective_user_settings,image_style}','')='wuxia_webtoon' end
        into project_status,revision_at,editing_allowed from public.std_projects
        where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found or project_status in ('cancelled','canceled') then return jsonb_build_object('error','not_found'); end if;
    if project_status='approved' then return jsonb_build_object('error','locked'); end if;
    if project_status='review_requested' and not public.std_has_completed_scene_delivery(p_project_id) then return jsonb_build_object('error','locked'); end if;
    if not editing_allowed then return jsonb_build_object('error','invalid'); end if;
    if p_mode='render' and revision_at is distinct from p_updated_at then return jsonb_build_object('error','stale'); end if;
    if exists(select 1 from jsonb_array_elements(p_batch) b where b->>'scene' is null or b->>'scene' !~ '^[1-9][0-9]{0,8}$') then return jsonb_build_object('error','invalid'); end if;
    select array_agg((b->>'scene')::int) into numbers from jsonb_array_elements(p_batch) b;
    if cardinality(numbers)<>(select count(distinct v) from unnest(numbers) v) then return jsonb_build_object('error','invalid'); end if;
    perform id from public.std_project_scenes where project_id=p_project_id and scene_number=any(numbers) order by scene_number for update;
    -- Validate every base before writing any item, including unchanged rows in a retry.
    for item in select value from jsonb_array_elements(p_batch) loop
        n:=(item->>'scene')::int;
        select metadata->'scene_ae_draft' into current_draft from public.std_project_scenes where project_id=p_project_id and scene_number=n;
        if not found then return jsonb_build_object('error','missing_scene'); end if;
        select id into prior from public.std_project_assets where project_id=p_project_id and scene_number=n
            and metadata->>'kind'='wuxia_scene_ae' and status in ('uploaded','assigned') order by created_at desc,id desc limit 1;
        if prior::text is distinct from (item->>'base') or (current_draft->>'revision') is distinct from (item->>'draft_revision')
            then return jsonb_build_object('error','stale'); end if;
        if p_mode='draft' and (jsonb_typeof(item->'fields') is distinct from 'object' or item->'fields'='{}'::jsonb
            or (item->'fields') - array['direction','bubble_choices','effect_texts','whip_pan'] <> '{}'::jsonb)
            then return jsonb_build_object('error','invalid'); end if;
        job:=item->'job';
        if job is not null and (p_mode<>'render' or (job->>'project_id') is distinct from p_project_id::text
            or (job->>'scene_number') is distinct from n::text or (job#>>'{metadata,state}') is distinct from 'queued'
            or (job#>>'{metadata,kind}') is distinct from 'wuxia_scene_ae' or (job#>>'{metadata,input,project,id}') is distinct from p_project_id::text
            or (job#>>'{metadata,input,scenes,0,number}') is distinct from n::text)
            then return jsonb_build_object('error','invalid'); end if;
    end loop;
    for item in select value from jsonb_array_elements(p_batch) with ordinality b(value,ord) order by ord loop
        n:=(item->>'scene')::int;
        if p_mode='draft' then
            update public.std_project_scenes set metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{scene_ae_draft}',
                coalesce(metadata->'scene_ae_draft','{}'::jsonb) || (item->'fields') || jsonb_build_object('revision',gen_random_uuid())),updated_at=clock_timestamp()
                where project_id=p_project_id and scene_number=n returning metadata->'scene_ae_draft' into saved;
            drafts:=drafts || jsonb_build_object(n::text,saved);
        else
            job:=item->'job';
            if job is not null then
                stamp:=greatest(clock_timestamp(),stamp+interval '1 microsecond');
                insert into public.std_project_assets(id,project_id,scene_number,asset_type,status,file_name,mime_type,metadata,created_at)
                    values((job->>'id')::uuid,p_project_id,n,'other','uploaded',job->>'file_name','application/json',job->'metadata',stamp);
                registered:=registered || jsonb_build_array(n);
            end if;
            if item->>'draft_revision' is not null then
                update public.std_project_scenes set metadata=metadata-'scene_ae_draft',updated_at=clock_timestamp() where project_id=p_project_id and scene_number=n;
            end if;
        end if;
    end loop;
    return jsonb_build_object('success',true,'registered',registered,'drafts',drafts);
end $$;
