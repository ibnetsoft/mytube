begin;
set local statement_timeout='5s';
do $$
declare
    pid uuid:=gen_random_uuid(); owner_name text:='panels-fixture@example.invalid';
    project_at timestamptz; scene_at timestamptz; result jsonb; rev uuid; cleared uuid;
    plan jsonb:='{"version":1,"panels":[{"id":"p1","name":"face","crop":{"x":0,"y":0,"w":0.5,"h":0.5},"frame":{"x":0,"y":0,"w":0.5,"h":0.5},"fit":"contain","start":0}],"caption":"","captionStart":0}';
    signature text:='public.std_save_scene_panels(uuid,text,integer,uuid,timestamptz,timestamptz,jsonb,text,text)';
begin
    assert not has_function_privilege('anon',signature,'execute');
    assert not has_function_privilege('authenticated',signature,'execute');
    assert has_function_privilege('service_role',signature,'execute');
    insert into public.std_projects(id,title,employee_email,status,scene_ae_editing,project_payload)
        values(pid,'Scene panels fixture',owner_name,'claimed',true,'{}') returning updated_at into project_at;
    insert into public.std_project_scenes(project_id,scene_number,metadata) values(pid,1,'{"other":42}') returning updated_at into scene_at;
    assert public.std_save_scene_panels(pid,'different',1,null,project_at,scene_at,plan,'image',repeat('a',64))->>'error'='missing';
    result:=public.std_save_scene_panels(pid,owner_name,1,null,project_at,scene_at,plan,'image',repeat('a',64));
    assert result->'success'='true'; rev:=(result->>'revision')::uuid;
    assert rev is not null;
    assert (select metadata->'other'='42' and metadata->'scene_panel_composition'=plan from public.std_project_scenes where project_id=pid and scene_number=1);
    assert public.std_save_scene_panels(pid,owner_name,1,null,project_at,scene_at,plan,'image',repeat('a',64))->>'revision'=rev::text;
    assert public.std_save_scene_panels(pid,owner_name,1,null,project_at,scene_at,null,null,null)->>'error'='stale';
    -- The generic scene editor submits the rest of the metadata as a replacement.
    update public.std_project_scenes set metadata='{"other":43,"scene_panel_composition":{"version":99}}'
        where project_id=pid and scene_number=1;
    assert (select metadata->'other'='43' and metadata->'scene_panel_composition'=plan and metadata->>'panel_composition_revision'=rev::text from public.std_project_scenes where project_id=pid and scene_number=1);
    select updated_at into project_at from public.std_projects where id=pid;
    select updated_at into scene_at from public.std_project_scenes where project_id=pid and scene_number=1;
    result:=public.std_save_scene_panels(pid,owner_name,1,rev,project_at,scene_at,null,null,null);
    assert result->'success'='true'; cleared:=(result->>'revision')::uuid;
    assert cleared is not null and cleared<>rev;
    update public.std_project_scenes set metadata=jsonb_build_object('other',44,'scene_panel_composition',plan,'panel_composition_revision',rev)
        where project_id=pid and scene_number=1;
    assert (select metadata->'other'='44' and not(metadata?'scene_panel_composition') and metadata->>'panel_composition_revision'=cleared::text from public.std_project_scenes where project_id=pid and scene_number=1);
    update public.std_projects set status='approved' where id=pid;
    assert public.std_save_scene_panels(pid,owner_name,1,cleared,project_at,scene_at,plan,'image',repeat('a',64))->>'error'='locked';
end $$;
rollback;
