-- Source uploads and camera settings share existing project rows and preserve the voice track.
begin;
do $$
declare
    pid uuid := gen_random_uuid();
    owner_email text := 'scene-editor-test@example.invalid';
    doc jsonb := '{"structure":{"scenes":[{"scene_number":1},{"scene_number":102,"image_prompt":"keep"}]},"subtitles":[{"text":"keep"}]}';
    previous uuid;
    stamp timestamptz;
    upload jsonb;
    result jsonb;
begin
    assert not has_function_privilege('authenticated','public.std_register_scene_editor_upload(uuid,text,timestamptz,jsonb)','execute');
    insert into public.std_projects(id,title,employee_email,status,project_payload,scene_ae_editing)
        values(pid,'Scene editor media',owner_email,'claimed',doc,true);
    insert into public.std_project_scenes(project_id,scene_number) values(pid,1),(pid,102);
    result := public.std_apply_scene_effect_choice(pid,owner_email,array[1],'{"kind":"camera","id":"pan_left","speed":1}');
    assert result->'success'='true'::jsonb, result;
    select updated_at into stamp from public.std_projects where id=pid;
    upload := jsonb_build_object('scene_number',102,'asset_type','video','file_name','scene.mp4','file_size',100,
        'mime_type','video/mp4','metadata',jsonb_build_object('gcs_bucket','fixture','gcs_path','std-projects/'||pid||'/scenes/102/clip.mp4',
        'content_identity',jsonb_build_object('project_id',pid,'scene_number',102,'asset_type','video')));
    assert public.std_register_scene_editor_upload(pid,'other',stamp,upload)->>'error'='not_found';
    assert public.std_register_scene_editor_upload(pid,owner_email,stamp-interval '1 day',upload)->>'error'='stale';
    result := public.std_register_scene_editor_upload(pid,owner_email,stamp,upload);
    assert result->'success'='true'::jsonb, result;
    previous := (result#>>'{asset,id}')::uuid;
    assert public.std_register_scene_editor_upload(pid,owner_email,stamp,upload)->'replayed'='true'::jsonb;
    assert public.std_apply_scene_effect_choice(pid,owner_email,array[102],'{"kind":"camera","id":"pan_left"}')->>'error'='camera_unavailable';
    select updated_at into stamp from public.std_projects where id=pid;
    result := public.std_register_scene_editor_upload(pid,owner_email,stamp,
        jsonb_set(upload,'{metadata,gcs_path}',to_jsonb('std-projects/'||pid||'/scenes/102/new.mp4')));
    assert result->'success'='true'::jsonb, result;
    assert (select status='replaced' from public.std_project_assets where id=previous);
    assert public.std_register_scene_editor_upload(pid,owner_email,stamp,upload)->>'error'='stale';
    select project_payload into doc from public.std_projects where id=pid;
    assert doc#>>'{subtitles,0,text}'='keep' and doc#>>'{structure,scenes,1,image_prompt}'='keep';
    assert doc#>>'{structure,scenes,1,metadata,video_asset_id}'=result#>>'{asset,id}';
end $$;
rollback;
