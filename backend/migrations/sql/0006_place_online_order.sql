-- MyDuka storefront step B1: atomic online order placement.
-- Additive and idempotent (CREATE OR REPLACE). Back up before running.
--
-- place_online_order creates the order, its items, a pending pay-on-delivery
-- payment row, a status-history row and one stock reservation per item, all in
-- one transaction. It locks each product's branch stock row (in product-id
-- order, so two orders cannot deadlock), checks
--   available = branch stock - active reservations
-- and prices each line at the next batch's selling price. Batches are NOT
-- touched here: stock is deducted from batches when the owner confirms
-- the order (step C).
--
-- Like the other inventory functions it trusts p_business_id and is callable
-- only by the backend database role (execute revoked from client roles).
-- Customer-safe failures are raised with the prefix 'ORDER: '.

create or replace function public.place_online_order(
  p_business_id uuid,
  p_branch_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_fulfillment_type text,
  p_delivery_address text,
  p_delivery_city text,
  p_delivery_instructions text,
  p_customer_notes text,
  p_items jsonb
)
returns uuid
language plpgsql
set search_path to ''
as $$
declare
  v_entry jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_product record;
  v_batch record;
  v_stock numeric;
  v_reserved numeric;
  v_order_id uuid;
  v_item_id uuid;
  v_line numeric;
  v_subtotal numeric := 0;
  v_min numeric;
  v_open integer;
  v_seq integer;
  v_phone text := trim(coalesce(p_customer_phone, ''));
begin
  if p_fulfillment_type not in ('delivery', 'pickup') then
    raise exception 'ORDER: Choose delivery or pickup.';
  end if;

  if coalesce(trim(p_customer_name), '') = '' or v_phone = '' then
    raise exception 'ORDER: Your name and phone number are required.';
  end if;

  if p_fulfillment_type = 'delivery'
     and coalesce(trim(p_delivery_address), '') = '' then
    raise exception 'ORDER: Please enter your delivery location.';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'ORDER: An order must contain between 1 and 50 products.';
  end if;

  if (select count(distinct e ->> 'product_id')
        from jsonb_array_elements(p_items) e) <> jsonb_array_length(p_items) then
    raise exception 'ORDER: Each product can only appear once in an order.';
  end if;

  perform 1
    from public.branches
   where id = p_branch_id
     and business_id = p_business_id
     and is_active is true;
  if not found then
    raise exception 'ORDER: This shop is not taking orders right now.';
  end if;

  -- One order at a time per business: safe order numbers and a safe
  -- open-orders count for the guard below.
  perform pg_advisory_xact_lock(
    hashtextextended('online-order:' || p_business_id::text, 0)
  );

  select count(*) into v_open
    from public.online_orders
   where business_id = p_business_id
     and customer_phone = v_phone
     and order_status = 'pending'
     and placed_at > now() - interval '24 hours';
  if v_open >= 3 then
    raise exception 'ORDER: You already have several orders waiting for confirmation. Please wait for the shop to confirm them.';
  end if;

  select coalesce(minimum_order_amount, 0) into v_min
    from public.storefront_settings
   where business_id = p_business_id;
  v_min := coalesce(v_min, 0);

  select count(*) + 1 into v_seq
    from public.online_orders
   where business_id = p_business_id;

  insert into public.online_orders (
    business_id, branch_id, order_number, order_status, payment_status,
    fulfillment_type, subtotal, total_amount,
    customer_name, customer_phone, customer_email,
    delivery_address, delivery_city, delivery_instructions, customer_notes
  ) values (
    p_business_id, p_branch_id, 'ON-' || lpad(v_seq::text, 6, '0'),
    'pending', 'pending', p_fulfillment_type, 0, 0,
    trim(p_customer_name), v_phone, nullif(trim(coalesce(p_customer_email, '')), ''),
    case when p_fulfillment_type = 'delivery' then trim(p_delivery_address) end,
    case when p_fulfillment_type = 'delivery'
         then nullif(trim(coalesce(p_delivery_city, '')), '') end,
    nullif(trim(coalesce(p_delivery_instructions, '')), ''),
    nullif(trim(coalesce(p_customer_notes, '')), '')
  )
  returning id into v_order_id;

  -- Product-id order keeps lock acquisition consistent between orders.
  for v_entry in
    select e
      from jsonb_array_elements(p_items) e
     order by (e ->> 'product_id')
  loop
    v_product_id := (v_entry ->> 'product_id')::uuid;
    v_qty := (v_entry ->> 'quantity')::numeric;

    if v_qty is null or v_qty <= 0 or v_qty > 100000 then
      raise exception 'ORDER: Invalid quantity in your cart.';
    end if;

    select p.id, p.name, p.sku, p.unit
      into v_product
      from public.products p
      left join public.categories c
        on c.id = p.category_id and c.business_id = p.business_id
     where p.id = v_product_id
       and p.business_id = p_business_id
       and p.is_active is true
       and (p.category_id is null or c.is_active is not false);
    if not found then
      raise exception 'ORDER: A product in your cart is no longer available.';
    end if;

    select s.quantity into v_stock
      from public.branch_product_stock s
     where s.business_id = p_business_id
       and s.branch_id = p_branch_id
       and s.product_id = v_product_id
     for update;
    v_stock := coalesce(v_stock, 0);

    select coalesce(sum(r.quantity), 0) into v_reserved
      from public.stock_reservations r
     where r.business_id = p_business_id
       and r.branch_id = p_branch_id
       and r.product_id = v_product_id
       and r.status = 'active';

    if v_qty > v_stock - v_reserved then
      raise exception 'ORDER: Not enough stock for %. Please reduce the quantity or remove it.',
        v_product.name;
    end if;

    select * into v_batch
      from public.next_batch_for_sale(p_business_id, p_branch_id, v_product_id);
    if not found or v_batch.selling_price is null then
      raise exception 'ORDER: % is not available right now.', v_product.name;
    end if;

    v_line := round(v_qty * v_batch.selling_price, 2);

    insert into public.online_order_items (
      business_id, order_id, product_id, product_name, product_sku,
      quantity, unit, unit_price, buying_price, line_total
    ) values (
      p_business_id, v_order_id, v_product_id, v_product.name, v_product.sku,
      v_qty, v_product.unit, v_batch.selling_price, 0, v_line
    )
    returning id into v_item_id;

    insert into public.stock_reservations (
      business_id, branch_id, product_id, order_id, order_item_id, quantity
    ) values (
      p_business_id, p_branch_id, v_product_id, v_order_id, v_item_id, v_qty
    );

    v_subtotal := v_subtotal + v_line;
  end loop;

  if v_subtotal < v_min then
    raise exception 'ORDER: The minimum order is KES %.', v_min;
  end if;

  update public.online_orders
     set subtotal = v_subtotal, total_amount = v_subtotal
   where id = v_order_id;

  if v_subtotal > 0 then
    insert into public.online_order_payments (
      business_id, order_id, payment_method, amount, payment_status
    ) values (
      p_business_id, v_order_id, 'cash', v_subtotal, 'pending'
    );
  end if;

  insert into public.order_status_history (
    business_id, order_id, previous_status, new_status, notes
  ) values (
    p_business_id, v_order_id, null, 'pending', 'Order placed online'
  );

  return v_order_id;
end;
$$;

revoke all on function public.place_online_order(
  uuid, uuid, text, text, text, text, text, text, text, text, jsonb
) from public, anon, authenticated;
