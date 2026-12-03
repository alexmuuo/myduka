-- Assertion tests for adjust_stock (damage, count corrections, validation).
-- Runs last, on a fresh batch it creates itself, so it does not depend on the
-- stock the order tests left behind.
\set ON_ERROR_STOP on

do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_branch constant uuid := '00000000-0000-0000-0000-00000000b0b1';
  v_other_branch constant uuid := '00000000-0000-0000-0000-00000000b0b2';
  v_user constant uuid := '00000000-0000-0000-0000-0000000000aa';
  v_product constant uuid := '00000000-0000-0000-0000-000000000a03';
  v_batch uuid;
  v_ref text;
  v_new_batch uuid;
begin
  -- Fresh stock: 10 units at 20 / 50, expiring 2027-03-01.
  perform public.receive_stock(
    v_b, v_branch, v_user,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'quantity', 10,
      'buying_price', 20, 'selling_price', 50, 'expiry_date', '2027-03-01')));

  select id into v_batch from public.stock_batches
   where product_id = v_product and branch_id = v_branch;
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = 10, 'starting stock';

  -- ---- damage: takes stock out of the chosen batch
  v_ref := public.adjust_stock(
    v_b, v_branch, v_user, 'damage', 'Rain damage in the store room',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'batch_id', v_batch, 'quantity_change', -3)));

  assert v_ref like 'ADJ-%', 'reference generated: ' || v_ref;
  assert (select quantity_remaining from public.stock_batches where id = v_batch) = 7, 'batch reduced';
  assert (select quantity_received from public.stock_batches where id = v_batch) = 10, 'received untouched';
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = 7, 'stock 10-3';
  assert (select count(*) from public.stock_movements
           where reference = v_ref and movement_type = 'damage'
             and previous_stock = 10 and quantity_changed = -3 and new_stock = 7
             and notes = 'Rain damage in the store room'
             and performed_by = v_user) = 1, 'damage movement';

  -- ---- correction upwards: a new batch with the same prices and expiry
  v_ref := public.adjust_stock(
    v_b, v_branch, v_user, 'correction', 'Count found 4 more',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'batch_id', v_batch, 'quantity_change', 4)),
    'COUNT-2026-12');

  assert v_ref = 'COUNT-2026-12', 'own reference kept';
  assert (select quantity_remaining from public.stock_batches where id = v_batch) = 7, 'source batch unchanged';
  select id into v_new_batch from public.stock_batches where source_batch_id = v_batch;
  assert v_new_batch is not null, 'new batch created';
  assert (select quantity_received from public.stock_batches where id = v_new_batch) = 4, 'new batch received';
  assert (select quantity_remaining from public.stock_batches where id = v_new_batch) = 4, 'new batch remaining';
  assert (select buying_price from public.stock_batches where id = v_new_batch) = 20, 'cost copied';
  assert (select selling_price from public.stock_batches where id = v_new_batch) = 50, 'price copied';
  assert (select expiry_date from public.stock_batches where id = v_new_batch) = '2027-03-01', 'expiry copied';
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = 11, 'stock 7+4';
  assert (select count(*) from public.stock_receipts
           where reference = 'COUNT-2026-12-ADJ' and branch_id = v_branch) = 1, 'adjustment receipt';
  assert (select count(*) from public.stock_movements
           where reference = 'COUNT-2026-12' and movement_type = 'correction'
             and previous_stock = 7 and quantity_changed = 4 and new_stock = 11) = 1, 'correction movement';

  -- ---- the new batch can itself be reduced (sales and later adjustments use it)
  perform public.adjust_stock(
    v_b, v_branch, v_user, 'adjustment', 'Sample given to a customer',
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product, 'batch_id', v_new_batch, 'quantity_change', -1)));
  assert (select quantity_remaining from public.stock_batches where id = v_new_batch) = 3, 'new batch reduced';
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = 10, 'stock 11-1';
end;
$$;

-- ---- refusals leave everything as it was
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_branch constant uuid := '00000000-0000-0000-0000-00000000b0b1';
  v_other_branch constant uuid := '00000000-0000-0000-0000-00000000b0b2';
  v_user constant uuid := '00000000-0000-0000-0000-0000000000aa';
  v_product constant uuid := '00000000-0000-0000-0000-000000000a03';
  v_batch uuid;
  v_stock numeric;
  v_remaining numeric;
  v_movements bigint;
  v_item jsonb;
begin
  select id, quantity_remaining into v_batch, v_remaining
    from public.stock_batches
   where product_id = v_product and branch_id = v_branch and source_batch_id is null;
  select quantity into v_stock from public.branch_product_stock
   where product_id = v_product and branch_id = v_branch;
  select count(*) into v_movements from public.stock_movements where product_id = v_product;

  v_item := jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', -1);

  -- damage cannot add stock
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'damage', 'Bad reason',
      jsonb_build_array(jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', 1)));
    assert false, 'damage added stock';
  exception when others then
    assert sqlerrm like 'ADJUST: Damaged or expired stock can only be removed%', 'damage positive: ' || sqlerrm;
  end;

  -- more than the batch holds
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'adjustment', 'Too many',
      jsonb_build_array(jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', -999)));
    assert false, 'removed more than the batch holds';
  exception when others then
    assert sqlerrm like 'Insufficient stock in batch%', 'insufficient: ' || sqlerrm;
  end;

  -- batch from another branch of the same business
  begin
    perform public.adjust_stock(v_b, v_other_branch, v_user, 'adjustment', 'Wrong branch',
      jsonb_build_array(v_item));
    assert false, 'adjusted a batch at another branch';
  exception when others then
    assert sqlerrm like 'ADJUST: Batch not found%', 'wrong branch: ' || sqlerrm;
  end;

  -- another business cannot reach this branch or batch
  begin
    perform public.adjust_stock('00000000-0000-0000-0000-0000000000ee', v_branch, v_user,
      'adjustment', 'Other tenant', jsonb_build_array(v_item));
    assert false, 'other business adjusted stock';
  exception when others then
    assert sqlerrm like 'ADJUST: Branch not found%', 'tenant isolation: ' || sqlerrm;
  end;

  -- reason, type, zero and duplicate batch
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'adjustment', '  ', jsonb_build_array(v_item));
    assert false, 'no reason accepted';
  exception when others then
    assert sqlerrm like 'ADJUST: A reason is required%', 'reason: ' || sqlerrm;
  end;
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'sale', 'Not an adjustment', jsonb_build_array(v_item));
    assert false, 'unknown type accepted';
  exception when others then
    assert sqlerrm like 'ADJUST: Unknown adjustment type%', 'type: ' || sqlerrm;
  end;
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'adjustment', 'Zero change',
      jsonb_build_array(jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', 0)));
    assert false, 'zero change accepted';
  exception when others then
    assert sqlerrm like 'ADJUST: A quantity change cannot be zero%', 'zero: ' || sqlerrm;
  end;
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'adjustment', 'Twice',
      jsonb_build_array(v_item, v_item));
    assert false, 'same batch twice accepted';
  exception when others then
    assert sqlerrm like 'ADJUST: Each batch can appear only once%', 'duplicate: ' || sqlerrm;
  end;

  -- all or nothing: a valid first item is undone when the second one fails
  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'adjustment', 'Half valid',
      jsonb_build_array(v_item,
        jsonb_build_object('product_id', v_product, 'batch_id', gen_random_uuid(), 'quantity_change', -1)));
    assert false, 'partial adjustment accepted';
  exception when others then
    assert sqlerrm like 'ADJUST: Batch not found%', 'partial: ' || sqlerrm;
  end;

  assert (select quantity_remaining from public.stock_batches where id = v_batch) = v_remaining, 'batch unchanged by refusals';
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = v_stock, 'stock unchanged by refusals';
  assert (select count(*) from public.stock_movements where product_id = v_product) = v_movements, 'no movements from refusals';
end;
$$;

-- ---- browser roles cannot call it
do $$
begin
  assert not has_function_privilege('authenticated',
    'public.adjust_stock(uuid,uuid,uuid,text,text,jsonb,text)', 'execute'), 'authenticated can adjust stock';
  assert not has_function_privilege('anon',
    'public.adjust_stock(uuid,uuid,uuid,text,text,jsonb,text)', 'execute'), 'anon can adjust stock';
end;
$$;

-- ---- stock held for online orders cannot be removed (migration 0016)
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_branch constant uuid := '00000000-0000-0000-0000-00000000b0b1';
  v_user constant uuid := '00000000-0000-0000-0000-0000000000aa';
  v_product constant uuid := '00000000-0000-0000-0000-000000000a03';
  v_batch uuid;
  v_before numeric;
  v_failed boolean := false;
  v_res uuid := gen_random_uuid();
begin
  select id into v_batch from public.stock_batches
   where product_id = v_product and branch_id = v_branch and quantity_remaining > 4
   order by received_at limit 1;
  select quantity into v_before from public.branch_product_stock
   where product_id = v_product and branch_id = v_branch;

  -- Hold everything except 2 units (a stand-in reservation: its order rows are not needed here).
  set local session_replication_role = replica;
  insert into public.stock_reservations (id, business_id, branch_id, product_id, order_id, order_item_id, quantity, status)
  values (v_res, v_b, v_branch, v_product, gen_random_uuid(), gen_random_uuid(), v_before - 2, 'active');
  set local session_replication_role = origin;

  begin
    perform public.adjust_stock(v_b, v_branch, v_user, 'damage', 'Would eat reserved stock',
      jsonb_build_array(jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', -3)));
  exception when others then
    v_failed := true;
    assert sqlerrm like 'ADJUST:%held for online orders%', 'reserved-stock message: ' || sqlerrm;
  end;
  assert v_failed, 'removal below reserved quantity refused';
  assert (select quantity from public.branch_product_stock
           where product_id = v_product and branch_id = v_branch) = v_before, 'stock unchanged after refusal';

  -- Removing only the free units still works.
  perform public.adjust_stock(v_b, v_branch, v_user, 'damage', 'Free units only',
    jsonb_build_array(jsonb_build_object('product_id', v_product, 'batch_id', v_batch, 'quantity_change', -2)));

  set local session_replication_role = replica;
  delete from public.stock_reservations where id = v_res;
  set local session_replication_role = origin;
end $$;
