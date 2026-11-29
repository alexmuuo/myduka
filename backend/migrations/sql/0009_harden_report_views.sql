-- Security hardening found by the Supabase security advisor (29 Nov 2026).
-- Additive and idempotent.
--
-- The eight legacy report_* views from the baseline ran with their owner's
-- rights and were readable by the public `anon` role, so anyone holding the
-- public anon key could read every business's figures through /rest/v1.
-- Make them security_invoker (the viewer's RLS applies) and remove the
-- anon grant. The Flask backend connects as the database owner and is
-- unaffected.

alter view if exists public.report_pos_daily             set (security_invoker = true);
alter view if exists public.report_online_daily          set (security_invoker = true);
alter view if exists public.report_branch_performance    set (security_invoker = true);
alter view if exists public.report_product_performance   set (security_invoker = true);
alter view if exists public.report_inventory_valuation   set (security_invoker = true);
alter view if exists public.report_low_stock             set (security_invoker = true);
alter view if exists public.report_payment_methods       set (security_invoker = true);
alter view if exists public.report_cashier_performance   set (security_invoker = true);

revoke all on public.report_pos_daily, public.report_online_daily,
  public.report_branch_performance, public.report_product_performance,
  public.report_inventory_valuation, public.report_low_stock,
  public.report_payment_methods, public.report_cashier_performance,
  public.report_batch_valuation, public.report_batch_profitability,
  public.report_batch_reconciliation
  from anon;

-- Trigger function: nobody needs to call it through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Pin the search path of the one trigger function that had none.
alter function public.set_categories_updated_at() set search_path = public;
