alter table public.std_ai_chat_requests add column reply_locale text not null default 'ko' check(reply_locale in ('ko','en','vi','th'));

-- Keep the legacy queue API available to already open clients. The owner-thread
-- lock makes locale selection atomic with insertion and immutable on retransmit.
create function public.std_ai_chat_enqueue_localized(p_owner text,p_id uuid,p_message text,p_mode text,p_context jsonb,p_receipt jsonb,p_locale text,p_parent uuid default null,p_action jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare prior public.std_ai_chat_requests%rowtype; result jsonb;
begin
 if p_locale is null or p_locale not in ('ko','en','vi','th') then return jsonb_build_object('error','invalid'); end if;
 insert into public.std_ai_chat_threads(owner_email) values(p_owner) on conflict(owner_email) do nothing;
 perform 1 from public.std_ai_chat_threads where owner_email=p_owner for update;
 select * into prior from public.std_ai_chat_requests where id=p_id for update;
 if found and (prior.owner_email<>p_owner or prior.reply_locale<>p_locale) then return jsonb_build_object('error','identity'); end if;
 result:=public.std_ai_chat_enqueue(p_owner,p_id,p_message,p_mode,p_context,p_receipt,p_parent,p_action);
 if not result ? 'error' and prior.id is null then
  update public.std_ai_chat_requests set reply_locale=p_locale where id=p_id and owner_email=p_owner;
 end if;
 return result;
end $$;
revoke all on function public.std_ai_chat_enqueue_localized(text,uuid,text,text,jsonb,jsonb,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.std_ai_chat_enqueue_localized(text,uuid,text,text,jsonb,jsonb,text,uuid,jsonb) to service_role;
