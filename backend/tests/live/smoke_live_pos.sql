-- LIVE SMOKE TEST for POS sales, voids and the report views.
-- Same safety model as smoke_live.sql: its own throw-away business inside one
-- transaction, ending in a deliberate error so everything rolls back.
-- "SMOKE_POS_OK" means every check passed.
do $$
declare
  v_u  constant uuid := '99999999-0000-0000-0000-0000000000aa';
  v_b  constant uuid := '99999999-0000-0000-0000-000000000b01';
  v_br constant uuid := '99999999-0000-0000-0000-00000000b0b1';
  v_p  constant uuid := '99999999-0000-0000-0000-000000000a01';
  v_s uuid := gen_random_uuid(); v_i uuid := gen_random_uuid();
  v_b1 numeric; v_b2 numeric; v_rows int; v_cost numeric;
begin
  insert into auth.users (id, email) values (v_u, 'smoke@example.test');
  insert into public.businesses (id, name, slug) values (v_b, 'Smoke Test Ltd', 'smoke-test-zz');
  insert into public.branches (id, business_id, name, is_main) values (v_br, v_b, 'Main', true);
  insert into public.products (id, business_id, name, unit, price) values (v_p, v_b, 'Maize seed', 'kg', 100);
  -- a cashier needs a business_members row and a branch_staff row
  insert into public.business_members (business_id, user_id, role) values (v_b, v_u, 'cashier');
  insert into public.branch_staff (business_id, branch_id, user_id) values (v_b, v_br, v_u);
  perform public.receive_stock(v_b, v_br, v_u,
    '[{"product_id":"99999999-0000-0000-0000-000000000a01","quantity":5,"buying_price":60,"selling_price":120,"expiry_date":"2027-01-01"},
      {"product_id":"99999999-0000-0000-0000-000000000a01","quantity":10,"buying_price":70,"selling_price":140,"expiry_date":"2027-06-01"}]'::jsonb);

  -- Cash sale of 7: 5 from the earlier batch, 2 from the later one.
  insert into public.pos_sales (id, business_id, branch_id, cashier_id, sale_number, status, subtotal, discount_amount, tax_amount, total_amount, amount_paid, change_amount, notes, sold_at)
    values (v_s, v_b, v_br, v_u, 'SMOKE-1', 'completed', 840, 0, 0, 840, 840, 0, null, now());
  insert into public.pos_sale_items (id, business_id, sale_id, product_id, product_name, product_sku, quantity, unit, unit_price, buying_price, discount_amount, line_total, is_portion_sale)
    values (v_i, v_b, v_s, v_p, 'Maize seed', null, 7, 'kg', 120, 0, 0, 840, false);
  perform public.allocate_sale_stock(v_b, v_i, v_u, null);

  select quantity_remaining into v_b1 from public.stock_batches where product_id = v_p and expiry_date = '2027-01-01';
  select quantity_remaining into v_b2 from public.stock_batches where product_id = v_p and expiry_date = '2027-06-01';
  assert v_b1 = 0 and v_b2 = 8, format('FEFO split expected 0/8, got %s/%s', v_b1, v_b2);
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 8, 'stock 8 after sale';
  select count(*) into v_rows from public.sale_item_batch_allocations where sale_item_id = v_i;
  assert v_rows = 2, 'two batch allocations';
  select buying_price into v_cost from public.pos_sale_items where id = v_i;
  assert v_cost = round((5*60 + 2*70) / 7.0, 2), 'weighted average cost, got ' || v_cost;

  -- The report views run against the data.
  assert (select count(*) from public.report_batch_profitability where business_id = v_b) >= 1, 'profitability view';
  assert (select count(*) from public.report_inventory_valuation where business_id = v_b) = 1, 'valuation view';
  assert (select count(*) from public.report_pos_daily where business_id = v_b) = 1, 'pos daily view';
  assert (select count(*) from public.report_batch_reconciliation where business_id = v_b) = 0, 'reconciliation lists no discrepancies';

  -- Void restores both batches, and a second void does nothing.
  assert public.reverse_sale_allocations(v_b, v_s, v_u) = 2, 'void reverses two allocations';
  update public.pos_sales set status = 'voided', voided_at = now(), voided_by = v_u, void_reason = 'smoke'
   where business_id = v_b and id = v_s and status = 'completed';
  select quantity_remaining into v_b1 from public.stock_batches where product_id = v_p and expiry_date = '2027-01-01';
  select quantity_remaining into v_b2 from public.stock_batches where product_id = v_p and expiry_date = '2027-06-01';
  assert v_b1 = 5 and v_b2 = 10, format('void expected 5/10, got %s/%s', v_b1, v_b2);
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 15, 'stock back to 15';
  assert public.reverse_sale_allocations(v_b, v_s, v_u) = 0, 'second void must not restore stock twice';
  assert (select quantity from public.branch_product_stock where product_id = v_p) = 15, 'stock still 15';

  raise exception 'SMOKE_POS_OK (rolled back): every check passed';
end;
$$;
