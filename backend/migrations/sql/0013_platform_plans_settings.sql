-- ============================================================
-- 0013: Platform plans and settings (Super Admin)
--
-- Run in the Supabase SQL editor (or any psql session) after 0012.
-- Safe to run twice.
--
--   plans              the plans a business can be on; only "free" is seeded,
--                      the platform owner adds the rest and sets the prices.
--   platform_settings  small key/value table for platform-wide switches.
--   business_audit_logs.business_id becomes optional so platform-level
--                      changes (a plan, a setting) can be recorded too.
-- Both new tables are private to the backend role, like the stock functions.
-- ============================================================

create table if not exists public.plans (
  code text primary key
    check (length(code) <= 40 and code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) between 1 and 80),
  description text check (description is null or length(description) <= 300),
  price_monthly numeric(12, 2) not null default 0 check (price_monthly >= 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  max_branches integer check (max_branches is null or max_branches > 0),
  max_staff integer check (max_staff is null or max_staff > 0),
  max_products integer check (max_products is null or max_products > 0),
  trial_days integer not null default 14 check (trial_days between 0 and 365),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.plans (code, name, description, price_monthly, sort_order)
values ('free', 'Free', 'Default plan for new businesses.', 0, 0)
on conflict (code) do nothing;

-- Any plan already used by a subscription gets a row, so the link below holds.
insert into public.plans (code, name)
select distinct s.plan, initcap(s.plan)
  from public.subscriptions s
 where s.plan ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(s.plan) <= 40
on conflict (code) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'subscriptions_plan_fkey'
  ) then
    alter table public.subscriptions
      add constraint subscriptions_plan_fkey
      foreign key (plan) references public.plans (code) on update cascade;
  end if;
end $$;

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.platform_settings (key, value) values
  ('registrations_open', 'true'::jsonb),
  ('default_trial_days', '14'::jsonb),
  ('support_email', '""'::jsonb),
  ('support_phone', '""'::jsonb)
on conflict (key) do nothing;

alter table public.business_audit_logs alter column business_id drop not null;

alter table public.plans enable row level security;
alter table public.platform_settings enable row level security;
revoke all on public.plans from anon, authenticated;
revoke all on public.platform_settings from anon, authenticated;
