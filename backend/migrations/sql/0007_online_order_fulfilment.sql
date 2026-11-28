-- MyDuka storefront step C: owner confirm / progress / cancel / record payment.
-- Additive and idempotent. Back up before running.
--
--  confirm_online_order       pending -> confirmed. Deducts stock from batches
--                             (FEFO/FIFO per business policy), records exactly
--                             which batches and costs were used, marks the
--                             reservations committed.
--  advance_online_order       confirmed -> processing -> ready -> dispatched /
--                             delivered, in a fixed order per fulfilment type.
--  cancel_online_order        Releases reservations (pending order) or puts the
--                             stock back into the same batches (confirmed or
--                             later). Refused once delivered or once money has
--                             been recorded.
--  record_online_order_payment Records the payment collected (cash on
--                             delivery, manual M-Pesa, ...).
--
-- Like the other inventory functions they trust p_business_id and are callable
-- only by the backend database role. Customer/owner-safe failures use the
-- prefix 'ORDER: '.

create table if not exists public.online_order_item_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_item_id uuid not null references public.online_order_items (id),
  batch_id uuid not null,
  quantity numeric(12,3) not null,
  unit_cost numeric(12,2) not null,
  unit_price numeric(12,2) not null,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint online_item_allocations_quantity_check check (quantity > 0),
  constraint online_item_allocations_batch_fk
    foreign key (batch_id, business_id) references public.stock_batches (id, business_id)
);

create index if not exists online_item_allocations_item_idx
  on public.online_order_item_allocations (order_item_id);
create index if not exists online_item_allocations_batch_idx
  on public.online_order_item_allocations (batch_id);

-- Cost data: owners and managers only, like the POS allocations. Writes go
-- through the functions below.
alter table public.online_order_item_allocations enable row level security;

drop policy if exists "Managers read online allocations"
  on public.online_order_item_allocations;
create policy "Managers read online allocations"
  on public.online_order_item_allocations
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

-- ============================================================
-- confirm
-- ============================================================
create or replace function public.confirm_online_order(
  p_business_id uuid,
  p_order_id uuid,
  p_user_id uuid default null
)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_order record;
  v_item record;
  v_batch record;
  v_policy text;
  v_needed numeric;
  v_take numeric;
  v_total_cost numeric;
  v_new_stock numeric;
begin
  select o.id, o.branch_id, o.order_number, o.order_status
    into v_order
    from public.online_orders o
   where o.id = p_order_id and o.business_id = p_business_id
   for update;

  if not found then
    raise exception 'ORDER: Order not found.';
  end if;
  if v_order.order_status <> 'pending' then
    raise exception 'ORDER: Only a pending order can be confirmed.';
  end if;

  v_policy := public.inventory_policy(p_business_id);

  -- Product-id order keeps lock acquisition consistent with other orders.
  for v_item in
    select i.id, i.product_id, i.product_name, i.quantity, i.unit_price
      from public.online_order_items i
     where i.order_id = p_order_id and i.business_id = p_business_id
     order by i.product_id
  loop
    v_needed := v_item.quantity;
    v_total_cost := 0;

    for v_batch in
      select b.id, b.quantity_remaining, b.buying_price
        from public.stock_batches b
       where b.business_id = p_business_id
         and b.branch_id = v_order.branch_id
         and b.product_id = v_item.product_id
         and b.quantity_remaining > 0
       order by
         (case when v_policy = 'fefo' then b.expiry_date end) asc nulls last,
         b.received_at asc,
         b.id asc
         for update of b
    loop
      exit when v_needed <= 0;
      v_take := least(v_needed, v_batch.quantity_remaining);

      update public.stock_batches
         set quantity_remaining = quantity_remaining - v_take
       where id = v_batch.id;

      insert into public.online_order_item_allocations (
        business_id, order_item_id, batch_id, quantity, unit_cost, unit_price
      ) values (
        p_business_id, v_item.id, v_batch.id, v_take,
        v_batch.buying_price, v_item.unit_price
      );

      v_total_cost := v_total_cost + v_take * v_batch.buying_price;
      v_needed := v_needed - v_take;
    end loop;

    if v_needed > 0 then
      raise exception 'ORDER: Not enough stock to confirm this order (% is short by %). Adjust stock or cancel the order.',
        v_item.product_name, v_needed;
    end if;

    update public.branch_product_stock
       set quantity = quantity - v_item.quantity, updated_at = now()
     where business_id = p_business_id
       and branch_id = v_order.branch_id
       and product_id = v_item.product_id
    returning quantity into v_new_stock;

    if v_new_stock is null then
      raise exception 'ORDER: % has no stock record at this branch.', v_item.product_name;
    end if;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock, reference, notes, performed_by
    ) values (
      p_business_id, v_order.branch_id, v_item.product_id, 'sale',
      v_new_stock + v_item.quantity, -v_item.quantity, v_new_stock,
      v_order.order_number, 'Online order confirmed', p_user_id
    );

    update public.online_order_items
       set buying_price = round(v_total_cost / v_item.quantity, 2)
     where id = v_item.id;
  end loop;

  update public.stock_reservations
     set status = 'committed', resolved_at = now()
   where order_id = p_order_id and business_id = p_business_id and status = 'active';

  update public.online_orders
     set order_status = 'confirmed', confirmed_at = now(), updated_at = now()
   where id = p_order_id;

  insert into public.order_status_history (
    business_id, order_id, previous_status, new_status, notes, changed_by
  ) values (
    p_business_id, p_order_id, 'pending', 'confirmed', 'Order confirmed; stock deducted', p_user_id
  );
end;
$$;

-- ============================================================
-- advance (processing / ready / dispatched / delivered)
-- ============================================================
create or replace function public.advance_online_order(
  p_business_id uuid,
  p_order_id uuid,
  p_new_status text,
  p_user_id uuid default null,
  p_note text default null
)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_order record;
  v_allowed boolean;
begin
  select o.id, o.order_status, o.fulfillment_type
    into v_order
    from public.online_orders o
   where o.id = p_order_id and o.business_id = p_business_id
   for update;

  if not found then
    raise exception 'ORDER: Order not found.';
  end if;

  v_allowed := case
    when v_order.order_status = 'confirmed' and p_new_status in ('processing', 'ready') then true
    when v_order.order_status = 'processing' and p_new_status = 'ready' then true
    when v_order.order_status = 'ready' and p_new_status = 'dispatched'
         and v_order.fulfillment_type = 'delivery' then true
    when v_order.order_status = 'ready' and p_new_status = 'delivered'
         and v_order.fulfillment_type = 'pickup' then true
    when v_order.order_status = 'dispatched' and p_new_status = 'delivered' then true
    else false
  end;

  if not v_allowed then
    raise exception 'ORDER: An order that is % cannot be moved to %.',
      v_order.order_status, p_new_status;
  end if;

  update public.online_orders
     set order_status = p_new_status,
         delivered_at = case when p_new_status = 'delivered' then now() else delivered_at end,
         updated_at = now()
   where id = p_order_id;

  insert into public.order_status_history (
    business_id, order_id, previous_status, new_status, notes, changed_by
  ) values (
    p_business_id, p_order_id, v_order.order_status, p_new_status,
    nullif(trim(coalesce(p_note, '')), ''), p_user_id
  );
end;
$$;

-- ============================================================
-- cancel
-- ============================================================
create or replace function public.cancel_online_order(
  p_business_id uuid,
  p_order_id uuid,
  p_user_id uuid default null,
  p_reason text default null
)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_order record;
  v_alloc record;
  v_new_stock numeric;
begin
  select o.id, o.branch_id, o.order_number, o.order_status, o.payment_status
    into v_order
    from public.online_orders o
   where o.id = p_order_id and o.business_id = p_business_id
   for update;

  if not found then
    raise exception 'ORDER: Order not found.';
  end if;
  if v_order.order_status in ('delivered', 'cancelled', 'refunded') then
    raise exception 'ORDER: A % order cannot be cancelled.', v_order.order_status;
  end if;
  if v_order.payment_status in ('paid', 'partially_paid') then
    raise exception 'ORDER: Payment has already been recorded for this order, so it cannot be cancelled here.';
  end if;

  -- Stock already taken from batches goes back into the same batches.
  for v_alloc in
    select a.id, a.batch_id, a.quantity, i.product_id
      from public.online_order_item_allocations a
      join public.online_order_items i on i.id = a.order_item_id
     where i.order_id = p_order_id
       and a.business_id = p_business_id
       and a.reversed_at is null
     order by a.id
       for update of a
  loop
    update public.stock_batches
       set quantity_remaining = quantity_remaining + v_alloc.quantity
     where id = v_alloc.batch_id and business_id = p_business_id;

    update public.online_order_item_allocations
       set reversed_at = now()
     where id = v_alloc.id;

    update public.branch_product_stock
       set quantity = quantity + v_alloc.quantity, updated_at = now()
     where business_id = p_business_id
       and branch_id = v_order.branch_id
       and product_id = v_alloc.product_id
    returning quantity into v_new_stock;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock, reference, notes, performed_by
    ) values (
      p_business_id, v_order.branch_id, v_alloc.product_id, 'return',
      v_new_stock - v_alloc.quantity, v_alloc.quantity, v_new_stock,
      v_order.order_number, 'Online order cancelled', p_user_id
    );
  end loop;

  -- Reservations of a still-pending order are simply released.
  update public.stock_reservations
     set status = 'released', resolved_at = now()
   where order_id = p_order_id and business_id = p_business_id and status = 'active';

  update public.online_order_payments
     set payment_status = 'failed'
   where order_id = p_order_id and business_id = p_business_id
     and payment_status = 'pending';

  update public.online_orders
     set order_status = 'cancelled', cancelled_at = now(), updated_at = now()
   where id = p_order_id;

  insert into public.order_status_history (
    business_id, order_id, previous_status, new_status, notes, changed_by
  ) values (
    p_business_id, p_order_id, v_order.order_status, 'cancelled',
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Order cancelled'), p_user_id
  );
end;
$$;

-- ============================================================
-- record payment
-- ============================================================
create or replace function public.record_online_order_payment(
  p_business_id uuid,
  p_order_id uuid,
  p_method text default 'cash',
  p_reference text default null,
  p_user_id uuid default null
)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_order record;
  v_due numeric;
  v_pending_id uuid;
begin
  if p_method not in ('cash', 'mpesa', 'card', 'bank', 'other') then
    raise exception 'ORDER: Unknown payment method.';
  end if;

  select o.id, o.order_status, o.payment_status, o.total_amount, o.amount_paid
    into v_order
    from public.online_orders o
   where o.id = p_order_id and o.business_id = p_business_id
   for update;

  if not found then
    raise exception 'ORDER: Order not found.';
  end if;
  if v_order.order_status in ('pending', 'cancelled', 'refunded') then
    raise exception 'ORDER: Payment can only be recorded for a confirmed order.';
  end if;

  v_due := v_order.total_amount - v_order.amount_paid;
  if v_due <= 0 then
    raise exception 'ORDER: This order is already fully paid.';
  end if;

  select p.id into v_pending_id
    from public.online_order_payments p
   where p.order_id = p_order_id and p.business_id = p_business_id
     and p.payment_status = 'pending'
   order by p.created_at
   limit 1
   for update;

  if v_pending_id is not null then
    update public.online_order_payments
       set payment_method = p_method,
           amount = v_due,
           transaction_reference = nullif(trim(coalesce(p_reference, '')), ''),
           payment_status = 'completed',
           paid_at = now()
     where id = v_pending_id;
  else
    insert into public.online_order_payments (
      business_id, order_id, payment_method, amount,
      transaction_reference, payment_status, paid_at
    ) values (
      p_business_id, p_order_id, p_method, v_due,
      nullif(trim(coalesce(p_reference, '')), ''), 'completed', now()
    );
  end if;

  update public.online_orders
     set payment_status = 'paid', amount_paid = total_amount, updated_at = now()
   where id = p_order_id;

  insert into public.order_status_history (
    business_id, order_id, previous_status, new_status, notes, changed_by
  ) values (
    p_business_id, p_order_id, v_order.order_status, v_order.order_status,
    'Payment recorded (' || p_method || ')', p_user_id
  );
end;
$$;

revoke all on function public.confirm_online_order(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.advance_online_order(uuid, uuid, text, uuid, text)
  from public, anon, authenticated;
revoke all on function public.cancel_online_order(uuid, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.record_online_order_payment(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
