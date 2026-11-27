-- MyDuka 0002: batch-based inventory.
-- Design: docs/BATCH_INVENTORY_DESIGN.md (approved 2026-11-27).
-- UNVERIFIED: written without access to a database; test on a scratch
-- Supabase project, and take a backup before running on production.
-- Additive only: no existing table or column is altered or dropped.

-- ============================================================
-- TABLES
-- ============================================================

create table if not exists public.stock_receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null,
  supplier_id uuid,
  purchase_receipt_id uuid,
  reference text not null,
  received_by uuid references auth.users(id),   -- null for system "opening" receipts
  received_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  constraint stock_receipts_id_business_key unique (id, business_id),
  constraint stock_receipts_reference_key unique (business_id, reference),
  constraint stock_receipts_branch_fk
    foreign key (branch_id, business_id) references public.branches(id, business_id),
  constraint stock_receipts_supplier_fk
    foreign key (supplier_id, business_id) references public.suppliers(id, business_id),
  constraint stock_receipts_purchase_receipt_fk
    foreign key (purchase_receipt_id, business_id) references public.purchase_receipts(id, business_id)
);

create table if not exists public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  receipt_id uuid not null,
  batch_number text not null,
  quantity_received numeric(12,3) not null,
  quantity_remaining numeric(12,3) not null,
  buying_price numeric(12,2) not null,
  selling_price numeric(12,2) not null,
  expiry_date date,
  source_batch_id uuid,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint stock_batches_quantity_received_check check (quantity_received > 0),
  constraint stock_batches_quantity_remaining_check
    check (quantity_remaining >= 0 and quantity_remaining <= quantity_received),
  constraint stock_batches_buying_price_check check (buying_price >= 0),
  constraint stock_batches_selling_price_check check (selling_price >= 0),
  constraint stock_batches_id_business_key unique (id, business_id),
  constraint stock_batches_number_key unique (business_id, branch_id, product_id, batch_number),
  constraint stock_batches_branch_fk
    foreign key (branch_id, business_id) references public.branches(id, business_id),
  constraint stock_batches_product_fk
    foreign key (product_id, business_id) references public.products(id, business_id),
  constraint stock_batches_receipt_fk
    foreign key (receipt_id, business_id) references public.stock_receipts(id, business_id),
  constraint stock_batches_source_fk
    foreign key (source_batch_id, business_id) references public.stock_batches(id, business_id)
);

create index if not exists stock_batches_open_idx
  on public.stock_batches (business_id, branch_id, product_id, received_at)
  where quantity_remaining > 0;
create index if not exists stock_batches_receipt_idx
  on public.stock_batches (receipt_id);

create table if not exists public.sale_item_batch_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_item_id uuid not null,
  batch_id uuid not null,
  quantity numeric(12,3) not null,
  unit_cost numeric(12,2) not null,
  unit_price numeric(12,2) not null,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint sale_item_allocations_quantity_check check (quantity > 0),
  constraint sale_item_allocations_item_fk
    foreign key (sale_item_id, business_id) references public.pos_sale_items(id, business_id),
  constraint sale_item_allocations_batch_fk
    foreign key (batch_id, business_id) references public.stock_batches(id, business_id)
);

create index if not exists sale_item_allocations_item_idx
  on public.sale_item_batch_allocations (sale_item_id);
create index if not exists sale_item_allocations_batch_idx
  on public.sale_item_batch_allocations (batch_id);

create table if not exists public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  reference text not null,
  from_branch_id uuid not null,
  to_branch_id uuid not null,
  status text not null default 'pending',
  initiated_by uuid not null references auth.users(id),
  completed_by uuid references auth.users(id),
  initiated_at timestamptz not null default now(),
  completed_at timestamptz,
  notes text,
  constraint stock_transfers_status_check
    check (status in ('pending','in_transit','completed','cancelled')),
  constraint stock_transfers_branches_differ check (from_branch_id <> to_branch_id),
  constraint stock_transfers_id_business_key unique (id, business_id),
  constraint stock_transfers_reference_key unique (business_id, reference),
  constraint stock_transfers_from_fk
    foreign key (from_branch_id, business_id) references public.branches(id, business_id),
  constraint stock_transfers_to_fk
    foreign key (to_branch_id, business_id) references public.branches(id, business_id)
);

create table if not exists public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  transfer_id uuid not null,
  product_id uuid not null,
  source_batch_id uuid not null,
  destination_batch_id uuid,
  quantity numeric(12,3) not null,
  created_at timestamptz not null default now(),
  constraint stock_transfer_items_quantity_check check (quantity > 0),
  constraint stock_transfer_items_transfer_fk
    foreign key (transfer_id, business_id) references public.stock_transfers(id, business_id),
  constraint stock_transfer_items_product_fk
    foreign key (product_id, business_id) references public.products(id, business_id),
  constraint stock_transfer_items_source_fk
    foreign key (source_batch_id, business_id) references public.stock_batches(id, business_id),
  constraint stock_transfer_items_destination_fk
    foreign key (destination_batch_id, business_id) references public.stock_batches(id, business_id)
);

create index if not exists stock_transfer_items_transfer_idx
  on public.stock_transfer_items (transfer_id);

-- ============================================================
-- ROW LEVEL SECURITY
-- Buying prices are cost data: only owner/admin/manager may read them.
-- No insert/update/delete policies: the client cannot write directly.
-- All writes go through the backend using the functions below.
-- ============================================================

alter table public.stock_receipts enable row level security;
alter table public.stock_batches enable row level security;
alter table public.sale_item_batch_allocations enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;

drop policy if exists "Managers read stock receipts" on public.stock_receipts;
create policy "Managers read stock receipts" on public.stock_receipts
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

drop policy if exists "Managers read stock batches" on public.stock_batches;
create policy "Managers read stock batches" on public.stock_batches
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

drop policy if exists "Managers read sale allocations" on public.sale_item_batch_allocations;
create policy "Managers read sale allocations" on public.sale_item_batch_allocations
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

drop policy if exists "Managers read stock transfers" on public.stock_transfers;
create policy "Managers read stock transfers" on public.stock_transfers
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

drop policy if exists "Managers read transfer items" on public.stock_transfer_items;
create policy "Managers read transfer items" on public.stock_transfer_items
  for select to authenticated
  using (public.has_business_role(business_id, array['owner','admin','manager']));

-- ============================================================
-- FUNCTIONS
-- SECURITY INVOKER and execute revoked from client roles: they are
-- callable only by the backend database role, which has already
-- authorised the user. They trust p_business_id, so they must never
-- be exposed through the Supabase API.
-- ============================================================

-- Allocation policy for a business: 'fefo' (default) or 'fifo'.
create or replace function public.inventory_policy(p_business_id uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select coalesce(
    (
      select case
        when bs.settings -> 'inventory' ->> 'allocation' in ('fefo','fifo')
          then bs.settings -> 'inventory' ->> 'allocation'
      end
      from public.business_settings bs
      where bs.business_id = p_business_id
    ),
    'fefo'
  );
$$;

-- Price the cashier should charge: the next batch that would be sold.
create or replace function public.next_batch_for_sale(
  p_business_id uuid,
  p_branch_id uuid,
  p_product_id uuid
)
returns table (
  batch_id uuid,
  selling_price numeric,
  buying_price numeric,
  quantity_remaining numeric,
  expiry_date date
)
language sql
stable
set search_path to ''
as $$
  select b.id, b.selling_price, b.buying_price, b.quantity_remaining, b.expiry_date
  from public.stock_batches b
  where b.business_id = p_business_id
    and b.branch_id = p_branch_id
    and b.product_id = p_product_id
    and b.quantity_remaining > 0
  order by
    (case when public.inventory_policy(p_business_id) = 'fefo'
          then b.expiry_date end) asc nulls last,
    b.received_at asc,
    b.id asc
  limit 1;
$$;

-- Receive stock: p_items is
-- [{"product_id": "...", "quantity": 100, "buying_price": 100,
--   "selling_price": 150, "expiry_date": "2027-01-31", "batch_number": "optional"}]
create or replace function public.receive_stock(
  p_business_id uuid,
  p_branch_id uuid,
  p_user_id uuid,
  p_items jsonb,
  p_supplier_id uuid default null,
  p_reference text default null,
  p_notes text default null,
  p_purchase_receipt_id uuid default null
)
returns uuid
language plpgsql
set search_path to ''
as $$
declare
  v_receipt_id uuid := gen_random_uuid();
  v_reference text;
  v_item jsonb;
  v_index integer := 0;
  v_product_id uuid;
  v_qty numeric;
  v_buy numeric;
  v_sell numeric;
  v_expiry date;
  v_batch_number text;
  v_new_stock numeric;
begin
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one stock item is required';
  end if;

  v_reference := coalesce(
    nullif(trim(p_reference), ''),
    'RCV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(v_receipt_id::text, '-', ''), 1, 8)
  );

  insert into public.stock_receipts (
    id, business_id, branch_id, supplier_id, purchase_receipt_id,
    reference, received_by, notes
  )
  values (
    v_receipt_id, p_business_id, p_branch_id, p_supplier_id, p_purchase_receipt_id,
    v_reference, p_user_id, p_notes
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_index := v_index + 1;

    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::numeric;
    v_buy := (v_item ->> 'buying_price')::numeric;
    v_sell := (v_item ->> 'selling_price')::numeric;
    v_expiry := nullif(v_item ->> 'expiry_date', '')::date;
    v_batch_number := coalesce(
      nullif(trim(v_item ->> 'batch_number'), ''),
      v_reference || '-' || v_index
    );

    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantity must be greater than zero (item %)', v_index;
    end if;
    if v_buy is null or v_buy < 0 or v_sell is null or v_sell < 0 then
      raise exception 'Buying and selling prices are required (item %)', v_index;
    end if;

    insert into public.stock_batches (
      business_id, branch_id, product_id, receipt_id, batch_number,
      quantity_received, quantity_remaining, buying_price, selling_price,
      expiry_date
    )
    values (
      p_business_id, p_branch_id, v_product_id, v_receipt_id, v_batch_number,
      v_qty, v_qty, v_buy, v_sell, v_expiry
    );

    insert into public.branch_product_stock as s (
      business_id, branch_id, product_id, quantity
    )
    values (p_business_id, p_branch_id, v_product_id, v_qty)
    on conflict (branch_id, product_id)
    do update set quantity = s.quantity + excluded.quantity,
                  updated_at = now()
    returning s.quantity into v_new_stock;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock,
      reference, notes, performed_by
    )
    values (
      p_business_id, p_branch_id, v_product_id, 'purchase',
      v_new_stock - v_qty, v_qty, v_new_stock,
      v_reference, p_notes, p_user_id
    );
  end loop;

  return v_receipt_id;
end;
$$;

-- Deduct stock for one sale line from batches (FEFO/FIFO) and record
-- exactly which batches and costs were used. Returns the weighted
-- average unit cost. Raises (and rolls everything back) if stock is short.
create or replace function public.allocate_sale_stock(
  p_business_id uuid,
  p_sale_item_id uuid,
  p_user_id uuid default null,
  p_policy text default null
)
returns numeric
language plpgsql
set search_path to ''
as $$
declare
  v_item record;
  v_policy text;
  v_batch record;
  v_needed numeric;
  v_take numeric;
  v_total_cost numeric := 0;
  v_new_stock numeric;
begin
  select i.id, i.product_id, i.quantity, i.unit_price,
         s.branch_id, s.sale_number, s.status
    into v_item
    from public.pos_sale_items i
    join public.pos_sales s
      on s.id = i.sale_id and s.business_id = i.business_id
   where i.id = p_sale_item_id
     and i.business_id = p_business_id
   for update of i;

  if not found then
    raise exception 'Sale item not found';
  end if;

  if v_item.status <> 'completed' then
    raise exception 'Stock can only be deducted for a completed sale';
  end if;

  if exists (
    select 1 from public.sale_item_batch_allocations a
     where a.sale_item_id = p_sale_item_id
       and a.business_id = p_business_id
  ) then
    raise exception 'Stock has already been allocated for this sale item';
  end if;

  v_policy := coalesce(p_policy, public.inventory_policy(p_business_id));
  v_needed := v_item.quantity;

  for v_batch in
    select b.id, b.quantity_remaining, b.buying_price
      from public.stock_batches b
     where b.business_id = p_business_id
       and b.branch_id = v_item.branch_id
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

    insert into public.sale_item_batch_allocations (
      business_id, sale_item_id, batch_id, quantity, unit_cost, unit_price
    )
    values (
      p_business_id, p_sale_item_id, v_batch.id, v_take,
      v_batch.buying_price, v_item.unit_price
    );

    v_total_cost := v_total_cost + v_take * v_batch.buying_price;
    v_needed := v_needed - v_take;
  end loop;

  if v_needed > 0 then
    raise exception 'Insufficient stock: % short', v_needed;
  end if;

  update public.branch_product_stock
     set quantity = quantity - v_item.quantity,
         updated_at = now()
   where business_id = p_business_id
     and branch_id = v_item.branch_id
     and product_id = v_item.product_id
  returning quantity into v_new_stock;

  if v_new_stock is null then
    raise exception 'No stock record exists for this product at this branch';
  end if;

  insert into public.stock_movements (
    business_id, branch_id, product_id, movement_type,
    previous_stock, quantity_changed, new_stock, reference, performed_by
  )
  values (
    p_business_id, v_item.branch_id, v_item.product_id, 'sale',
    v_new_stock + v_item.quantity, -v_item.quantity, v_new_stock,
    v_item.sale_number, p_user_id
  );

  update public.pos_sale_items
     set buying_price = round(v_total_cost / v_item.quantity, 2)
   where id = p_sale_item_id;

  return v_total_cost / v_item.quantity;
end;
$$;

-- Put a voided/refunded sale's stock back into the same batches.
-- Idempotent: allocations already reversed are skipped.
create or replace function public.reverse_sale_allocations(
  p_business_id uuid,
  p_sale_id uuid,
  p_user_id uuid default null
)
returns integer
language plpgsql
set search_path to ''
as $$
declare
  v_alloc record;
  v_branch_id uuid;
  v_sale_number text;
  v_product_id uuid;
  v_new_stock numeric;
  v_count integer := 0;
begin
  select s.branch_id, s.sale_number
    into v_branch_id, v_sale_number
    from public.pos_sales s
   where s.id = p_sale_id and s.business_id = p_business_id;

  if not found then
    raise exception 'Sale not found';
  end if;

  for v_alloc in
    select a.id, a.batch_id, a.quantity, i.product_id
      from public.sale_item_batch_allocations a
      join public.pos_sale_items i
        on i.id = a.sale_item_id and i.business_id = a.business_id
     where i.sale_id = p_sale_id
       and a.business_id = p_business_id
       and a.reversed_at is null
     order by a.id
       for update of a
  loop
    update public.stock_batches
       set quantity_remaining = quantity_remaining + v_alloc.quantity
     where id = v_alloc.batch_id and business_id = p_business_id;

    update public.sale_item_batch_allocations
       set reversed_at = now()
     where id = v_alloc.id;

    update public.branch_product_stock
       set quantity = quantity + v_alloc.quantity,
           updated_at = now()
     where business_id = p_business_id
       and branch_id = v_branch_id
       and product_id = v_alloc.product_id
    returning quantity into v_new_stock;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock, reference, notes, performed_by
    )
    values (
      p_business_id, v_branch_id, v_alloc.product_id, 'return',
      v_new_stock - v_alloc.quantity, v_alloc.quantity, v_new_stock,
      v_sale_number, 'Sale reversed', p_user_id
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Immediate transfer between two branches of the same business.
-- p_items: [{"product_id": "...", "quantity": 10}]
-- Source batches are consumed by policy (FEFO/FIFO). The destination
-- receives new batches that COPY buying price, selling price, expiry
-- and original received date, linked back through source_batch_id.
create or replace function public.execute_stock_transfer(
  p_business_id uuid,
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_user_id uuid,
  p_items jsonb,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path to ''
as $$
declare
  v_transfer_id uuid := gen_random_uuid();
  v_in_receipt_id uuid := gen_random_uuid();
  v_reference text;
  v_policy text;
  v_item jsonb;
  v_product_id uuid;
  v_qty numeric;
  v_needed numeric;
  v_take numeric;
  v_batch record;
  v_dest_batch_id uuid;
  v_src_stock numeric;
  v_dst_stock numeric;
begin
  if p_from_branch_id = p_to_branch_id then
    raise exception 'Source and destination branches must differ';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one transfer item is required';
  end if;

  v_policy := public.inventory_policy(p_business_id);

  v_reference := coalesce(
    nullif(trim(p_reference), ''),
    'TRF-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(v_transfer_id::text, '-', ''), 1, 8)
  );

  insert into public.stock_transfers (
    id, business_id, reference, from_branch_id, to_branch_id,
    status, initiated_by, completed_by, completed_at, notes
  )
  values (
    v_transfer_id, p_business_id, v_reference, p_from_branch_id, p_to_branch_id,
    'completed', p_user_id, p_user_id, now(), p_notes
  );

  -- Receipt record on the destination side, so batches keep their lineage.
  insert into public.stock_receipts (
    id, business_id, branch_id, reference, received_by, notes
  )
  values (
    v_in_receipt_id, p_business_id, p_to_branch_id, v_reference || '-IN',
    p_user_id, 'Transfer in: ' || v_reference
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'quantity')::numeric;

    if v_qty is null or v_qty <= 0 then
      raise exception 'Transfer quantity must be greater than zero';
    end if;

    v_needed := v_qty;

    for v_batch in
      select b.id, b.quantity_remaining, b.batch_number, b.buying_price,
             b.selling_price, b.expiry_date, b.received_at
        from public.stock_batches b
       where b.business_id = p_business_id
         and b.branch_id = p_from_branch_id
         and b.product_id = v_product_id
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

      insert into public.stock_batches (
        business_id, branch_id, product_id, receipt_id, batch_number,
        quantity_received, quantity_remaining, buying_price, selling_price,
        expiry_date, source_batch_id, received_at
      )
      values (
        p_business_id, p_to_branch_id, v_product_id, v_in_receipt_id,
        v_batch.batch_number || '/' || v_reference,
        v_take, v_take, v_batch.buying_price, v_batch.selling_price,
        v_batch.expiry_date, v_batch.id, v_batch.received_at
      )
      returning id into v_dest_batch_id;

      insert into public.stock_transfer_items (
        business_id, transfer_id, product_id, source_batch_id,
        destination_batch_id, quantity
      )
      values (
        p_business_id, v_transfer_id, v_product_id, v_batch.id,
        v_dest_batch_id, v_take
      );

      v_needed := v_needed - v_take;
    end loop;

    if v_needed > 0 then
      raise exception 'Insufficient stock to transfer: % short', v_needed;
    end if;

    update public.branch_product_stock
       set quantity = quantity - v_qty, updated_at = now()
     where business_id = p_business_id
       and branch_id = p_from_branch_id
       and product_id = v_product_id
    returning quantity into v_src_stock;

    insert into public.branch_product_stock as s (
      business_id, branch_id, product_id, quantity
    )
    values (p_business_id, p_to_branch_id, v_product_id, v_qty)
    on conflict (branch_id, product_id)
    do update set quantity = s.quantity + excluded.quantity,
                  updated_at = now()
    returning s.quantity into v_dst_stock;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock, reference, notes, performed_by
    )
    values
      (p_business_id, p_from_branch_id, v_product_id, 'transfer_out',
       v_src_stock + v_qty, -v_qty, v_src_stock, v_reference, p_notes, p_user_id),
      (p_business_id, p_to_branch_id, v_product_id, 'transfer_in',
       v_dst_stock - v_qty, v_qty, v_dst_stock, v_reference, p_notes, p_user_id);
  end loop;

  return v_transfer_id;
end;
$$;

-- Lock the functions to the backend role.
revoke all on function public.receive_stock(uuid, uuid, uuid, jsonb, uuid, text, text, uuid)
  from public, anon, authenticated;
revoke all on function public.allocate_sale_stock(uuid, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.reverse_sale_allocations(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.execute_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text, text)
  from public, anon, authenticated;
revoke all on function public.next_batch_for_sale(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.inventory_policy(uuid)
  from public, anon, authenticated;

-- ============================================================
-- OPENING BATCHES for any stock that already exists (none expected).
-- One system receipt per branch; priced from the catalogue.
-- ============================================================

do $$
declare
  v_row record;
  v_receipt_id uuid;
begin
  for v_row in
    select distinct s.business_id, s.branch_id
      from public.branch_product_stock s
     where s.quantity > 0
       and not exists (
         select 1 from public.stock_batches b
          where b.branch_id = s.branch_id and b.business_id = s.business_id
       )
  loop
    v_receipt_id := gen_random_uuid();

    insert into public.stock_receipts (
      id, business_id, branch_id, reference, notes
    )
    values (
      v_receipt_id, v_row.business_id, v_row.branch_id,
      'OPENING-' || substr(replace(v_row.branch_id::text, '-', ''), 1, 8),
      'Opening balance created by batch inventory migration'
    );

    insert into public.stock_batches (
      business_id, branch_id, product_id, receipt_id, batch_number,
      quantity_received, quantity_remaining, buying_price, selling_price
    )
    select s.business_id, s.branch_id, s.product_id, v_receipt_id,
           'OPENING', s.quantity, s.quantity,
           coalesce(p.buying_price, 0), coalesce(p.price, 0)
      from public.branch_product_stock s
      join public.products p
        on p.id = s.product_id and p.business_id = s.business_id
     where s.business_id = v_row.business_id
       and s.branch_id = v_row.branch_id
       and s.quantity > 0;
  end loop;
end;
$$;

-- ============================================================
-- REPORT VIEWS (security_invoker: the viewer's RLS applies)
-- ============================================================

create or replace view public.report_batch_valuation
with (security_invoker = true) as
select
  b.business_id,
  b.branch_id,
  br.name as branch_name,
  b.product_id,
  p.name as product_name,
  b.id as batch_id,
  b.batch_number,
  b.received_at,
  b.expiry_date,
  b.quantity_received,
  b.quantity_remaining,
  b.buying_price,
  b.selling_price,
  b.quantity_remaining * b.buying_price as stock_cost_value,
  b.quantity_remaining * b.selling_price as potential_sales_value
from public.stock_batches b
join public.branches br on br.id = b.branch_id and br.business_id = b.business_id
join public.products p on p.id = b.product_id and p.business_id = b.business_id
where b.quantity_remaining > 0;

create or replace view public.report_batch_profitability
with (security_invoker = true) as
select
  a.business_id,
  s.branch_id,
  date(s.sold_at) as sale_date,
  i.product_id,
  a.batch_id,
  sum(a.quantity) as quantity_sold,
  sum(a.quantity * a.unit_price) as revenue,
  sum(a.quantity * a.unit_cost) as cost,
  sum(a.quantity * (a.unit_price - a.unit_cost)) as gross_profit
from public.sale_item_batch_allocations a
join public.pos_sale_items i on i.id = a.sale_item_id and i.business_id = a.business_id
join public.pos_sales s on s.id = i.sale_id and s.business_id = i.business_id
where a.reversed_at is null
  and s.status <> 'voided'
group by a.business_id, s.branch_id, date(s.sold_at), i.product_id, a.batch_id;

-- Should return no rows: batch totals must equal the branch stock balance.
create or replace view public.report_batch_reconciliation
with (security_invoker = true) as
select
  s.business_id,
  s.branch_id,
  s.product_id,
  s.quantity as branch_stock,
  coalesce(sum(b.quantity_remaining), 0) as batch_total
from public.branch_product_stock s
left join public.stock_batches b
  on b.business_id = s.business_id
 and b.branch_id = s.branch_id
 and b.product_id = s.product_id
group by s.business_id, s.branch_id, s.product_id, s.quantity
having s.quantity <> coalesce(sum(b.quantity_remaining), 0);
