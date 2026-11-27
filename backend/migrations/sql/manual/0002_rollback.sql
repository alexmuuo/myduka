-- MANUAL ROLLBACK of 0002. DESTROYS all batch, receipt, allocation and transfer data.
-- Only run on a database where these tables are empty or the data is disposable.
drop view if exists public.report_batch_reconciliation;
drop view if exists public.report_batch_profitability;
drop view if exists public.report_batch_valuation;
drop function if exists public.execute_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text, text);
drop function if exists public.reverse_sale_allocations(uuid, uuid, uuid);
drop function if exists public.allocate_sale_stock(uuid, uuid, uuid, text);
drop function if exists public.receive_stock(uuid, uuid, uuid, jsonb, uuid, text, text, uuid);
drop function if exists public.next_batch_for_sale(uuid, uuid, uuid);
drop function if exists public.inventory_policy(uuid);
drop table if exists public.stock_transfer_items;
drop table if exists public.stock_transfers;
drop table if exists public.sale_item_batch_allocations;
drop table if exists public.stock_batches;
drop table if exists public.stock_receipts;
