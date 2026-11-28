-- Assertion tests for confirm / advance / cancel / record payment.
-- Runs after test_orders.sql and the race, on the orders they created:
--   ON-000001  3 maize + 1 fertiliser (pickup)      ON-000002/3  1 maize each
--   and one order holding the last unit of 'Last unit' (product a04).
\set ON_ERROR_STOP on

-- ---- confirm: deducts stock FEFO, records batch cost, commits reservations
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000001');
  v_maize constant uuid := '00000000-0000-0000-0000-000000000a01';
  v_fert constant uuid := '00000000-0000-0000-0000-000000000a02';
begin
  perform public.confirm_online_order(v_b, v_o, '00000000-0000-0000-0000-0000000000aa');

  assert (select order_status from public.online_orders where id = v_o) = 'confirmed', 'status confirmed';
  assert (select confirmed_at from public.online_orders where id = v_o) is not null, 'confirmed_at';
  -- FEFO: the 2027-01-01 maize batch (5 units) supplies the 3 units.
  assert (select quantity_remaining from public.stock_batches
           where product_id = v_maize and expiry_date = '2027-01-01') = 2, 'earliest batch reduced';
  assert (select quantity_remaining from public.stock_batches
           where product_id = v_maize and expiry_date = '2027-06-01') = 10, 'later batch untouched';
  assert (select quantity from public.branch_product_stock where product_id = v_maize) = 12, 'maize stock 15-3';
  assert (select quantity from public.branch_product_stock where product_id = v_fert) = 0, 'fertiliser stock 1-1';
  assert (select buying_price from public.online_order_items where order_id = v_o and product_id = v_maize) = 60.00, 'cost recorded';
  assert (select buying_price from public.online_order_items where order_id = v_o and product_id = v_fert) = 1500.00, 'cost recorded';
  assert (select count(*) from public.online_order_item_allocations a
            join public.online_order_items i on i.id = a.order_item_id where i.order_id = v_o) = 2, 'allocations';
  assert (select count(*) from public.stock_reservations where order_id = v_o and status = 'committed') = 2, 'reservations committed';
  assert (select count(*) from public.stock_reservations where order_id = v_o and status = 'active') = 0, 'no active reservations';
  assert (select count(*) from public.stock_movements where reference = 'ON-000001' and movement_type = 'sale') = 2, 'movements';
  assert (select count(*) from public.order_status_history where order_id = v_o and new_status = 'confirmed') = 1, 'history';
end;
$$;

-- ---- confirm twice, wrong tenant, unknown order
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000001');
begin
  begin
    perform public.confirm_online_order(v_b, v_o);
    assert false, 'confirmed twice';
  exception when others then
    assert sqlerrm like 'ORDER: Only a pending order%', 'double confirm: ' || sqlerrm;
  end;
  begin
    perform public.confirm_online_order('00000000-0000-0000-0000-0000000000ee', v_o);
    assert false, 'other business could act on the order';
  exception when others then
    assert sqlerrm like 'ORDER: Order not found%', 'tenant isolation: ' || sqlerrm;
  end;
  begin
    perform public.cancel_online_order('00000000-0000-0000-0000-0000000000ee', v_o);
    assert false, 'other business could cancel';
  exception when others then
    assert sqlerrm like 'ORDER: Order not found%', 'tenant isolation cancel: ' || sqlerrm;
  end;
end;
$$;

-- ---- advance: strict order, pickup never dispatched
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000001');
begin
  begin
    perform public.advance_online_order(v_b, v_o, 'delivered');
    assert false, 'skipped to delivered';
  exception when others then
    assert sqlerrm like 'ORDER: An order that is confirmed cannot be moved to delivered%', 'skip: ' || sqlerrm;
  end;
  perform public.advance_online_order(v_b, v_o, 'processing');
  perform public.advance_online_order(v_b, v_o, 'ready');
  begin
    perform public.advance_online_order(v_b, v_o, 'dispatched');
    assert false, 'pickup order dispatched';
  exception when others then
    assert sqlerrm like 'ORDER: An order that is ready cannot be moved to dispatched%', 'pickup dispatch: ' || sqlerrm;
  end;
  begin
    perform public.advance_online_order(v_b, v_o, 'nonsense');
    assert false, 'accepted unknown status';
  exception when others then
    assert sqlerrm like 'ORDER:%', 'unknown status: ' || sqlerrm;
  end;
end;
$$;

-- ---- payment: collected once, then the order is delivered and cannot be cancelled
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000001');
begin
  perform public.record_online_order_payment(v_b, v_o, 'cash', null, '00000000-0000-0000-0000-0000000000aa');
  assert (select payment_status from public.online_orders where id = v_o) = 'paid', 'paid';
  assert (select amount_paid from public.online_orders where id = v_o) = 2560.00, 'amount paid';
  assert (select payment_status from public.online_order_payments where order_id = v_o) = 'completed', 'payment completed';
  assert (select count(*) from public.online_order_payments where order_id = v_o) = 1, 'pending row reused';

  begin
    perform public.record_online_order_payment(v_b, v_o);
    assert false, 'paid twice';
  exception when others then
    assert sqlerrm like 'ORDER: This order is already fully paid%', 'double payment: ' || sqlerrm;
  end;
  begin
    perform public.record_online_order_payment(v_b, v_o, 'bitcoin');
    assert false, 'unknown method';
  exception when others then
    assert sqlerrm like 'ORDER: Unknown payment method%', 'method: ' || sqlerrm;
  end;
  begin
    perform public.cancel_online_order(v_b, v_o);
    assert false, 'cancelled a paid order';
  exception when others then
    assert sqlerrm like 'ORDER: Payment has already been recorded%', 'paid cancel: ' || sqlerrm;
  end;

  perform public.advance_online_order(v_b, v_o, 'delivered');
  assert (select delivered_at from public.online_orders where id = v_o) is not null, 'delivered_at';
  begin
    perform public.cancel_online_order(v_b, v_o);
    assert false, 'cancelled a delivered order';
  exception when others then
    assert sqlerrm like 'ORDER:%', 'delivered cancel: ' || sqlerrm;
  end;
end;
$$;

-- ---- payment cannot be recorded on a pending order
do $$
declare
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000002');
begin
  begin
    perform public.record_online_order_payment('00000000-0000-0000-0000-000000000b01', v_o);
    assert false, 'paid a pending order';
  exception when others then
    assert sqlerrm like 'ORDER: Payment can only be recorded for a confirmed order%', 'pending pay: ' || sqlerrm;
  end;
end;
$$;

-- ---- cancel a PENDING order: reservation released, stock untouched
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000002');
  v_before numeric := (select quantity from public.branch_product_stock
                        where product_id = '00000000-0000-0000-0000-000000000a01');
begin
  perform public.cancel_online_order(v_b, v_o, null, 'Customer asked');
  assert (select order_status from public.online_orders where id = v_o) = 'cancelled', 'cancelled';
  assert (select cancelled_at from public.online_orders where id = v_o) is not null, 'cancelled_at';
  assert (select status from public.stock_reservations where order_id = v_o) = 'released', 'reservation released';
  assert (select quantity from public.branch_product_stock
           where product_id = '00000000-0000-0000-0000-000000000a01') = v_before, 'stock unchanged';
  assert (select payment_status from public.online_order_payments where order_id = v_o) = 'failed', 'pending payment closed';
  assert (select notes from public.order_status_history where order_id = v_o and new_status = 'cancelled') = 'Customer asked', 'reason kept';
  begin
    perform public.cancel_online_order(v_b, v_o);
    assert false, 'cancelled twice';
  exception when others then
    assert sqlerrm like 'ORDER: A cancelled order cannot be cancelled%', 'double cancel: ' || sqlerrm;
  end;
end;
$$;

-- ---- cancel a CONFIRMED unpaid order: stock goes back into the same batches
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_maize constant uuid := '00000000-0000-0000-0000-000000000a01';
  v_o uuid := (select id from public.online_orders where order_number = 'ON-000003');
  v_batch_before numeric := (select quantity_remaining from public.stock_batches
                              where product_id = v_maize and expiry_date = '2027-01-01');
  v_stock_before numeric := (select quantity from public.branch_product_stock where product_id = v_maize);
begin
  perform public.confirm_online_order(v_b, v_o);
  assert (select quantity_remaining from public.stock_batches
           where product_id = v_maize and expiry_date = '2027-01-01') = v_batch_before - 1, 'deducted';
  assert (select quantity from public.branch_product_stock where product_id = v_maize) = v_stock_before - 1, 'stock deducted';

  perform public.cancel_online_order(v_b, v_o, null, 'Out of the area');
  assert (select quantity_remaining from public.stock_batches
           where product_id = v_maize and expiry_date = '2027-01-01') = v_batch_before, 'same batch restored';
  assert (select quantity from public.branch_product_stock where product_id = v_maize) = v_stock_before, 'stock restored';
  assert (select count(*) from public.online_order_item_allocations a
            join public.online_order_items i on i.id = a.order_item_id
           where i.order_id = v_o and a.reversed_at is not null) = 1, 'allocation reversed';
  assert (select count(*) from public.stock_movements where reference = 'ON-000003' and movement_type = 'return') = 1, 'return movement';
  assert (select order_status from public.online_orders where id = v_o) = 'cancelled', 'cancelled';
end;
$$;

-- ---- confirm fails cleanly (and leaves nothing behind) when stock has gone
do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_last constant uuid := '00000000-0000-0000-0000-000000000a04';
  v_o uuid := (select o.id from public.online_orders o
                 join public.online_order_items i on i.order_id = o.id
                where i.product_id = v_last and o.order_status = 'pending' limit 1);
begin
  assert v_o is not null, 'precondition: an order holds the last unit';
  -- Simulate stock lost after the order was placed (damage, theft).
  update public.stock_batches set quantity_remaining = 0 where product_id = v_last;
  update public.branch_product_stock set quantity = 0 where product_id = v_last;
  begin
    perform public.confirm_online_order(v_b, v_o);
    assert false, 'confirmed an order with no stock';
  exception when others then
    assert sqlerrm like 'ORDER: Not enough stock to confirm this order%', 'shortage: ' || sqlerrm;
  end;
  assert (select order_status from public.online_orders where id = v_o) = 'pending', 'still pending';
  assert (select count(*) from public.online_order_item_allocations a
            join public.online_order_items i on i.id = a.order_item_id where i.order_id = v_o) = 0, 'no partial allocations';
  assert (select status from public.stock_reservations where order_id = v_o) = 'active', 'reservation kept';
  -- The owner can still cancel it.
  perform public.cancel_online_order(v_b, v_o, null, 'Stock lost');
  assert (select status from public.stock_reservations where order_id = v_o) = 'released', 'released on cancel';
end;
$$;

-- ---- client roles cannot execute any of the functions
do $$
declare
  v_sig text;
  v_role text;
begin
  foreach v_sig in array array[
    'public.confirm_online_order(uuid,uuid,uuid)',
    'public.advance_online_order(uuid,uuid,text,uuid,text)',
    'public.cancel_online_order(uuid,uuid,uuid,text)',
    'public.record_online_order_payment(uuid,uuid,text,text,uuid)'
  ] loop
    foreach v_role in array array['anon', 'authenticated'] loop
      assert not has_function_privilege(v_role, v_sig, 'execute'), v_role || ' can execute ' || v_sig;
    end loop;
  end loop;
end;
$$;

\echo 'fulfilment: OK'
