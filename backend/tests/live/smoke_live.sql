-- LIVE SMOKE TEST for the stock and online-order functions.
-- Safe for a real Supabase project: it creates its own throw-away business and
-- user inside one transaction and ENDS WITH A DELIBERATE ERROR, so everything
-- rolls back. A result starting "SMOKE_OK" means every check passed; any other
-- error names the failed check. Run it in the Supabase SQL editor (or through
-- an MCP execute_sql call) after applying migrations.
do $$
declare
  v_u  constant uuid := '99999999-0000-0000-0000-0000000000aa';
  v_b  constant uuid := '99999999-0000-0000-0000-000000000b01';
  v_br constant uuid := '99999999-0000-0000-0000-00000000b0b1';
  v_p  constant uuid := '99999999-0000-0000-0000-000000000a01';
  v_o1 uuid; v_o2 uuid; v_log text := '';
  v_before numeric; v_after numeric;
begin
  insert into auth.users (id, email) values (v_u, 'smoke@example.test');
  insert into public.businesses (id, name, slug) values (v_b, 'Smoke Test Ltd', 'smoke-test-zz');
  insert into public.branches (id, business_id, name, is_main) values (v_br, v_b, 'Main', true);
  insert into public.products (id, business_id, name, unit, price) values (v_p, v_b, 'Maize seed', 'kg', 100);
  perform public.receive_stock(v_b, v_br, v_u,
    '[{"product_id":"99999999-0000-0000-0000-000000000a01","quantity":5,"buying_price":60,"selling_price":120,"expiry_date":"2027-01-01"},
      {"product_id":"99999999-0000-0000-0000-000000000a01","quantity":10,"buying_price":70,"selling_price":140,"expiry_date":"2027-06-01"}]'::jsonb);
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 15, 'received 15';
  insert into public.storefront_settings (business_id, slug, is_published, minimum_order_amount, store_name)
    values (v_b, 'smoke-test-zz', true, 100, 'Smoke Shop');

  -- Place 3: priced from the earliest-expiry batch, stock only reserved.
  v_o1 := public.place_online_order(v_b, v_br, 'Jane', '254700000001', null, 'pickup', null, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 3)));
  assert (select total_amount from public.online_orders where id = v_o1) = 360, 'FEFO batch price';
  assert (select sum(quantity_remaining) from public.stock_batches where product_id = v_p) = 15, 'batches untouched before confirm';

  -- Confirm: stock leaves the earliest batch (5 -> 2).
  select quantity_remaining into v_before from public.stock_batches where product_id = v_p and expiry_date = '2027-01-01';
  perform public.confirm_online_order(v_b, v_o1, v_u);
  select quantity_remaining into v_after from public.stock_batches where product_id = v_p and expiry_date = '2027-01-01';
  assert v_before = 5 and v_after = 2, format('FEFO deduction expected 5->2, got %s->%s', v_before, v_after);
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 12, 'branch stock 12';

  -- Cancel after confirm: back into the same batch.
  perform public.cancel_online_order(v_b, v_o1, v_u, 'smoke test');
  assert (select quantity_remaining from public.stock_batches where product_id = v_p and expiry_date = '2027-01-01') = 5, 'restored to same batch';
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 15, 'branch stock back to 15';

  -- Reserved stock cannot be oversold; cancelling releases it.
  v_o2 := public.place_online_order(v_b, v_br, 'Bob', '254700000002', null, 'pickup', null, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 15)));
  begin
    perform public.place_online_order(v_b, v_br, 'Eve', '254700000003', null, 'pickup', null, null, null, null,
      jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)));
    assert false, 'oversell accepted while all stock reserved';
  exception when others then
    assert sqlerrm like 'ORDER: Not enough stock%', 'oversell message: ' || sqlerrm;
  end;
  perform public.cancel_online_order(v_b, v_o2, v_u, 'smoke test');
  assert (select count(*) from public.stock_reservations where order_id = v_o2 and status = 'active') = 0, 'reservations released';

  -- Pickup order to the end: confirm, ready, delivered, paid in cash.
  v_o2 := public.place_online_order(v_b, v_br, 'Ann', '254700000004', null, 'pickup', null, null, null, null,
    jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2)));
  perform public.confirm_online_order(v_b, v_o2, v_u);
  perform public.advance_online_order(v_b, v_o2, 'ready', v_u, null);
  perform public.advance_online_order(v_b, v_o2, 'delivered', v_u, null);
  perform public.record_online_order_payment(v_b, v_o2, 'cash', null, v_u);
  assert (select order_status from public.online_orders where id = v_o2) = 'delivered', 'delivered';
  assert (select payment_status from public.online_orders where id = v_o2) = 'paid', 'paid';
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 13, 'stock 13';
  -- placed, confirmed, ready, delivered, plus one row when the payment is recorded
  assert (select count(*) from public.order_status_history where order_id = v_o2) = 5, 'history rows';

  -- Another business cannot touch this order.
  begin
    perform public.cancel_online_order('99999999-0000-0000-0000-000000000b02', v_o2, v_u, null);
    assert false, 'cross-tenant cancel accepted';
  exception when others then
    assert sqlerrm = 'ORDER: Order not found.', 'cross-tenant message: ' || sqlerrm;
  end;

  raise exception 'SMOKE_OK (rolled back): every check passed';
end;
$$;
