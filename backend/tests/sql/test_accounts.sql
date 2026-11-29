-- Assertion tests for storefront customer accounts (migration 0008).
-- Runs after the order tests; it only adds customers, credentials and
-- addresses, and touches no order counts.
\set ON_ERROR_STOP on

do $$
declare
  v_a constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_b constant uuid := '00000000-0000-0000-0000-000000000b02';
  v_c1 uuid; v_c2 uuid; v_c3 uuid; v_other uuid; v_order uuid;
begin
  insert into public.businesses (id, name, slug) values (v_b, 'Other Ltd', 'other');

  insert into public.customers (business_id, full_name, email, phone)
    values (v_a, 'Jane', 'jane@x.com', '254711000001') returning id into v_c1;
  insert into public.customer_credentials (customer_id, business_id, login_phone, login_email, password_hash)
    values (v_c1, v_a, '254711000001', 'jane@x.com', 'hash');

  -- Same phone twice in one shop is refused.
  begin
    insert into public.customers (business_id, full_name, phone) values (v_a, 'Clone', '254711000001') returning id into v_c2;
    insert into public.customer_credentials (customer_id, business_id, login_phone, password_hash)
      values (v_c2, v_a, '254711000001', 'hash');
    assert false, 'duplicate phone accepted';
  exception when unique_violation then null;
  end;

  -- Same email twice in one shop is refused.
  begin
    insert into public.customers (business_id, full_name, phone) values (v_a, 'Clone', '254711000002') returning id into v_c2;
    insert into public.customer_credentials (customer_id, business_id, login_phone, login_email, password_hash)
      values (v_c2, v_a, '254711000002', 'jane@x.com', 'hash');
    assert false, 'duplicate email accepted';
  exception when unique_violation then null;
  end;

  -- Emails are stored lower-case.
  begin
    insert into public.customers (business_id, full_name, phone) values (v_a, 'Upper', '254711000003') returning id into v_c2;
    insert into public.customer_credentials (customer_id, business_id, login_phone, login_email, password_hash)
      values (v_c2, v_a, '254711000003', 'Upper@X.com', 'hash');
    assert false, 'upper-case email accepted';
  exception when check_violation then null;
  end;

  -- Accounts without an email do not collide with each other.
  insert into public.customers (business_id, full_name, phone) values (v_a, 'No mail 1', '254711000004') returning id into v_c2;
  insert into public.customer_credentials (customer_id, business_id, login_phone, password_hash)
    values (v_c2, v_a, '254711000004', 'hash');
  insert into public.customers (business_id, full_name, phone) values (v_a, 'No mail 2', '254711000005') returning id into v_c3;
  insert into public.customer_credentials (customer_id, business_id, login_phone, password_hash)
    values (v_c3, v_a, '254711000005', 'hash');

  -- The same person can hold a separate account at another shop.
  insert into public.customers (business_id, full_name, email, phone)
    values (v_b, 'Jane', 'jane@x.com', '254711000001') returning id into v_other;
  insert into public.customer_credentials (customer_id, business_id, login_phone, login_email, password_hash)
    values (v_other, v_b, '254711000001', 'jane@x.com', 'other hash');
  assert (select count(*) from public.customer_credentials where login_phone = '254711000001') = 2,
    'one account per shop';

  -- Credentials cannot point at a customer of another business.
  insert into public.customers (business_id, full_name, phone)
    values (v_a, 'No credentials yet', '254711000006') returning id into v_c2;
  begin
    insert into public.customer_credentials (customer_id, business_id, login_phone, password_hash)
      values (v_c2, v_b, '254711009999', 'hash');
    assert false, 'credentials crossed businesses';
  exception when foreign_key_violation then null;
  end;

  -- Deleting a customer removes their credentials.
  delete from public.customers where id = v_c3;
  assert not exists (select 1 from public.customer_credentials where customer_id = v_c3), 'credentials cascade';

  -- Only one default address per customer.
  insert into public.customer_addresses (business_id, customer_id, recipient_name, phone, address_line, is_default)
    values (v_a, v_c1, 'Jane', '254711000001', 'Ngong Rd', true);
  insert into public.customer_addresses (business_id, customer_id, recipient_name, phone, address_line, is_default)
    values (v_a, v_c1, 'Jane', '254711000001', 'Moi Ave', false);
  begin
    insert into public.customer_addresses (business_id, customer_id, recipient_name, phone, address_line, is_default)
      values (v_a, v_c1, 'Jane', '254711000001', 'Kenyatta Ave', true);
    assert false, 'two default addresses accepted';
  exception when unique_violation then null;
  end;

  -- An address cannot belong to a customer of another business.
  begin
    insert into public.customer_addresses (business_id, customer_id, recipient_name, phone, address_line)
      values (v_b, v_c1, 'Jane', '254711000001', 'Elsewhere');
    assert false, 'address crossed businesses';
  exception when foreign_key_violation then null;
  end;

  -- An order can be linked to a customer of its own business only.
  select id into v_order from public.online_orders where order_number = 'ON-000002';
  update public.online_orders set customer_id = v_c1 where id = v_order;
  assert (select customer_id from public.online_orders where id = v_order) = v_c1, 'order linked';
  begin
    update public.online_orders set customer_id = v_other where id = v_order;
    assert false, 'order linked to a customer of another business';
  exception when foreign_key_violation then null;
  end;
  update public.online_orders set customer_id = null where id = v_order;
end;
$$;

-- Passwords are not reachable from the browser roles.
do $$
begin
  assert (select relrowsecurity from pg_class where oid = 'public.customer_credentials'::regclass),
    'row level security is on';
  assert not has_table_privilege('anon', 'public.customer_credentials', 'select'), 'anon can read credentials';
  assert not has_table_privilege('authenticated', 'public.customer_credentials', 'select'), 'authenticated can read credentials';
  assert not has_table_privilege('authenticated', 'public.customer_credentials', 'insert'), 'authenticated can write credentials';
  assert not has_table_privilege('authenticated', 'public.customer_credentials', 'update'), 'authenticated can update credentials';
  assert not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'customers' and column_name like '%password%'
  ), 'password column on customers';
end;
$$;

-- Reset email throttle (migration 0010): the claim UPDATE succeeds once, then
-- is refused until the interval has passed.
do $$
declare
  v_a constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_id uuid; v_first int; v_second int; v_after int;
begin
  select customer_id into v_id from public.customer_credentials
   where business_id = v_a and login_email = 'jane@x.com';
  assert v_id is not null, 'seed credential missing';

  with c as (
    update public.customer_credentials set reset_requested_at = now()
     where customer_id = v_id and business_id = v_a
       and (reset_requested_at is null or reset_requested_at < now() - interval '5 minutes')
    returning 1) select count(*) into v_first from c;
  with c as (
    update public.customer_credentials set reset_requested_at = now()
     where customer_id = v_id and business_id = v_a
       and (reset_requested_at is null or reset_requested_at < now() - interval '5 minutes')
    returning 1) select count(*) into v_second from c;
  assert v_first = 1, 'first reset claim should succeed';
  assert v_second = 0, 'second reset claim inside the interval should be refused';

  update public.customer_credentials set reset_requested_at = now() - interval '6 minutes'
   where customer_id = v_id and business_id = v_a;
  with c as (
    update public.customer_credentials set reset_requested_at = now()
     where customer_id = v_id and business_id = v_a
       and (reset_requested_at is null or reset_requested_at < now() - interval '5 minutes')
    returning 1) select count(*) into v_after from c;
  assert v_after = 1, 'claim should work again after the interval';
end;
$$;

-- Owner switch for accounts (migration 0011): on by default, can be turned off.
do $$
declare v_a constant uuid := '00000000-0000-0000-0000-000000000b01';
begin
  assert (select allow_customer_accounts from public.storefront_settings where business_id = v_a),
    'accounts are on by default';
  update public.storefront_settings set allow_customer_accounts = false where business_id = v_a;
  assert not (select allow_customer_accounts from public.storefront_settings where business_id = v_a),
    'switch can be turned off';
  update public.storefront_settings set allow_customer_accounts = true where business_id = v_a;
end;
$$;
