-- Known disposable project only; all metadata and fixture changes roll back.
begin;
set local statement_timeout='8s';
do $$
declare pidv uuid:='f04642b9-d68b-5aa1-bac3-684d4e83e436';scene_id uuid;owner text;original jsonb;source jsonb;asset jsonb;
 rid uuid:=gen_random_uuid();artifact uuid:=gen_random_uuid();claim jsonb;after_id uuid:='8815dabd-41d0-4749-b79b-5dd92e5d119c';before_id uuid:='bf5bef05-992e-49e4-a821-cc521514c45d';
begin
 select p.employee_email into owner from public.std_projects p where p.id=pidv and p.title like '[AE 테스트]%';assert owner is not null;
 select s.id,s.metadata into scene_id,original from public.std_project_scenes s where s.project_id=pidv and scene_number=1;
 assert original->>'video_asset_id'=after_id::text;
 select metadata into asset from public.std_project_assets where id=after_id;
 select metadata->'scene_directed_preview' into source from public.std_project_assets where id=before_id;
 insert into public.std_ai_chat_workers(id,label) values('media-fixture-worker','Fixture') on conflict(id) do nothing;
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email) values('media-fixture-worker',owner) on conflict do nothing;
 perform public.std_ai_chat_enqueue(owner,rid,'transactional media fence check','scene_edit',jsonb_build_object('project_id',pidv,'scene_number',1),jsonb_build_object('draft_revision',original->'scene_ae_draft'->>'revision'));
 claim:=public.std_ai_chat_claim('media-fixture-worker');assert claim->>'id'=rid::text;
 perform public.std_ai_chat_publish(rid,'media-fixture-worker',(claim->>'lease_token')::uuid,1,'working',jsonb_build_object('tasks',jsonb_build_object(rid::text,jsonb_build_object('_attempt_id',artifact))), '{}',null,null);
 update public.std_project_assets set metadata=asset||jsonb_build_object('ai_chat_request_id',rid,'ai_chat_attempt_id',artifact,'source_draft_revision',original->'scene_ae_draft'->>'revision') where id=after_id;
 update public.std_project_scenes set metadata=original||jsonb_build_object('video_asset_id',before_id,'director_visual_preview',source) where id=scene_id;
 update public.std_project_scenes set metadata=original where id=scene_id; -- Valid live lease/artifact.
 perform public.std_ai_chat_control(owner,rid,1,'cancel');
 update public.std_project_scenes set metadata=original||jsonb_build_object('video_asset_id',before_id,'director_visual_preview',source) where id=scene_id;
 begin
  update public.std_project_scenes set metadata=original where id=scene_id;
  raise exception 'Cancelled video was unexpectedly selected';
 exception when sqlstate '55000' then null;
 end;
end $$;
rollback;
