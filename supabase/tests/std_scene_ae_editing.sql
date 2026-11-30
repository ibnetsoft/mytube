-- Run in a test database after the project/scene AE migrations.
begin;
do $$
declare
    fixture_id uuid := gen_random_uuid();
    owner_name text := 'fixture@example.invalid';
    original jsonb := '{"image_style":"korean_webtoon","render_settings":{"subtitles_enabled":true}}'::jsonb;
    entry jsonb := '[{"scene":1,"fields":{"direction":"fixture"}}]'::jsonb;
    revision timestamptz;
    draft_revision text;
begin
    assert not has_function_privilege('anon','public.std_set_scene_ae_editing(uuid,text,boolean)','execute');
    assert not has_function_privilege('authenticated','public.std_set_scene_ae_editing(uuid,text,boolean)','execute');
    assert has_function_privilege('service_role','public.std_set_scene_ae_editing(uuid,text,boolean)','execute');
    insert into public.std_projects(id,title,employee_email,status,project_payload)
        values(fixture_id,'Opt-in regression',owner_name,'claimed',original);
    insert into public.std_project_scenes(project_id,scene_number) values(fixture_id,1);
    assert public.std_set_scene_ae_editing(fixture_id,'somebody.else',true)->>'error'='not_found';
    assert public.std_commit_scene_ae_requests(fixture_id,owner_name,null,'draft',entry)->>'error'='invalid';
    assert public.std_commit_scene_ae_requests(fixture_id,owner_name,null,'render','[{"scene":1}]')->>'error'='invalid';
    assert public.std_set_scene_ae_editing(fixture_id,owner_name,true)->'enabled'='true';
    select p.updated_at into revision from public.std_projects p where p.id=fixture_id;
    assert public.std_set_scene_ae_editing(fixture_id,owner_name,true)->'enabled'='true';
    assert (select p.updated_at=revision and p.project_payload=original from public.std_projects p where p.id=fixture_id);
    -- A payload read before opt-in may be saved later by another editing tab.
    update public.std_projects p set project_payload=original || '{"sfx_saved":true}' where p.id=fixture_id;
    assert public.std_user_web_project(fixture_id)->'scene_ae_editing'='true';
    assert public.std_scene_ae_project(fixture_id,owner_name,array[1])->'scene_ae_editing'='true';
    draft_revision := public.std_commit_scene_ae_requests(fixture_id,owner_name,null,'draft',entry)#>>'{drafts,1,revision}';
    assert draft_revision is not null;
    select p.updated_at into revision from public.std_projects p where p.id=fixture_id;
    assert public.std_commit_scene_ae_requests(fixture_id,owner_name,revision,'render',
        jsonb_build_array(jsonb_build_object('scene',1,'draft_revision',draft_revision)))->'success'='true';
    assert public.std_set_scene_ae_editing(fixture_id,owner_name,false)->'enabled'='false';
    assert public.std_commit_scene_ae_requests(fixture_id,owner_name,revision,'render','[{"scene":1}]')->>'error'='invalid';
    update public.std_projects p set project_payload='{"image_style":"wuxia_webtoon"}' where p.id=fixture_id;
    assert public.std_commit_scene_ae_requests(fixture_id,owner_name,null,'draft',entry)->'success'='true';
    update public.std_projects p set status='approved' where p.id=fixture_id;
    assert public.std_set_scene_ae_editing(fixture_id,owner_name,true)->>'error'='locked';
    update public.std_projects p set status='canceled' where p.id=fixture_id;
    assert public.std_set_scene_ae_editing(fixture_id,owner_name,true)->>'error'='not_found';
end $$;
rollback;
