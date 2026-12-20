begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
-- Preserve every caller's retry ID even when identical creative work is reused.
create table public.std_commerce_request_receipts(
 id uuid primary key,owner_email text not null,connection_id uuid not null references public.std_commerce_connections(id),
 request_id uuid not null references public.std_commerce_video_requests(id),plan_id uuid not null references public.std_ai_chat_production_plans(id),
 preview_sha256 text not null,created_at timestamptz not null default now()
);
create index std_commerce_receipt_request on public.std_commerce_request_receipts(request_id);
create index std_commerce_receipt_connection on public.std_commerce_request_receipts(connection_id);
create index std_commerce_receipt_plan on public.std_commerce_request_receipts(plan_id);
alter table public.std_commerce_request_receipts enable row level security;
revoke all on public.std_commerce_request_receipts from public,anon,authenticated;
grant select,insert on public.std_commerce_request_receipts to service_role;
insert into public.std_commerce_request_receipts(id,owner_email,connection_id,request_id,plan_id,preview_sha256)
select id,owner_email,connection_id,id,plan_id,preview_sha256 from public.std_commerce_video_requests;

create or replace function public.std_commerce_video_enqueue(p_owner text,p_connection uuid,p_product uuid,p_revision bigint,p_variant text,p_id uuid,p_plan uuid,p_plan_hash text,p_preview_hash text,p_creative_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.std_commerce_connections;p public.std_commerce_products;v public.std_commerce_product_versions;plan public.std_ai_chat_production_plans;q public.std_commerce_video_requests;s jsonb;receipt public.std_commerce_request_receipts;
begin
 perform pg_advisory_xact_lock(hashtextextended('commerce-connection:'||p_connection::text,0));
 select * into c from public.std_commerce_connections where id=p_connection and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 if c.revoked_at is not null or c.expires_at<=now() then return jsonb_build_object('error','revoked');end if;
 select * into receipt from public.std_commerce_request_receipts where id=p_id;
 if found then
  if receipt.owner_email<>p_owner or receipt.connection_id<>c.id or receipt.preview_sha256<>p_preview_hash then return jsonb_build_object('error','conflict');end if;
  return jsonb_build_object('id',receipt.request_id,'reused',true);
 end if;
 select * into p from public.std_commerce_products where id=p_product and connection_id=c.id and owner_email=p_owner for update;
 if not found then return jsonb_build_object('error','missing');end if;
 if p.revision<>p_revision then return jsonb_build_object('error','stale');end if;
 select * into v from public.std_commerce_product_versions where product_id=p.id and revision=p_revision;
 select * into plan from public.std_ai_chat_production_plans where id=p_plan and owner_email=p_owner and settings_sha256=p_plan_hash and status='setup_confirmed';
 if not found then return jsonb_build_object('error','invalid');end if;
 s:=plan.settings#>'{script,shopping,product_source}';
 if s->>'contract' is distinct from 'commerce_product_brief/v1' or s->>'connection_id' is distinct from c.id::text or s->>'product_id' is distinct from p.id::text
 or s->>'product_revision' is distinct from p_revision::text or s->>'variant_id' is distinct from p_variant or s->'product' is distinct from v.snapshot
 or plan.settings#>'{script,shopping,paid_voice_review}' is distinct from 'false'::jsonb or plan.settings#>>'{voice,strategy}' is distinct from 'shopping_automatic'
 or plan.settings#>>'{delivery,target}' is distinct from 'render' or plan.settings#>>'{delivery,visibility}' is distinct from 'private'
 or not exists(select 1 from jsonb_array_elements(v.snapshot->'variants') x where x->>'id'=p_variant)
 or not exists(select 1 from jsonb_array_elements(v.snapshot->'assets') x where x->'variant_ids' ? p_variant)
 or p_preview_hash is null or p_preview_hash !~ '^[a-f0-9]{64}$' or p_creative_hash is null or p_creative_hash !~ '^[a-f0-9]{64}$'
 then return jsonb_build_object('error','invalid');end if;
 update public.std_commerce_video_requests set state='cancelled',revision=revision+1,updated_at=clock_timestamp()
 where connection_id=c.id and product_id=p.id and variant_id=p_variant and creative_sha256=p_creative_hash and state<>'cancelled'
 and run_id in (select id from public.std_ai_chat_production_runs where owner_email=p_owner and state='cancelled');
 select * into q from public.std_commerce_video_requests where connection_id=c.id and product_id=p.id and variant_id=p_variant and creative_sha256=p_creative_hash and state<>'cancelled';
 if found then
  insert into public.std_commerce_request_receipts(id,owner_email,connection_id,request_id,plan_id,preview_sha256) values(p_id,p_owner,c.id,q.id,p_plan,p_preview_hash);
  return jsonb_build_object('id',q.id,'reused',true);
 end if;
 if (select count(*) from public.std_commerce_video_requests where connection_id=c.id and state='queued')>=100 then return jsonb_build_object('error','limit');end if;
 insert into public.std_commerce_video_requests(id,owner_email,connection_id,product_id,product_revision,variant_id,plan_id,plan_sha256,preview_sha256,creative_sha256)
 values(p_id,p_owner,c.id,p.id,p_revision,p_variant,p_plan,p_plan_hash,p_preview_hash,p_creative_hash) returning * into q;
 insert into public.std_commerce_request_receipts(id,owner_email,connection_id,request_id,plan_id,preview_sha256) values(p_id,p_owner,c.id,q.id,p_plan,p_preview_hash);
 return jsonb_build_object('id',q.id,'reused',false);
end $$;
revoke all on function public.std_commerce_video_enqueue(text,uuid,uuid,bigint,text,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.std_commerce_video_enqueue(text,uuid,uuid,bigint,text,uuid,uuid,text,text,text) to service_role;
commit;
