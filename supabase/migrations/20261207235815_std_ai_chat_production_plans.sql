-- Confirmed setup only. No render/publishing queue or worker can claim these rows.
begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
create table public.std_ai_chat_production_plans (
 id uuid primary key,
 owner_email text not null check(owner_email=lower(owner_email)),
 contract text not null check(contract='ai_chat_full_production_settings/v1'),
 message text not null check(length(message) between 1 and 12000),
 locale text not null check(locale in ('ko','en','vi','th')),
 status text not null default 'setup_confirmed' check(status='setup_confirmed'),
 settings jsonb not null check(jsonb_typeof(settings)='object'),
 settings_sha256 text not null check(settings_sha256 ~ '^[a-f0-9]{64}$'),
 confirmed_at timestamptz not null default now()
);
create index std_ai_chat_production_plan_history on public.std_ai_chat_production_plans(owner_email,confirmed_at desc);
alter table public.std_ai_chat_production_plans enable row level security;
revoke all on public.std_ai_chat_production_plans from public,anon,authenticated;
revoke all on public.std_ai_chat_production_plans from service_role;
grant select,insert on public.std_ai_chat_production_plans to service_role;
comment on table public.std_ai_chat_production_plans is 'Immutable chat production settings. Confirmation is not an execution or publishing entitlement; require a separately authorized orchestration run.';
commit;
