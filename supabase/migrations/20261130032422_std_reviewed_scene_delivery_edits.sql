-- A delivered master stays immutable. Editing this project's scene settings changes the working copy.
-- Compare the same render version, playback object and registered delivery identity used by the web editor.
create or replace function public.std_has_completed_scene_delivery(p_project_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
    with versions as materialized (
        select id,status,metadata, row_number() over(order by created_at,id) as fallback_version
        from public.remote_render_queue where metadata @> jsonb_build_object('std_web_project_id',p_project_id::text)
    ), latest as (
        select metadata, case when metadata->>'render_version' ~ '^[1-9][0-9]{0,8}$'
            then (metadata->>'render_version')::bigint else fallback_version end as version
        from versions where status='completed'
        order by version desc, fallback_version desc limit 1
    )
    select exists(
        select 1 from latest r
        join public.std_project_assets video on video.project_id=p_project_id and video.asset_type='video'
            and video.status in ('uploaded','assigned') and video.metadata->>'kind'='motion_final'
            and nullif(video.metadata->>'gcs_bucket','')=r.metadata->>'gcs_bucket'
            and nullif(video.metadata->>'gcs_path','')=r.metadata->>'gcs_path'
            and nullif(video.metadata->>'sha256','')=r.metadata->>'sha256'
        join public.std_project_assets manifest on manifest.project_id=p_project_id and manifest.asset_type='other'
            and manifest.status='uploaded' and manifest.metadata->>'kind'='final_scene_delivery'
            and manifest.metadata#>>'{delivery,schema}'='std_final_scene_delivery/v1'
            and manifest.metadata#>>'{delivery,master,asset_id}'=video.id::text
            and manifest.metadata#>>'{delivery,master,sha256}'=r.metadata->>'sha256'
            and manifest.metadata#>'{delivery,master,render_version}'=to_jsonb(r.version)
            and jsonb_typeof(manifest.metadata#>'{delivery,master,duration_ms}')='number'
            and (manifest.metadata#>>'{delivery,master,duration_ms}') ~ '^[1-9][0-9]*$'
            and jsonb_typeof(manifest.metadata#>'{delivery,scenes}')='array'
            and (manifest.metadata#>'{delivery,scenes,0}') is not null
    );
$$;
revoke all on function public.std_has_completed_scene_delivery(uuid) from public,anon,authenticated;
grant execute on function public.std_has_completed_scene_delivery(uuid) to service_role;

create or replace function public.std_apply_scene_effect_choice(p_project_id uuid, p_owner text, p_numbers integer[], p_choice jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
    doc jsonb; project_status text; record_scene record; main_scenes jsonb; structure_scenes jsonb; authored jsonb;
    pkg_scenes jsonb; attached_video boolean;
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

    select status, project_payload into project_status, doc from public.std_projects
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

    if project_status='review_requested' and (not wuxia or not public.std_has_completed_scene_delivery(p_project_id))
        then return jsonb_build_object('error','locked'); end if;

    if kind = 'camera' then
        if not wuxia and (exists(select 1 from unnest(p_numbers) n where n <= 12)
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
