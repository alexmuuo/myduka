-- Throttle for password reset emails (additive, idempotent).
-- One reset email per customer account every few minutes, enforced by the
-- backend with an atomic UPDATE on this column.
alter table public.customer_credentials
  add column if not exists reset_requested_at timestamptz;
