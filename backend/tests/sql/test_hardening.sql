-- Assertions for migration 0015: create_business honours the registrations switch.
\set ON_ERROR_STOP on

do $$
declare
  v_id uuid;
  v_failed boolean := false;
  v_days integer;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
  insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1') on conflict do nothing;

  -- Open: works, and uses the platform trial length.
  update public.platform_settings set value = '9'::jsonb where key = 'default_trial_days';
  v_id := public.create_business('Hardening Open', 'hardening-open', null, null);
  select (trial_ends_at::date - current_date) into v_days from public.subscriptions where business_id = v_id;
  assert v_days between 8 and 9, 'trial length comes from platform settings';

  -- Closed: refused, and nothing is created.
  update public.platform_settings set value = 'false'::jsonb where key = 'registrations_open';
  begin
    perform public.create_business('Hardening Closed', 'hardening-closed', null, null);
  exception when others then v_failed := true;
  end;
  assert v_failed, 'closed registrations refuse create_business';
  assert not exists (select 1 from public.businesses where slug = 'hardening-closed'), 'nothing created when closed';

  -- Put the settings back.
  update public.platform_settings set value = 'true'::jsonb where key = 'registrations_open';
  update public.platform_settings set value = '14'::jsonb where key = 'default_trial_days';

  assert not has_function_privilege('anon', 'public.create_business(text,text,text,text)', 'execute'),
    'anon cannot call create_business';
  assert has_function_privilege('authenticated', 'public.create_business(text,text,text,text)', 'execute'),
    'signed-in users can call create_business';
end $$;

-- Migration 0017: categories carry a colour and an icon, as the model expects.
do $$
begin
  assert exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'categories' and column_name = 'color'),
    'categories.color exists';
  assert exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'categories' and column_name = 'icon'),
    'categories.icon exists';
end $$;

-- 0018: delivery person columns exist on online_orders
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'online_orders'
                    and column_name = 'delivery_person_phone') then
    raise exception 'FAIL: online_orders.delivery_person_phone missing';
  end if;
end $$;
