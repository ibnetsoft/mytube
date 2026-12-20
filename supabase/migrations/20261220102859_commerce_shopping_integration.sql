begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

create table public.std_commerce_connections(
 id uuid primary key,owner_email text not null,external_store_id text not null,label text not null,
 token_sha256 text not null unique check(token_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),expires_at timestamptz not null,revoked_at timestamptz
);
create unique index std_commerce_active_store on public.std_commerce_connections(owner_email,external_store_id) where revoked_at is null;
create index std_commerce_owner_connections on public.std_commerce_connections(owner_email,created_at desc);
create table public.std_commerce_products(
 id uuid primary key default gen_random_uuid(),connection_id uuid not null references public.std_commerce_connections(id),owner_email text not null,
 external_id text not null,name text not null,revision bigint not null check(revision>0),sha256 text not null,
 updated_at timestamptz not null default now(),unique(connection_id,external_id)
);
create index std_commerce_product_list on public.std_commerce_products(connection_id,updated_at desc);
create table public.std_commerce_product_versions(
 product_id uuid not null references public.std_commerce_products(id),revision bigint not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=300000),sha256 text not null,
 created_at timestamptz not null default now(),primary key(product_id,revision)
);
-- A stable external asset ID cannot later identify different source bytes.
create table public.std_commerce_source_identities(
 connection_id uuid not null references public.std_commerce_connections(id),asset_id text not null,sha256 text not null,url text not null,
 primary key(connection_id,asset_id)
);
create table public.std_commerce_video_requests(
 id uuid primary key,owner_email text not null,connection_id uuid not null references public.std_commerce_connections(id),
 product_id uuid not null,product_revision bigint not null,variant_id text not null,
 plan_id uuid not null unique references public.std_ai_chat_production_plans(id),plan_sha256 text not null,preview_sha256 text not null,creative_sha256 text not null,
 state text not null default 'queued' check(state in ('queued','dispatched','cancelled','failed')),
 detail text not null default '제작 슬롯·워커 준비 대기',
 revision bigint not null default 1,run_id uuid unique references public.std_ai_chat_production_runs(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(product_id,product_revision) references public.std_commerce_product_versions(product_id,revision)
);
create unique index std_commerce_video_content on public.std_commerce_video_requests(connection_id,product_id,variant_id,creative_sha256) where state<>'cancelled';
create index std_commerce_video_queue on public.std_commerce_video_requests(created_at) where state='queued';
create index std_commerce_video_list on public.std_commerce_video_requests(connection_id,created_at desc);
create index std_commerce_video_source_version on public.std_commerce_video_requests(product_id,product_revision);

alter table public.std_commerce_connections enable row level security;
alter table public.std_commerce_products enable row level security;
alter table public.std_commerce_product_versions enable row level security;
alter table public.std_commerce_source_identities enable row level security;
alter table public.std_commerce_video_requests enable row level security;
revoke all on public.std_commerce_connections,public.std_commerce_products,public.std_commerce_product_versions,public.std_commerce_source_identities,public.std_commerce_video_requests from public,anon,authenticated;
grant select,insert,update on public.std_commerce_connections,public.std_commerce_products,public.std_commerce_product_versions,public.std_commerce_source_identities,public.std_commerce_video_requests to service_role;

create function public.std_commerce_product_save(p_owner text,p_connection uuid,p_expected bigint,p_product jsonb,p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.std_commerce_connections;p public.std_commerce_products;a jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('commerce-connection:'||p_connection::text,0));
 select * into c from public.std_commerce_connections where id=p_connection and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 if c.revoked_at is not null or c.expires_at<=now() then return jsonb_build_object('error','revoked');end if;
 if p_expected is null or p_expected<0 or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_product->>'contract' is distinct from 'commerce_product/v1'
 or coalesce(length(p_product->>'external_id'),0) not between 1 and 160 or coalesce(length(p_product->>'name'),0) not between 1 and 300
 or jsonb_typeof(p_product->'variants') is distinct from 'array' or jsonb_typeof(p_product->'assets') is distinct from 'array'
 or octet_length(p_product::text)>300000 then return jsonb_build_object('error','invalid');end if;
 select * into p from public.std_commerce_products where connection_id=c.id and external_id=p_product->>'external_id' for update;
 if found then
  -- Lost-response retry is safe even if the caller still has the preceding revision.
  if p.sha256=p_hash then return jsonb_build_object('id',p.id,'revision',p.revision,'unchanged',true);end if;
  if p.revision<>p_expected then return jsonb_build_object('error','stale');end if;
 else
  if p_expected<>0 then return jsonb_build_object('error','stale');end if;
 end if;
 for a in select value from jsonb_array_elements(p_product->'assets') loop
  if exists(select 1 from public.std_commerce_source_identities where connection_id=c.id and asset_id=a->>'id' and sha256<>a->>'sha256') then return jsonb_build_object('error','source');end if;
 end loop;
 if p.id is null then
  insert into public.std_commerce_products(connection_id,owner_email,external_id,name,revision,sha256)
  values(c.id,p_owner,p_product->>'external_id',p_product->>'name',1,p_hash) returning * into p;
 else
  update public.std_commerce_products set revision=revision+1,name=p_product->>'name',sha256=p_hash,updated_at=clock_timestamp() where id=p.id returning * into p;
 end if;
 insert into public.std_commerce_product_versions(product_id,revision,snapshot,sha256) values(p.id,p.revision,p_product,p_hash);
 insert into public.std_commerce_source_identities(connection_id,asset_id,sha256,url)
 select c.id,value->>'id',value->>'sha256',value->>'url' from jsonb_array_elements(p_product->'assets')
 on conflict(connection_id,asset_id) do update set url=excluded.url;
 return jsonb_build_object('id',p.id,'revision',p.revision,'unchanged',false);
end $$;

create function public.std_commerce_video_enqueue(p_owner text,p_connection uuid,p_product uuid,p_revision bigint,p_variant text,p_id uuid,p_plan uuid,p_plan_hash text,p_preview_hash text,p_creative_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.std_commerce_connections;p public.std_commerce_products;v public.std_commerce_product_versions;plan public.std_ai_chat_production_plans;q public.std_commerce_video_requests;s jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('commerce-connection:'||p_connection::text,0));
 select * into c from public.std_commerce_connections where id=p_connection and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 if c.revoked_at is not null or c.expires_at<=now() then return jsonb_build_object('error','revoked');end if;
 select * into q from public.std_commerce_video_requests where id=p_id;
 if found then
  if q.owner_email<>p_owner or q.connection_id<>c.id or q.preview_sha256<>p_preview_hash then return jsonb_build_object('error','conflict');end if;
  return jsonb_build_object('id',q.id,'reused',true);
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
 if found then return jsonb_build_object('id',q.id,'reused',true);end if;
 if (select count(*) from public.std_commerce_video_requests where connection_id=c.id and state='queued')>=100 then return jsonb_build_object('error','limit');end if;
 insert into public.std_commerce_video_requests(id,owner_email,connection_id,product_id,product_revision,variant_id,plan_id,plan_sha256,preview_sha256,creative_sha256)
 values(p_id,p_owner,c.id,p.id,p_revision,p_variant,p_plan,p_plan_hash,p_preview_hash,p_creative_hash) returning * into q;
 return jsonb_build_object('id',q.id,'reused',false);
end $$;

create function public.std_commerce_video_admit()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.std_commerce_video_requests;c public.std_commerce_connections;result jsonb;admitted integer:=0;
begin
 for q in select * from public.std_commerce_video_requests where state='queued' order by created_at limit 50 loop
  if not pg_try_advisory_xact_lock(hashtextextended('commerce-connection:'||q.connection_id::text,0)) then continue;end if;
  select * into q from public.std_commerce_video_requests where id=q.id and state='queued' for update skip locked;
  if not found then continue;end if;
  select * into c from public.std_commerce_connections where id=q.connection_id and owner_email=q.owner_email;
  if not found or c.revoked_at is not null or c.expires_at<=now() then
   update public.std_commerce_video_requests set state='cancelled',revision=revision+1,updated_at=clock_timestamp() where id=q.id;continue;
  end if;
  -- Use the existing owner lock/active-run and worker checks; never bypass or
  -- cancel a longform run to make room for catalog work.
  if not pg_try_advisory_xact_lock(hashtextextended('chat-production:'||q.owner_email,0)) then continue;end if;
  result:=public.std_shopping_production_start(q.owner_email,q.plan_id,q.plan_sha256);
  if result ? 'error' then
   update public.std_commerce_video_requests set
    state=case when result->>'error' in ('busy','worker') then 'queued' else 'failed' end,
    detail=case result->>'error' when 'busy' then '다른 제작 완료 대기' when 'worker' then '연결된 제작 워커 준비 대기' else '확정 상품·제작 설정 연결을 확인하세요.' end,
    updated_at=clock_timestamp() where id=q.id;
   continue;
  end if;
  update public.std_commerce_video_requests set state='dispatched',detail='AIR Studio 제작 접수 완료',run_id=(result->>'id')::uuid,revision=revision+1,updated_at=clock_timestamp() where id=q.id;
  admitted:=admitted+1;
  if admitted>=8 then exit;end if;
 end loop;
 return jsonb_build_object('admitted',admitted);
end $$;

create function public.std_commerce_video_control(p_owner text,p_connection uuid,p_id uuid,p_revision bigint,p_run_revision integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.std_commerce_video_requests;result jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('commerce-connection:'||p_connection::text,0));
 if not exists(select 1 from public.std_commerce_connections where id=p_connection and owner_email=p_owner and revoked_at is null and expires_at>now()) then return jsonb_build_object('error','missing');end if;
 select * into q from public.std_commerce_video_requests where id=p_id and connection_id=p_connection and owner_email=p_owner for update;
 if not found then return jsonb_build_object('error','missing');end if;
 if p_revision is null or q.revision<>p_revision then return jsonb_build_object('error','stale');end if;
 if p_action is null or p_action not in ('cancel','retry') then return jsonb_build_object('error','invalid');end if;
 if q.run_id is null then
  if p_action='cancel' and q.state in ('queued','failed') then
   update public.std_commerce_video_requests set state='cancelled',detail='제작 접수 취소',revision=revision+1,updated_at=clock_timestamp() where id=q.id;
  elsif p_action='retry' and q.state='failed' then
   update public.std_commerce_video_requests set state='queued',detail='제작 접수 재시도 대기',revision=revision+1,updated_at=clock_timestamp() where id=q.id;
  else return jsonb_build_object('error','invalid');end if;
 else
  if p_run_revision is null then return jsonb_build_object('error','stale');end if;
  result:=public.std_shopping_production_control(p_owner,q.run_id,p_run_revision,p_action);
  if result ? 'error' then return result;end if;
  update public.std_commerce_video_requests set state=case when p_action='cancel' then 'cancelled' else state end,revision=revision+1,updated_at=clock_timestamp() where id=q.id;
 end if;
 return jsonb_build_object('success',true);
end $$;

create function public.std_commerce_revoke(p_owner text,p_connection uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('commerce-connection:'||p_connection::text,0));
 update public.std_commerce_connections set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=p_connection and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 update public.std_commerce_video_requests set state='cancelled',detail='상품 연동 해제로 접수 취소',revision=revision+1,updated_at=clock_timestamp() where connection_id=p_connection and state in ('queued','failed');
 return jsonb_build_object('success',true);
end $$;

create function public.std_commerce_source_locations(p_owner text,p_connection uuid,p_product uuid,p_revision bigint,p_variant text)
returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',a.value->>'id','sha256',a.value->>'sha256','url',s.url)),'[]'::jsonb)
 from public.std_commerce_product_versions v
 join public.std_commerce_products p on p.id=v.product_id and p.owner_email=p_owner and p.connection_id=p_connection
 join public.std_commerce_connections c on c.id=p.connection_id and c.owner_email=p_owner
 cross join lateral jsonb_array_elements(v.snapshot->'assets') a
 join public.std_commerce_source_identities s on s.connection_id=c.id and s.asset_id=a.value->>'id' and s.sha256=a.value->>'sha256'
 where v.product_id=p_product and v.revision=p_revision and a.value->'variant_ids' ? p_variant
$$;

revoke all on function public.std_commerce_product_save(text,uuid,bigint,jsonb,text),public.std_commerce_video_enqueue(text,uuid,uuid,bigint,text,uuid,uuid,text,text,text),public.std_commerce_video_admit(),public.std_commerce_video_control(text,uuid,uuid,bigint,integer,text),public.std_commerce_revoke(text,uuid),public.std_commerce_source_locations(text,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.std_commerce_product_save(text,uuid,bigint,jsonb,text),public.std_commerce_video_enqueue(text,uuid,uuid,bigint,text,uuid,uuid,text,text,text),public.std_commerce_video_admit(),public.std_commerce_video_control(text,uuid,uuid,bigint,integer,text),public.std_commerce_revoke(text,uuid),public.std_commerce_source_locations(text,uuid,uuid,bigint,text) to service_role;
commit;
