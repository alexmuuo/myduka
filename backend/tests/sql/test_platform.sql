-- Assertions for migration 0013: plans, platform settings, optional audit business.
\set ON_ERROR_STOP on

insert into public.subscriptions (business_id, plan, status)
values ('00000000-0000-0000-0000-000000000b01', 'free', 'trial')
on conflict (business_id) do nothing;

do $$
declare
  v_failed boolean;
begin
  assert (select count(*) from public.plans where code = 'free' and price_monthly = 0 and is_active) = 1,
    'free plan seeded';
  assert (select value from public.platform_settings where key = 'registrations_open') = 'true'::jsonb,
    'registrations open by default';
  assert (select value from public.platform_settings where key = 'default_trial_days') = '14'::jsonb,
    'default trial days';

  -- A subscription cannot point at a plan that does not exist.
  v_failed := false;
  begin
    update public.subscriptions set plan = 'no-such-plan'
     where id = (select id from public.subscriptions limit 1);
  exception when foreign_key_violation then v_failed := true;
  end;
  assert v_failed, 'unknown plan refused';

  -- Plan checks: bad code, negative price, bad currency, zero limit.
  v_failed := false;
  begin insert into public.plans (code, name) values ('Bad Code', 'x');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'bad plan code refused';

  v_failed := false;
  begin insert into public.plans (code, name, price_monthly) values ('neg', 'Neg', -1);
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'negative price refused';

  v_failed := false;
  begin insert into public.plans (code, name, currency) values ('cur', 'Cur', 'kes');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'lowercase currency refused';

  v_failed := false;
  begin insert into public.plans (code, name, max_staff) values ('zero', 'Zero', 0);
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'zero limit refused';

  -- A valid plan can be added and a subscription moved onto it.
  insert into public.plans (code, name, price_monthly, max_branches)
  values ('starter', 'Starter', 1500, 2);
  update public.subscriptions set plan = 'starter'
   where id = (select id from public.subscriptions limit 1);
  assert (select count(*) from public.subscriptions where plan = 'starter') = 1, 'moved to starter';
  update public.subscriptions set plan = 'free' where plan = 'starter';
  delete from public.plans where code = 'starter';

  -- Platform-level audit rows have no business.
  insert into public.business_audit_logs (business_id, action, entity_type)
  values (null, 'platform_settings_updated', 'platform');
  assert (select count(*) from public.business_audit_logs where business_id is null) >= 1,
    'audit without business';

  -- Private to the backend role.
  assert not has_table_privilege('anon', 'public.plans', 'select'), 'anon cannot read plans';
  assert not has_table_privilege('authenticated', 'public.plans', 'select'), 'authed cannot read plans';
  assert not has_table_privilege('anon', 'public.platform_settings', 'select'), 'anon cannot read settings';
  assert not has_table_privilege('authenticated', 'public.platform_settings', 'update'), 'authed cannot write settings';
end $$;

select 'platform tests: OK';
