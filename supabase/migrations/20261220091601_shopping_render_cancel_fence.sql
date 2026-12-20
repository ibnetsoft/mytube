begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
-- Queue insertion/claim cannot race a cancelled shopping run into new rendering.
-- All legacy queues without this opt-in marker return without touching a run.
create function public.std_shopping_render_fence()
returns trigger language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; a public.std_project_assets;
begin
 if new.metadata->>'shopping_production_run_id' is null or new.status not in ('pending','rendering') then return new;end if;
 select * into r from public.std_ai_chat_production_runs where id=(new.metadata->>'shopping_production_run_id')::uuid for share;
 if not found or r.cancel_requested or r.state not in ('queued','running') or r.stage not in ('postproduction','render')
 or r.owner_email is distinct from new.email or r.project_id::text is distinct from new.metadata->>'std_web_project_id'
 or r.render_job_id::text is distinct from new.metadata->>'ae_mouth_job_id' or r.voice_review->>'paid_voice_review' is distinct from 'false'
 then raise exception 'Shopping render authority changed';end if;
 select * into a from public.std_project_assets where id=r.render_job_id and project_id=r.project_id;
 if not found or a.metadata->>'kind' is distinct from 'shopping_render' or a.metadata->>'production_run_id' is distinct from r.id::text
 or a.metadata->>'remote_task_id' is distinct from new.id::text or a.metadata->>'voice_sha256' is distinct from r.voice_sha256
 then raise exception 'Shopping render source changed';end if;
 return new;
end $$;
create trigger std_shopping_render_fence before insert or update of status on public.remote_render_queue for each row execute function public.std_shopping_render_fence();
revoke all on function public.std_shopping_render_fence() from public,anon,authenticated;
grant execute on function public.std_shopping_render_fence() to service_role;
commit;
