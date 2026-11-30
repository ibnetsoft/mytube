-- Allow explicitly enabled editors to move still images in the opening sequence.
create or replace function public.std_apply_scene_effect_choice(p_project_id uuid, p_owner text, p_numbers integer[], p_choice jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    doc jsonb; project_status text; record_scene record; main_scenes jsonb; structure_scenes jsonb; authored jsonb;
    pkg_scenes jsonb; attached_video boolean; scene_editor boolean;
    patches jsonb := '{}'::jsonb; patch jsonb; directions jsonb; old_motion text; wuxia boolean;
    kind text := p_choice->>'kind'; effect_id text := p_choice->>'id';
    result jsonb := '[]'::jsonb;
begin
    if kind is null or kind not in ('transition','camera','direction','remove_direction')
        or effect_id is null or effect_id !~ '^[a-z0-9_-]{1,64}$'
        or coalesce(cardinality(p_numbers),0) not between 1 and 500
        or exists (select 1 from unnest(p_numbers) n where n is null or n < 1)
        or cardinality(p_numbers) <> (select count(distinct n) from unnest(p_numbers) n)
        then return jsonb_build_object('error','invalid'); end if;

    select status, project_payload, scene_ae_editing into project_status, doc, scene_editor from public.std_projects
    where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found then return jsonb_build_object('error','not_found'); end if;
    if project_status in ('approved','canceled','cancelled') then return jsonb_build_object('error','locked'); end if;

    if (select count(*) from public.std_project_scenes where project_id=p_project_id and scene_number=any(p_numbers)) <> cardinality(p_numbers)
        then return jsonb_build_object('error','missing_scene'); end if;
    doc := coalesce(doc,'{}'::jsonb);
    main_scenes := doc->'scenes';
    structure_scenes := doc#>'{structure,scenes}';
    wuxia := coalesce(doc#>>'{structure,wuxia_ae_package,contract}' = 'wuxia_still_ae_episode/v1',false)
        or coalesce(nullif(doc#>>'{structure,image_style}',''),nullif(doc->>'image_style',''),doc#>>'{structure,effective_user_settings,image_style}','') = 'wuxia_webtoon';

    if project_status='review_requested' and (not (wuxia or scene_editor) or not public.std_has_completed_scene_delivery(p_project_id))
        then return jsonb_build_object('error','locked'); end if;

    if kind = 'camera' then
        if not wuxia and ((not scene_editor and exists(select 1 from unnest(p_numbers) n where n <= 12))
            or effect_id not in ('none','zoom_in','zoom_out','pan_left','pan_right','pan_up','pan_down'))
            then return jsonb_build_object('error','camera_unavailable'); end if;
        if p_choice ? 'speed' and (p_choice->>'speed') not in ('0.5','1','1.5','2','3')
            then return jsonb_build_object('error','invalid'); end if;
        if exists (select 1 from public.std_project_assets where project_id=p_project_id and scene_number=any(p_numbers)
            and asset_type='video' and status in ('uploaded','assigned')
            and coalesce(metadata->>'kind','') <> 'wuxia_state_clip')
            then return jsonb_build_object('error','camera_unavailable'); end if;
        -- Match withWuxiaStateClips: the latest ready revision wins even when disabled.
        -- Only inspect state arrays when a requested cut actually has such an attachment.
        if wuxia and exists(select 1 from public.std_project_assets where project_id=p_project_id
            and scene_number=any(p_numbers) and metadata->>'kind'='wuxia_state_clip' and metadata->'ready'='true'::jsonb) then
            pkg_scenes := coalesce(doc#>'{structure,wuxia_ae_package,scenes}', doc#>'{wuxia_ae_package,scenes}');
            with latest as materialized (
                select distinct on (scene_number,metadata#>>'{clip,state_asset_id}') scene_number,
                    metadata#>>'{clip,state_asset_id}' as asset_id, metadata#>>'{clip,source_state_sha256}' as sha,
                    metadata->'enabled' as enabled, status
                from public.std_project_assets
                where project_id=p_project_id and scene_number=any(p_numbers)
                    and metadata->>'kind'='wuxia_state_clip' and metadata->'ready'='true'::jsonb
                order by scene_number,metadata#>>'{clip,state_asset_id}',created_at desc,id desc
            ), sources as (
                select substring(s->>'scene_id' from 'S([0-9]+)$')::int as number,
                    state->>'asset_id' as asset_id, state->>'sha256' as sha
                from jsonb_array_elements(case when jsonb_typeof(pkg_scenes)='array' then pkg_scenes else '[]'::jsonb end) sc(s)
                cross join lateral jsonb_array_elements(case when jsonb_typeof(s->'states')='array' then s->'states' else '[]'::jsonb end) st(state)
                where substring(s->>'scene_id' from 'S([0-9]+)$')::int=any(p_numbers)
                union all
                select number,'scene-plate-'||number::text,lower(s->>'source_image_sha256')
                from jsonb_array_elements(case when pkg_scenes is null and jsonb_typeof(structure_scenes)='array'
                    then structure_scenes else '[]'::jsonb end) with ordinality sc(s,ord)
                cross join lateral (select case when coalesce(nullif(s->>'scene_number',''),nullif(s->>'scene_order',''),ord::text) ~ '^[0-9]{1,9}$'
                    then coalesce(nullif(s->>'scene_number',''),nullif(s->>'scene_order',''),ord::text)::int end as number) n
                where number=any(p_numbers)
            )
            select exists(select 1 from latest l join sources s on s.number=l.scene_number and s.asset_id=l.asset_id and s.sha=l.sha
                where l.enabled is distinct from 'false'::jsonb and l.status in ('uploaded','assigned')) into attached_video;
            if attached_video then return jsonb_build_object('error','camera_unavailable'); end if;
        end if;
        -- Fold only the requested source settings into a compact map for legacy payload-only heat flags.
        select coalesce(jsonb_object_agg(scene_key, motion order by priority),'{}'::jsonb) into authored
        from (
            select coalesce(nullif(s->>'scene_number',''),nullif(s->>'scene_order',''),ord::text) scene_key,
                coalesce(s#>>'{metadata,image_effect}',s->>'image_effect') motion, priority
            from (values (main_scenes,1), (structure_scenes,2)) containers(arr,priority)
            cross join lateral jsonb_array_elements(case when jsonb_typeof(arr)='array' then arr else '[]'::jsonb end)
                with ordinality a(s,ord)
        ) a where motion is not null and scene_key=any(p_numbers::text[]);
    elsif kind='transition' then
        if wuxia and effect_id not in ('none','wipe_left','wipe_right','wipe_up','wipe_down','flash','punch','snap_shake','dissolve','fade_out')
            then return jsonb_build_object('error','invalid'); end if;
        if not wuxia and effect_id in ('flash','punch','snap_shake','fade_out')
            then return jsonb_build_object('error','invalid'); end if;
    end if;

    for record_scene in select scene_number,metadata from public.std_project_scenes
        where project_id=p_project_id and scene_number=any(p_numbers) order by scene_number for update
    loop
        if kind='transition' then
            patch := jsonb_build_object('transition_effect',effect_id,'picker_transition_selected',true);
        elsif kind='camera' then
            old_motion := coalesce(authored->>record_scene.scene_number::text,record_scene.metadata->>'image_effect','none');
            patch := jsonb_build_object('image_effect',effect_id || case when wuxia and old_motion like '%+heat' then '+heat' else '' end,'picker_camera_selected',true);
            if p_choice ? 'speed' then patch := patch || jsonb_build_object('motion_speed',p_choice->>'speed'); end if;
        else
            directions := record_scene.metadata->'scene_effect_directions';
            select coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into directions
                from jsonb_array_elements(case when jsonb_typeof(directions)='array' then directions else '[]'::jsonb end)
                with ordinality a(item,ord) where item->>'id' is distinct from effect_id;
            if kind='direction' then
                if jsonb_array_length(directions)>=100 then return jsonb_build_object('error','limit'); end if;
                directions := directions || jsonb_build_array(p_choice);
            end if;
            patch := jsonb_build_object('scene_effect_directions',directions);
        end if;
        patches := patches || jsonb_build_object(record_scene.scene_number::text,patch);
        result := result || jsonb_build_array(patch || jsonb_build_object('scene_number',record_scene.scene_number));
    end loop;

    update public.std_project_scenes s set metadata=(case when jsonb_typeof(metadata)='object' then metadata else '{}'::jsonb end)
        || (patches->s.scene_number::text),updated_at=clock_timestamp()
    where project_id=p_project_id and scene_number=any(p_numbers);
    if jsonb_typeof(main_scenes)='array' then
        doc := jsonb_set(doc,'{scenes}',public.std_merge_scene_effect_choices(main_scenes,patches),false);
    end if;
    if jsonb_typeof(structure_scenes)='array' then
        doc := jsonb_set(doc,'{structure,scenes}',public.std_merge_scene_effect_choices(structure_scenes,patches),false);
    end if;
    update public.std_projects set project_payload=doc,updated_at=clock_timestamp() where id=p_project_id;
    return jsonb_build_object('success',true,'scenes',result);
end $$;

-- The editor can receive different scene uploads while directions are being saved.
-- Register a source only after its uploaded object, owner, scene and revision have been checked.
create or replace function public.std_register_scene_editor_upload(
    p_project_id uuid, p_owner text, p_expected_updated_at timestamptz, p_asset jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    p public.std_projects%rowtype;
    s public.std_project_scenes%rowtype;
    asset public.std_project_assets%rowtype;
    kind text := p_asset->>'asset_type';
    n integer := (p_asset->>'scene_number')::integer;
    meta jsonb := p_asset->'metadata';
    object_path text := meta->>'gcs_path';
    doc jsonb;
    path text[];
    rows jsonb;
    media_url text;
    source_fields jsonb;
begin
    select * into p from public.std_projects where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found then return jsonb_build_object('error','not_found'); end if;
    if not p.scene_ae_editing or p.status not in ('claimed','in_progress') or p.submitted_at is not null
        or p.project_payload->'strict_content_identity' = 'true'::jsonb then return jsonb_build_object('error','locked'); end if;
    select * into s from public.std_project_scenes where project_id=p.id and scene_number=n for update;
    if not found then return jsonb_build_object('error','not_found'); end if;
    if kind is null or kind not in ('image','video') or coalesce((p_asset->>'file_size')::bigint,0)<=0
        or coalesce(meta#>>'{content_identity,project_id}','')<>p.id::text
        or coalesce(meta#>>'{content_identity,scene_number}','')<>n::text
        or coalesce(meta#>>'{content_identity,asset_type}','')<>kind
        or coalesce(object_path,'') not like ('std-projects/'||p.id||'/%')
        or nullif(meta->>'gcs_bucket','') is null or coalesce(p_asset->>'mime_type','') not like (kind||'/%')
        then return jsonb_build_object('error','invalid'); end if;
    select * into asset from public.std_project_assets where project_id=p.id and metadata->>'gcs_path'=object_path
        and metadata->>'gcs_bucket'=meta->>'gcs_bucket' order by created_at desc limit 1;
    if found then
        if asset.asset_type=kind and asset.scene_number=n and asset.status in ('uploaded','assigned') then
            return jsonb_build_object('success',true,'replayed',true,'asset',to_jsonb(asset));
        end if;
        return jsonb_build_object('error','stale');
    end if;
    if p.updated_at is distinct from p_expected_updated_at then return jsonb_build_object('error','stale'); end if;

    update public.std_project_assets set status='replaced',updated_at=clock_timestamp()
        where project_id=p.id and scene_number=n and asset_type=kind and status in ('uploaded','assigned');
    insert into public.std_project_assets(project_id,scene_id,scene_number,asset_type,file_name,mime_type,file_size,status,uploaded_by,metadata)
        values(p.id,s.id,n,kind,p_asset->>'file_name',p_asset->>'mime_type',(p_asset->>'file_size')::bigint,
            'assigned',(p_asset->>'uploaded_by')::uuid,meta)
        returning * into asset;
    media_url := '/api/std/projects/'||p.id||'/assets/file?assetId='||asset.id;
    source_fields := jsonb_build_object(kind||'_asset_id',asset.id,kind||'_gcs_path',object_path,kind||'_file_name',asset.file_name);
    update public.std_project_scenes set asset_status='ready', metadata=coalesce(metadata,'{}'::jsonb)||source_fields,
        updated_at=clock_timestamp() where id=s.id;
    doc := coalesce(p.project_payload,'{}'::jsonb);
    for path in select target from (values(array['scenes']), (array['structure','scenes'])) paths(target) loop
        rows := doc#>path;
        if jsonb_typeof(rows)='array' then
            select coalesce(jsonb_agg(case when coalesce(nullif(row->>'scene_number',''),nullif(row->>'scene_order',''),ord::text)=n::text
                then row || jsonb_build_object(kind||'_url',media_url,'asset_status','ready','metadata',coalesce(row->'metadata','{}'::jsonb)||source_fields)
                else row end order by ord),'[]'::jsonb) into rows from jsonb_array_elements(rows) with ordinality items(row,ord);
            doc := jsonb_set(doc,path,rows);
        end if;
    end loop;
    update public.std_projects set project_payload=doc, status=case when p.status='claimed' then 'in_progress' else p.status end,
        progress_payload=coalesce(p.progress_payload,'{}'::jsonb)||jsonb_build_object('last_asset_uploaded_at',clock_timestamp(),
            'ready_scene_count',(select count(*) from public.std_project_scenes where project_id=p.id and asset_status='ready')),
        updated_at=clock_timestamp() where id=p.id;
    return jsonb_build_object('success',true,'asset',to_jsonb(asset));
end $$;
revoke all on function public.std_register_scene_editor_upload(uuid,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.std_register_scene_editor_upload(uuid,text,timestamptz,jsonb) to service_role;
