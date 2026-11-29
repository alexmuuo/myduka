-- Owner switch for customer accounts (additive, idempotent).
-- When false, the shop offers no sign-up or sign-in and hides the account links.
alter table public.storefront_settings
  add column if not exists allow_customer_accounts boolean not null default true;
