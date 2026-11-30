-- Whole-document metadata updates from other scene editors must preserve the saved
-- layout, its source identity, and the revision recorded when a layout is cleared.
alter table public.std_project_scenes add column scene_panel_settings jsonb;

create or replace function public.std_save_scene_panels(
    p_project_id uuid, p_owner text, p_scene integer, p_base uuid,
    p_project_at timestamptz, p_scene_at timestamptz, p_plan jsonb, p_source_id text, p_fingerprint text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
    project_status text; project_at timestamptz; scene_at timestamptz; allowed boolean;
    current_meta jsonb; revision uuid; stamp timestamptz;
begin
    if p_scene is null or p_scene < 1 or (p_plan is not null and (
        jsonb_typeof(p_plan) is distinct from 'object' or p_plan->>'version' is distinct from '1'
        or jsonb_typeof(p_plan->'panels') is distinct from 'array'
        or length(p_plan::text)>20000 or p_source_id is null or length(p_source_id) not between 1 and 300
        or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'))
        then return jsonb_build_object('error','invalid'); end if;
    if p_plan is not null and jsonb_array_length(p_plan->'panels') not between 1 and 6
        then return jsonb_build_object('error','invalid'); end if;
    select status,updated_at,case when scene_ae_editing then true else
        coalesce(project_payload#>>'{structure,wuxia_ae_package,contract}'='wuxia_still_ae_episode/v1',false)
        or coalesce(nullif(project_payload#>>'{structure,image_style}',''),nullif(project_payload->>'image_style',''),
            project_payload#>>'{structure,effective_user_settings,image_style}','')='wuxia_webtoon' end
    into project_status,project_at,allowed from public.std_projects
    where id=p_project_id and lower(employee_email)=lower(p_owner) for update;
    if not found or project_status in ('cancelled','canceled') then return jsonb_build_object('error','missing'); end if;
    if not coalesce(allowed,false) or project_status='approved' or
        (project_status='review_requested' and not public.std_has_completed_scene_delivery(p_project_id))
        then return jsonb_build_object('error','locked'); end if;
    select coalesce(metadata,'{}'::jsonb),updated_at into current_meta,scene_at from public.std_project_scenes
        where project_id=p_project_id and scene_number=p_scene for update;
    if not found then return jsonb_build_object('error','missing'); end if;
    revision := (current_meta->>'panel_composition_revision')::uuid;
    if current_meta->'scene_panel_composition' is not distinct from p_plan
        and current_meta->>'panel_source_asset_id' is not distinct from p_source_id
        and current_meta->>'panel_source_fingerprint' is not distinct from p_fingerprint then
        return jsonb_build_object('success',true,'revision',revision,'updated_at',project_at);
    end if;
    if revision is distinct from p_base or project_at is distinct from p_project_at or scene_at is distinct from p_scene_at
        then return jsonb_build_object('error','stale'); end if;
    revision := gen_random_uuid(); stamp := clock_timestamp();
    current_meta := current_meta - array['scene_panel_composition','panel_source_asset_id','panel_source_fingerprint'];
    if p_plan is not null then current_meta := current_meta || jsonb_build_object(
        'scene_panel_composition',p_plan,'panel_source_asset_id',p_source_id,'panel_source_fingerprint',p_fingerprint); end if;
    update public.std_project_scenes set
        scene_panel_settings=case when p_plan is null then jsonb_build_object('panel_composition_revision',revision)
            else jsonb_build_object('scene_panel_composition',p_plan,'panel_source_asset_id',p_source_id,
                'panel_source_fingerprint',p_fingerprint,'panel_composition_revision',revision) end,
        metadata=current_meta || jsonb_build_object('panel_composition_revision',revision),updated_at=stamp
        where project_id=p_project_id and scene_number=p_scene;
    update public.std_projects set updated_at=stamp where id=p_project_id returning updated_at into stamp;
    return jsonb_build_object('success',true,'revision',revision,'updated_at',stamp);
end $$;

create function public.std_keep_panel_metadata()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
    keys constant text[]:=array['scene_panel_composition','panel_source_asset_id','panel_source_fingerprint','panel_composition_revision'];
begin
    if new.scene_panel_settings is null then
        if tg_op='UPDATE' then
            if old.metadata ?| keys then
                select jsonb_object_agg(k,old.metadata->k) into new.scene_panel_settings
                from unnest(keys) k where old.metadata ? k;
            end if;
        end if;
        if new.scene_panel_settings is null and not coalesce(new.metadata ?| keys,false) then return new; end if;
    end if;
    new.metadata := (coalesce(new.metadata,'{}'::jsonb) - keys) || coalesce(new.scene_panel_settings,'{}'::jsonb);
    return new;
end $$;
revoke all on function public.std_keep_panel_metadata() from public,anon,authenticated;
create trigger std_keep_panel_metadata before insert or update of metadata,scene_panel_settings on public.std_project_scenes
    for each row execute function public.std_keep_panel_metadata();
