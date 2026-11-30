-- A render needs the full directions of its chosen cuts and the recording clock of all cuts.
create or replace function public.std_scene_ae_structure(d jsonb, wanted integer[], source_only boolean)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare scenes jsonb;
begin
    if jsonb_typeof(d) is distinct from 'object' then return d; end if;
    scenes := d->'scenes';
    d := d - array['scenes','scene_direction_plans','ae_motion_plans','ae_effect_plans','psd_layer_prompts','image_generation_policy'];
    if jsonb_typeof(scenes)='array' then
        select coalesce(jsonb_agg(case
            when coalesce(nullif(s->>'scene_number',''),nullif(s->>'scene_order',''),ord::text)=any(wanted::text[]) then s
            when source_only then jsonb_strip_nulls(jsonb_build_object('scene_number',s->'scene_number','scene_order',s->'scene_order'))
            else s - array['scene_direction_plan','ae_directorial_plan','ae_motion_plan','ae_effect_plan','psd_layer_plan','local_layer_plan','image_generation_policy','video_keyframe_plan','shot_design','joint_motion_plan'] end
            order by ord),'[]'::jsonb) into scenes from jsonb_array_elements(scenes) with ordinality items(s,ord);
        d := d || jsonb_build_object('scenes',scenes);
    end if;
    return d;
end $$;

create or replace function public.std_scene_ae_project(p_project_id uuid, p_owner text, p_numbers integer[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare p public.std_projects%rowtype; doc jsonb; src jsonb;
begin
    select * into p from public.std_projects where id=p_project_id and lower(employee_email)=lower(p_owner);
    if not found then return null; end if;
    doc:=public.std_scene_ae_structure(p.project_payload,p_numbers,false);
    src:=public.std_scene_ae_structure(p.source_payload,p_numbers,true);
    if jsonb_typeof(doc->'structure')='object' then doc:=jsonb_set(doc,'{structure}',public.std_scene_ae_structure(doc->'structure',p_numbers,false)); end if;
    if jsonb_typeof(src->'structure')='object' then src:=jsonb_set(src,'{structure}',public.std_scene_ae_structure(src->'structure',p_numbers,true)); end if;
    if jsonb_typeof(src->'pregenerated_structure')='object' then src:=jsonb_set(src,'{pregenerated_structure}',public.std_scene_ae_structure(src->'pregenerated_structure',p_numbers,true)); end if;
    p.project_payload:=doc; p.source_payload:=src;
    return to_jsonb(p);
end $$;

-- Older motion jobs can contain entire frozen episodes. Read only the source-bound review for the requested cuts.
create or replace function public.std_scene_ae_history(p_project_id uuid, p_numbers integer[])
returns jsonb language sql stable security invoker set search_path='' as $$
with last_jobs as materialized (
    select distinct on (scene_number) id,scene_number,metadata
    from public.std_project_assets where project_id=p_project_id and scene_number=any(p_numbers)
        and status in ('uploaded','assigned') and metadata->>'kind'='wuxia_scene_ae'
    order by scene_number,created_at desc,id desc
), motion as materialized (
    select id,project_id,created_at,metadata->>'state' state,metadata->>'fingerprint' fingerprint,
        metadata->'anatomy_reviews' reviews,metadata->'owner_anatomy_hold_override' owner_evidence,
        metadata->'results' results
    from public.std_project_assets where project_id=p_project_id and status in ('uploaded','assigned')
        and metadata->>'kind'='motion_automation'
)
select jsonb_build_object(
    'latest',coalesce((select jsonb_agg(jsonb_build_object('id',id,'scene_number',scene_number,'metadata',
        jsonb_strip_nulls(jsonb_build_object('state',metadata->'state','direction',metadata->'direction','fingerprint',metadata->'fingerprint',
        'whip_pan',metadata->'whip_pan','effect_texts',metadata->'effect_texts','bubble_choices',metadata->'bubble_choices'))))
        from last_jobs),'[]'::jsonb),
    'motion',coalesce((select jsonb_agg(jsonb_build_object('id',id,'project_id',project_id,'created_at',created_at,
        'metadata',jsonb_build_object('kind','motion_automation','state',state,'fingerprint',fingerprint,
        'owner_anatomy_hold_override',owner_evidence,'anatomy_reviews',
        (select jsonb_object_agg(key,value) from jsonb_each(case when jsonb_typeof(reviews)='object' then reviews else '{}'::jsonb end) e
            where key=any(p_numbers::text[])), 'results',(select jsonb_agg(jsonb_build_object('number',r->'number','sha256',r->'sha256',
                'review',jsonb_build_object('render_sha256',r#>'{review,render_sha256}'))) from jsonb_array_elements(case when jsonb_typeof(results)='array' then results else '[]'::jsonb end) x(r)
            where r->>'number'=any(p_numbers::text[])))) order by created_at desc,id desc) from motion),'[]'::jsonb)
);
$$;

create or replace function public.std_commit_scene_ae_requests(
    p_project_id uuid,p_owner text,p_updated_at timestamptz,p_mode text,p_batch jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
    project_status text; revision_at timestamptz; item jsonb; n integer; current_draft jsonb; prior uuid; job jsonb;
    saved jsonb; drafts jsonb:='{}'; registered jsonb:='[]'; stamp timestamptz; style text; numbers integer[];
begin
    if p_mode is null or p_mode not in ('render','draft') or jsonb_typeof(p_batch) is distinct from 'array'
        or jsonb_array_length(p_batch) not between 1 and 500 then return jsonb_build_object('error','invalid'); end if;
    select status,updated_at into project_status,revision_at from public.std_projects where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found or project_status in ('cancelled','canceled') then return jsonb_build_object('error','not_found'); end if;
    if project_status='approved' then return jsonb_build_object('error','locked'); end if;
    if project_status='review_requested' and not public.std_has_completed_scene_delivery(p_project_id) then return jsonb_build_object('error','locked'); end if;
    if p_mode='draft' then
        select coalesce(nullif(project_payload#>>'{structure,image_style}',''),nullif(project_payload->>'image_style',''),project_payload#>>'{structure,effective_user_settings,image_style}','') into style
            from public.std_projects where id=p_project_id and project_payload#>>'{structure,wuxia_ae_package,contract}' is distinct from 'wuxia_still_ae_episode/v1';
        if found and style <> 'wuxia_webtoon' then return jsonb_build_object('error','invalid'); end if;
    elsif revision_at is distinct from p_updated_at then return jsonb_build_object('error','stale'); end if;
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

revoke all on function public.std_scene_ae_structure(jsonb,integer[],boolean), public.std_scene_ae_project(uuid,text,integer[]),
    public.std_scene_ae_history(uuid,integer[]), public.std_commit_scene_ae_requests(uuid,text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.std_scene_ae_structure(jsonb,integer[],boolean), public.std_scene_ae_project(uuid,text,integer[]),
    public.std_scene_ae_history(uuid,integer[]), public.std_commit_scene_ae_requests(uuid,text,timestamptz,text,jsonb) to service_role;
