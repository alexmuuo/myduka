-- Assertion tests for place_online_order and the reservation rules.
-- (UUIDs are literal: psql variables are not expanded inside $$ bodies.)
-- Each block raises (and the run fails) if an expectation is not met.
\set ON_ERROR_STOP on

-- Place a successful order: 3 maize at the FEFO batch price (120) + 1 fertiliser.
do $$
declare
  v_id uuid;
begin
  v_id := public.place_online_order(
    '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-00000000b0b1', 'Jane', '254700000001', null, 'pickup', null, null, null, 'hi',
    jsonb_build_array(
      jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 3),
      jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a02', 'quantity', 1)));

  assert (select order_number from public.online_orders where id = v_id) = 'ON-000001', 'order number';
  assert (select order_status from public.online_orders where id = v_id) = 'pending', 'status';
  assert (select total_amount from public.online_orders where id = v_id) = 2560.00, 'total uses batch prices';
  assert (select unit_price from public.online_order_items where order_id = v_id and product_id = '00000000-0000-0000-0000-000000000a01') = 120.00, 'FEFO price';
  assert (select count(*) from public.stock_reservations where order_id = v_id and status = 'active') = 2, 'reservations';
  assert (select amount from public.online_order_payments where order_id = v_id) = 2560.00, 'payment row';
  assert (select payment_status from public.online_order_payments where order_id = v_id) = 'pending', 'payment pending';
  assert (select count(*) from public.order_status_history where order_id = v_id and previous_status is null) = 1, 'history';
  -- Batches are not touched until the owner confirms.
  assert (select sum(quantity_remaining) from public.stock_batches where product_id = '00000000-0000-0000-0000-000000000a01') = 15, 'batches untouched';
  assert (select quantity from public.branch_product_stock where product_id = '00000000-0000-0000-0000-000000000a01') = 15, 'stock untouched';
end;
$$;

-- Each failure must raise a customer-safe 'ORDER: ' message and leave no trace.
create temp table expected_failures (label text, args jsonb, expected text);
-- args: [customer_name, phone, fulfillment, address, items]
insert into expected_failures values
  ('oversell fertiliser (already reserved)', jsonb_build_array('Bob','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a02', 'quantity', 1))), 'ORDER: Not enough stock%'),
  ('product with no stock', jsonb_build_array('Bob','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a03', 'quantity', 1))), 'ORDER: Not enough stock%'),
  ('below minimum order', jsonb_build_array('Bob','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 0.5))), 'ORDER: The minimum order%'),
  ('duplicate product', jsonb_build_array('Bob','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1), jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1))), 'ORDER: Each product%'),
  ('delivery without address', jsonb_build_array('Bob','254700000002','delivery',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1))), 'ORDER: Please enter your delivery%'),
  ('negative quantity', jsonb_build_array('Bob','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', -1))), 'ORDER: Invalid quantity%'),
  ('bad fulfilment type', jsonb_build_array('Bob','254700000002','courier',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1))), 'ORDER: Choose delivery or pickup%'),
  ('missing name', jsonb_build_array('','254700000002','pickup',null,
     jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1))), 'ORDER: Your name and phone%'),
  ('empty cart', jsonb_build_array('Bob','254700000002','pickup',null, '[]'::jsonb), 'ORDER: An order must contain%');

do $$
declare
  r record;
  v_before integer;
  v_failed boolean;
begin
  for r in select * from expected_failures loop
    select count(*) into v_before from public.online_orders;
    v_failed := false;
    begin
      perform public.place_online_order(
        '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-00000000b0b1', r.args ->> 0, r.args ->> 1, null, r.args ->> 2, r.args ->> 3, null, null, null,
        r.args -> 4);
    exception when others then
      v_failed := true;
      assert sqlerrm like r.expected, format('%s: unexpected message "%s"', r.label, sqlerrm);
    end;
    assert v_failed, format('%s: should have been rejected', r.label);
    assert (select count(*) from public.online_orders) = v_before, format('%s: left an order behind', r.label);
  end loop;

  -- An unknown branch is rejected too.
  begin
    perform public.place_online_order(
      '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-0000000000ff', 'Bob', '254700000002', null, 'pickup', null, null, null, null,
      jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1)));
    assert false, 'unknown branch accepted';
  exception when others then
    assert sqlerrm like 'ORDER: This shop is not taking orders%', 'unknown branch message: ' || sqlerrm;
  end;

  -- Failed orders reserved nothing extra: 3 maize + 1 fertiliser only.
  assert (select sum(quantity) from public.stock_reservations where status = 'active') = 4, 'no stray reservations';
end;
$$;

-- Open-order guard: the 4th pending order from one phone within 24h is refused.
do $$
declare
  i integer;
begin
  for i in 1..2 loop
    perform public.place_online_order(
      '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-00000000b0b1', 'Jane', '254700000001', null, 'pickup', null, null, null, null,
      jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1)));
  end loop;
  begin
    perform public.place_online_order(
      '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-00000000b0b1', 'Jane', '254700000001', null, 'pickup', null, null, null, null,
      jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000a01', 'quantity', 1)));
    assert false, 'spam guard did not trigger';
  exception when others then
    assert sqlerrm like 'ORDER: You already have several orders%', 'guard message: ' || sqlerrm;
  end;
end;
$$;

-- Execute on the function is not available to client roles.
do $$
begin
  assert not has_function_privilege('anon',
    'public.place_online_order(uuid,uuid,text,text,text,text,text,text,text,text,jsonb)', 'execute'), 'anon can execute';
  assert not has_function_privilege('authenticated',
    'public.place_online_order(uuid,uuid,text,text,text,text,text,text,text,text,jsonb)', 'execute'), 'authenticated can execute';
end;
$$;

\echo 'orders: OK'
