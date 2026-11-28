-- Test data: one business, two branches, four products, batches via the real
-- receive_stock function (FEFO: the earlier-expiry maize batch sells first).
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000000aa', 'owner@example.test');

insert into public.businesses (id, name, slug)
values ('00000000-0000-0000-0000-000000000b01', 'Agro Ltd', 'agro');

insert into public.branches (id, business_id, name, is_main) values
  ('00000000-0000-0000-0000-00000000b0b1', '00000000-0000-0000-0000-000000000b01', 'Main Branch', true),
  ('00000000-0000-0000-0000-00000000b0b2', '00000000-0000-0000-0000-000000000b01', 'Second', false);

insert into public.categories (id, business_id, name)
values ('00000000-0000-0000-0000-00000000ca01', '00000000-0000-0000-0000-000000000b01', 'Seeds');

insert into public.products (id, business_id, category_id, name, unit, price) values
  ('00000000-0000-0000-0000-000000000a01', '00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-00000000ca01', 'Maize seed', 'kg', 100),
  ('00000000-0000-0000-0000-000000000a02', '00000000-0000-0000-0000-000000000b01', null, 'Fertiliser', 'bag', 2000),
  ('00000000-0000-0000-0000-000000000a03', '00000000-0000-0000-0000-000000000b01', null, 'No stock item', 'piece', 50),
  ('00000000-0000-0000-0000-000000000a04', '00000000-0000-0000-0000-000000000b01', null, 'Last unit', 'piece', 500);

select public.receive_stock(
  '00000000-0000-0000-0000-000000000b01',
  '00000000-0000-0000-0000-00000000b0b1',
  '00000000-0000-0000-0000-0000000000aa',
  '[{"product_id":"00000000-0000-0000-0000-000000000a01","quantity":5,"buying_price":60,"selling_price":120,"expiry_date":"2027-01-01"},
    {"product_id":"00000000-0000-0000-0000-000000000a01","quantity":10,"buying_price":70,"selling_price":140,"expiry_date":"2027-06-01"},
    {"product_id":"00000000-0000-0000-0000-000000000a02","quantity":1,"buying_price":1500,"selling_price":2200},
    {"product_id":"00000000-0000-0000-0000-000000000a04","quantity":1,"buying_price":300,"selling_price":500}]'::jsonb
) is not null as received;

insert into public.storefront_settings (business_id, slug, is_published, minimum_order_amount, store_name)
values ('00000000-0000-0000-0000-000000000b01', 'agro', true, 100, 'Agro Shop');
