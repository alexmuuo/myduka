-- MyDuka storefront customer accounts (step B2).
-- Additive and idempotent. Run in the Supabase SQL editor after a backup.
--
-- A customer account belongs to ONE business shop: the same person signing up
-- at two shops gets two separate customers rows and two separate credentials.
--
-- Passwords live in their own table, never on public.customers, so the
-- existing customers policies and the Supabase browser client can never read
-- a password hash. The table has row level security on, no policies, and no
-- privileges for anon or authenticated; only the backend (database owner
-- connection) reads or writes it.

create table if not exists public.customer_credentials (
  customer_id uuid primary key,
  business_id uuid not null,
  login_phone text not null,
  login_email text,
  password_hash text not null,
  failed_login_count integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  password_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint customer_credentials_customer_fkey
    foreign key (customer_id, business_id)
    references public.customers (id, business_id) on delete cascade,
  constraint customer_credentials_email_lower_check
    check (login_email is null or login_email = lower(login_email))
);

-- One account per phone and per email within a shop.
create unique index if not exists customer_credentials_business_phone_key
  on public.customer_credentials (business_id, login_phone);

create unique index if not exists customer_credentials_business_email_key
  on public.customer_credentials (business_id, login_email)
  where login_email is not null;

alter table public.customer_credentials enable row level security;
revoke all on public.customer_credentials from anon, authenticated;

-- At most one default saved address per customer.
create unique index if not exists customer_addresses_one_default_key
  on public.customer_addresses (customer_id)
  where is_default is true;

-- Order history is looked up by customer within a business.
create index if not exists online_orders_business_customer_placed_idx
  on public.online_orders (business_id, customer_id, placed_at desc)
  where customer_id is not null;
