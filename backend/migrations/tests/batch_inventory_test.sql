-- Functional test for 0001 + 0002. Run on a SCRATCH database only (it inserts test rows).
-- It needs Supabase-like stand-ins: roles anon/authenticated/service_role, an auth.users table,
-- auth.uid(), and default table privileges for the API roles. See docs/BATCH_INVENTORY_DESIGN.md.
-- Each "expect" in a label states the correct result; errors marked "must fail" are intended.
\set ON_ERROR_STOP off
\pset tuples_only on
\pset format unaligned
-- seed
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000a1','owner@x.test'),
 ('00000000-0000-0000-0000-0000000000c1','cashier@x.test'),
 ('00000000-0000-0000-0000-0000000000b2','other@x.test');
insert into public.businesses(id,name,slug) values
 ('11111111-1111-1111-1111-111111111111','Biz A','biz-a'),
 ('22222222-2222-2222-2222-222222222222','Biz B','biz-b');
insert into public.business_members(business_id,user_id,role) values
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000a1','owner'),
 ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000c1','cashier'),
 ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-0000000000b2','owner');
insert into public.branches(id,business_id,name,is_main) values
 ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Main',true),
 ('aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','Second',false),
 ('bbbbbbbb-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','B Main',true);
insert into public.branch_staff(business_id,branch_id,user_id) values ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1');
insert into public.products(id,business_id,name,buying_price,price) values
 ('dddddddd-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Bottle',100,150);

\echo === T1 receive two batches (100@100/150, 50@110/170)
select public.receive_stock('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":100,"buying_price":100,"selling_price":150,"batch_number":"B1"}]'::jsonb) is not null;
select pg_sleep(0.01);
select public.receive_stock('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":50,"buying_price":110,"selling_price":170,"batch_number":"B2"}]'::jsonb) is not null;
select 'batches:', batch_number, quantity_remaining, buying_price, selling_price from public.stock_batches order by batch_number;
select 'aggregate stock (expect 150):', quantity from public.branch_product_stock;
select 'next batch price (expect B1 150):', selling_price from public.next_batch_for_sale('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001');

\echo === T2 sale of 120 spans B1(100)+B2(20)
insert into public.pos_sales(id,business_id,branch_id,cashier_id,sale_number,status)
 values ('55555555-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1','S-1','completed');
insert into public.pos_sale_items(id,business_id,sale_id,product_id,product_name,quantity,unit_price,line_total)
 values ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','55555555-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001','Bottle',120,150,18000);
select 'avg cost (expect (100*100+20*110)/120=101.6667):', round(public.allocate_sale_stock('11111111-1111-1111-1111-111111111111','66666666-0000-0000-0000-000000000001'),4);
select 'allocations:', b.batch_number, a.quantity, a.unit_cost from public.sale_item_batch_allocations a join public.stock_batches b on b.id=a.batch_id order by b.batch_number;
select 'remaining (expect B1 0, B2 30):', batch_number, quantity_remaining from public.stock_batches order by batch_number;
select 'aggregate (expect 30):', quantity from public.branch_product_stock;
select 'line buying_price stored (expect 101.67):', buying_price from public.pos_sale_items;

\echo === T3 double allocation must fail
select public.allocate_sale_stock('11111111-1111-1111-1111-111111111111','66666666-0000-0000-0000-000000000001');

\echo === T4 oversell must fail and roll back
insert into public.pos_sales(id,business_id,branch_id,cashier_id,sale_number,status)
 values ('55555555-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1','S-2','completed');
insert into public.pos_sale_items(id,business_id,sale_id,product_id,product_name,quantity,unit_price,line_total)
 values ('66666666-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','55555555-0000-0000-0000-000000000002','dddddddd-0000-0000-0000-000000000001','Bottle',31,170,5270);
select public.allocate_sale_stock('11111111-1111-1111-1111-111111111111','66666666-0000-0000-0000-000000000002');
select 'after failed oversell (expect B2 30, agg 30, 2 allocations):', (select quantity_remaining from public.stock_batches where batch_number='B2'), (select quantity from public.branch_product_stock), (select count(*) from public.sale_item_batch_allocations);

\echo === T5 wrong business id must fail
select public.allocate_sale_stock('22222222-2222-2222-2222-222222222222','66666666-0000-0000-0000-000000000002');

\echo === T6 transfer 20 to Second branch (from B2 only)
select public.execute_stock_transfer('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":20}]'::jsonb,'TRF-TEST') is not null;
select 'dest batch (expect 20 @110/170, source=B2):', d.batch_number, d.quantity_remaining, d.buying_price, d.selling_price, s.batch_number as source
  from public.stock_batches d join public.stock_batches s on s.id=d.source_batch_id;
select 'stock by branch (expect Main 10, Second 20):', br.name, bps.quantity from public.branch_product_stock bps join public.branches br on br.id=bps.branch_id order by br.name;
\echo -- duplicate transfer reference must fail
select public.execute_stock_transfer('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'TRF-TEST');
\echo -- transfer to a branch of another business must fail
select public.execute_stock_transfer('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":1}]'::jsonb);

\echo === T7 reverse the sale S-1
select 'reversed count (expect 2):', public.reverse_sale_allocations('11111111-1111-1111-1111-111111111111','55555555-0000-0000-0000-000000000001');
select 'second reverse (expect 0):', public.reverse_sale_allocations('11111111-1111-1111-1111-111111111111','55555555-0000-0000-0000-000000000001');
select 'remaining after reverse (expect B1 100, B2 30):', batch_number, quantity_remaining from public.stock_batches where branch_id='aaaaaaaa-0000-0000-0000-000000000001' order by batch_number;

\echo === T8 reconciliation (expect zero rows)
select count(*) from public.report_batch_reconciliation;
select 'valuation cost (expect 13300 = B1 100*100 + B2 30*110):', sum(stock_cost_value) from public.report_batch_valuation where branch_id='aaaaaaaa-0000-0000-0000-000000000001';

\echo === T9 FEFO beats FIFO when a later batch expires sooner
select public.receive_stock('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',
 '[{"product_id":"dddddddd-0000-0000-0000-000000000001","quantity":5,"buying_price":90,"selling_price":140,"expiry_date":"2026-12-31","batch_number":"B3-EXP"}]'::jsonb) is not null;
select 'next batch (expect B3-EXP):', batch_id = (select id from public.stock_batches where batch_number='B3-EXP') from public.next_batch_for_sale('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001');
update public.business_settings set settings = '{"inventory":{"allocation":"fifo"}}' where business_id='11111111-1111-1111-1111-111111111111';
insert into public.business_settings(business_id, settings) select '11111111-1111-1111-1111-111111111111','{"inventory":{"allocation":"fifo"}}' where not exists (select 1 from public.business_settings where business_id='11111111-1111-1111-1111-111111111111');
select 'policy (expect fifo):', public.inventory_policy('11111111-1111-1111-1111-111111111111');
select 'next batch under FIFO (expect B1):', b.batch_number from public.next_batch_for_sale('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001') n join public.stock_batches b on b.id=n.batch_id;

\echo === T10 security: cashier/outsider via RLS, and RPC lockdown
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'cashier sees batches (expect 0):', count(*) from public.stock_batches;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select 'owner sees batches (expect >0):', count(*) > 0 from public.stock_batches;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select 'other business owner sees (expect 0):', count(*) from public.stock_batches;
\echo -- authenticated user calling the function directly must be denied
select public.receive_stock('22222222-2222-2222-2222-222222222222','bbbbbbbb-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','[]'::jsonb);
\echo -- authenticated direct write must be denied
insert into public.stock_batches(business_id,branch_id,product_id,receipt_id,batch_number,quantity_received,quantity_remaining,buying_price,selling_price) values ('22222222-2222-2222-2222-222222222222','bbbbbbbb-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001',gen_random_uuid(),'X',1,1,1,1);
reset role;
