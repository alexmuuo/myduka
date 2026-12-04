-- ============================================================
-- 0018: who is delivering an online order
--
-- Run in the Supabase SQL editor after 0017. Safe to run twice.
--
-- A shop records the delivery person (a rider or driver, often not a system
-- user) on a delivery order: a name and a phone number. It is free text on
-- purpose. Anything fancier (driver accounts, live tracking) can wait until a
-- shop asks for it.
-- ============================================================

alter table public.online_orders add column if not exists delivery_person_name text;
alter table public.online_orders add column if not exists delivery_person_phone text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'online_orders_delivery_person_len') then
    alter table public.online_orders add constraint online_orders_delivery_person_len
      check (char_length(coalesce(delivery_person_name, '')) <= 80
         and char_length(coalesce(delivery_person_phone, '')) <= 25);
  end if;
end $$;
