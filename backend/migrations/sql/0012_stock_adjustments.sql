-- ============================================================
-- 0012: Stock adjustments (damage, expiry, count corrections)
--
-- Run in the Supabase SQL editor (or any psql session) after 0011.
-- Safe to run twice.
--
-- One call changes the quantity of specific batches at one branch:
--   * a negative change takes stock out of the chosen batch;
--   * a positive change adds a NEW batch that copies the chosen batch's
--     prices and expiry (source_batch_id keeps the lineage), exactly like a
--     transfer-in does. quantity_received is never inflated, so receipt and
--     valuation history stay true.
-- Every item writes a stock_movements row (damage, correction or adjustment)
-- with the reason, and the whole call succeeds or fails together.
-- ============================================================

create or replace function public.adjust_stock(
  p_business_id uuid,
  p_branch_id uuid,
  p_user_id uuid,
  p_movement_type text,
  p_reason text,
  p_items jsonb,
  p_reference text default null
)
returns text
language plpgsql
set search_path to ''
as $$
declare
  v_adjustment_id uuid := gen_random_uuid();
  v_reference text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_receipt_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_batch_id uuid;
  v_change numeric;
  v_batch record;
  v_new_stock numeric;
  v_seen uuid[] := '{}';
begin
  if p_movement_type is null
     or p_movement_type not in ('adjustment', 'damage', 'correction') then
    raise exception 'ADJUST: Unknown adjustment type';
  end if;

  if length(v_reason) < 3 then
    raise exception 'ADJUST: A reason is required';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'ADJUST: At least one item is required';
  end if;

  perform 1
    from public.branches
   where id = p_branch_id and business_id = p_business_id;

  if not found then
    raise exception 'ADJUST: Branch not found';
  end if;

  v_reference := coalesce(
    nullif(trim(p_reference), ''),
    'ADJ-' || to_char(now(), 'YYYYMMDD') || '-'
      || substr(replace(v_adjustment_id::text, '-', ''), 1, 8)
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_batch_id := (v_item ->> 'batch_id')::uuid;
    v_change := (v_item ->> 'quantity_change')::numeric;

    if v_change is null or v_change = 0 then
      raise exception 'ADJUST: A quantity change cannot be zero';
    end if;

    if p_movement_type = 'damage' and v_change > 0 then
      raise exception 'ADJUST: Damaged or expired stock can only be removed';
    end if;

    if v_batch_id = any (v_seen) then
      raise exception 'ADJUST: Each batch can appear only once';
    end if;

    v_seen := v_seen || v_batch_id;

    select b.id, b.quantity_remaining, b.batch_number, b.buying_price,
           b.selling_price, b.expiry_date, b.received_at
      into v_batch
      from public.stock_batches b
     where b.id = v_batch_id
       and b.business_id = p_business_id
       and b.branch_id = p_branch_id
       and b.product_id = v_product_id
       for update of b;

    if not found then
      raise exception 'ADJUST: Batch not found for this branch and product';
    end if;

    if v_change < 0 then
      if v_batch.quantity_remaining < -v_change then
        raise exception 'Insufficient stock in batch %: only % left',
          v_batch.batch_number, v_batch.quantity_remaining;
      end if;

      update public.stock_batches
         set quantity_remaining = quantity_remaining + v_change
       where id = v_batch.id;
    else
      if v_receipt_id is null then
        v_receipt_id := gen_random_uuid();

        insert into public.stock_receipts (
          id, business_id, branch_id, reference, received_by, notes
        )
        values (
          v_receipt_id, p_business_id, p_branch_id, v_reference || '-ADJ',
          p_user_id, 'Stock adjustment: ' || v_reason
        );
      end if;

      insert into public.stock_batches (
        business_id, branch_id, product_id, receipt_id, batch_number,
        quantity_received, quantity_remaining, buying_price, selling_price,
        expiry_date, source_batch_id, received_at
      )
      values (
        p_business_id, p_branch_id, v_product_id, v_receipt_id,
        v_batch.batch_number || '/' || v_reference,
        v_change, v_change, v_batch.buying_price, v_batch.selling_price,
        v_batch.expiry_date, v_batch.id, v_batch.received_at
      );
    end if;

    update public.branch_product_stock
       set quantity = quantity + v_change, updated_at = now()
     where business_id = p_business_id
       and branch_id = p_branch_id
       and product_id = v_product_id
    returning quantity into v_new_stock;

    if not found then
      raise exception 'ADJUST: No stock record for this product at this branch';
    end if;

    insert into public.stock_movements (
      business_id, branch_id, product_id, movement_type,
      previous_stock, quantity_changed, new_stock, reference, notes, performed_by
    )
    values (
      p_business_id, p_branch_id, v_product_id, p_movement_type,
      v_new_stock - v_change, v_change, v_new_stock, v_reference, v_reason,
      p_user_id
    );
  end loop;

  return v_reference;
end;
$$;

-- Like the other stock functions, only the backend role may call it.
revoke all on function public.adjust_stock(uuid, uuid, uuid, text, text, jsonb, text)
  from public, anon, authenticated;
