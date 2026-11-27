-- MyDuka baseline schema, captured from the live Supabase project on 2026-11-27.
-- Generated from catalog introspection (columns, constraints, indexes, functions,
-- triggers, RLS policies, views). For a NEW Supabase project run it once; for the
-- EXISTING project do NOT run it, mark it applied with: flask db stamp 0001_baseline.
-- UNVERIFIED: not executed against a database. Policies are emitted as PERMISSIVE.

create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

create table if not exists public."branch_product_stock" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "product_id" uuid not null,
  "quantity" numeric(12,3) default 0 not null,
  "reorder_level" numeric(12,3) default 0,
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."branch_staff" (
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "user_id" uuid not null,
  "is_active" boolean default true,
  "assigned_at" timestamp with time zone default now()
);

create table if not exists public."branches" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "name" text not null,
  "phone" text,
  "address" text,
  "is_main" boolean default false,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."business_audit_logs" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "user_id" uuid,
  "action" text not null,
  "entity_type" text not null,
  "entity_id" uuid,
  "old_values" jsonb,
  "new_values" jsonb,
  "ip_address" inet,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."business_domains" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "domain" text not null,
  "domain_type" text default 'subdomain'::text not null,
  "verification_status" text default 'pending'::text not null,
  "is_primary" boolean default false,
  "verified_at" timestamp with time zone,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."business_invitations" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "email" text not null,
  "role" text default 'cashier'::text not null,
  "invitation_token" text default encode(gen_random_bytes(32), 'hex'::text) not null,
  "invited_by" uuid,
  "expires_at" timestamp with time zone default (now() + '7 days'::interval),
  "accepted_at" timestamp with time zone,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."business_members" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "user_id" uuid not null,
  "role" text default 'cashier'::text not null,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."business_settings" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "currency" text default 'KES'::text not null,
  "timezone" text default 'Africa/Nairobi'::text not null,
  "tax_enabled" boolean default false,
  "tax_rate" numeric(6,3) default 0,
  "receipt_footer" text,
  "receipt_prefix" text default 'POS'::text,
  "allow_negative_stock" boolean default false,
  "default_payment_methods" text[] default ARRAY['cash'::text, 'mpesa'::text],
  "settings" jsonb default '{}'::jsonb,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."businesses" (
  "id" uuid default gen_random_uuid() not null,
  "name" text not null,
  "slug" text not null,
  "phone" text,
  "email" text,
  "address" text,
  "logo_url" text,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."categories" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "name" text not null,
  "description" text,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."customer_addresses" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "customer_id" uuid not null,
  "recipient_name" text not null,
  "phone" text not null,
  "address_line" text not null,
  "city" text,
  "county" text,
  "postal_code" text,
  "delivery_instructions" text,
  "is_default" boolean default false,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."customers" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "auth_user_id" uuid,
  "full_name" text not null,
  "email" text,
  "phone" text not null,
  "notes" text,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."notification_preferences" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "user_id" uuid not null,
  "email_enabled" boolean default true,
  "in_app_enabled" boolean default true,
  "sms_enabled" boolean default false,
  "new_sale" boolean default true,
  "new_online_order" boolean default true,
  "low_stock" boolean default true,
  "payment_received" boolean default true,
  "refund_processed" boolean default true,
  "employee_activity" boolean default false,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."notifications" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "user_id" uuid not null,
  "notification_type" text not null,
  "title" text not null,
  "message" text not null,
  "reference_type" text,
  "reference_id" uuid,
  "is_read" boolean default false,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."online_order_items" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "order_id" uuid not null,
  "product_id" uuid not null,
  "product_name" text not null,
  "product_sku" text,
  "quantity" numeric(12,3) not null,
  "unit" text,
  "unit_price" numeric(12,2) not null,
  "buying_price" numeric(12,2) default 0 not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "line_total" numeric(12,2) not null,
  "is_portion_sale" boolean default false,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."online_order_payments" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "order_id" uuid not null,
  "payment_method" text not null,
  "amount" numeric(12,2) not null,
  "transaction_reference" text,
  "payment_status" text default 'pending'::text not null,
  "payment_provider" text,
  "paid_at" timestamp with time zone,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."online_orders" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "customer_id" uuid,
  "address_id" uuid,
  "order_number" text not null,
  "order_status" text default 'pending'::text not null,
  "payment_status" text default 'pending'::text not null,
  "fulfillment_type" text default 'delivery'::text not null,
  "subtotal" numeric(12,2) default 0 not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "delivery_fee" numeric(12,2) default 0 not null,
  "tax_amount" numeric(12,2) default 0 not null,
  "total_amount" numeric(12,2) default 0 not null,
  "amount_paid" numeric(12,2) default 0 not null,
  "customer_name" text not null,
  "customer_phone" text not null,
  "customer_email" text,
  "delivery_address" text,
  "delivery_city" text,
  "delivery_county" text,
  "delivery_instructions" text,
  "customer_notes" text,
  "internal_notes" text,
  "placed_at" timestamp with time zone default now(),
  "confirmed_at" timestamp with time zone,
  "delivered_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."order_status_history" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "order_id" uuid not null,
  "previous_status" text,
  "new_status" text not null,
  "notes" text,
  "changed_by" uuid,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."platform_admins" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "is_active" boolean default true not null,
  "created_at" timestamp with time zone default now() not null
);

create table if not exists public."pos_refund_items" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "refund_id" uuid not null,
  "sale_item_id" uuid not null,
  "quantity" numeric(12,3) not null,
  "refund_amount" numeric(12,2) not null,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."pos_refunds" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "sale_id" uuid not null,
  "refund_number" text not null,
  "refund_amount" numeric(12,2) not null,
  "refund_method" text not null,
  "reason" text,
  "processed_by" uuid,
  "status" text default 'completed'::text not null,
  "refunded_at" timestamp with time zone default now()
);

create table if not exists public."pos_sale_items" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "sale_id" uuid not null,
  "product_id" uuid not null,
  "product_name" text not null,
  "product_sku" text,
  "quantity" numeric(12,3) not null,
  "unit" text,
  "unit_price" numeric(12,2) not null,
  "buying_price" numeric(12,2) default 0 not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "line_total" numeric(12,2) not null,
  "is_portion_sale" boolean default false,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."pos_sale_payments" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "sale_id" uuid not null,
  "payment_method" text not null,
  "amount" numeric(12,2) not null,
  "transaction_reference" text,
  "notes" text,
  "paid_at" timestamp with time zone default now()
);

create table if not exists public."pos_sales" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "cashier_id" uuid not null,
  "shift_id" uuid,
  "sale_number" text not null,
  "status" text default 'completed'::text not null,
  "subtotal" numeric(12,2) default 0 not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "tax_amount" numeric(12,2) default 0 not null,
  "total_amount" numeric(12,2) default 0 not null,
  "amount_paid" numeric(12,2) default 0 not null,
  "change_amount" numeric(12,2) default 0 not null,
  "notes" text,
  "sold_at" timestamp with time zone default now(),
  "voided_at" timestamp with time zone,
  "voided_by" uuid,
  "void_reason" text,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."pos_shifts" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "cashier_id" uuid not null,
  "opening_cash" numeric(12,2) default 0 not null,
  "closing_cash" numeric(12,2),
  "expected_cash" numeric(12,2),
  "cash_difference" numeric(12,2),
  "status" text default 'open'::text not null,
  "opened_at" timestamp with time zone default now(),
  "closed_at" timestamp with time zone,
  "notes" text
);

create table if not exists public."product_suppliers" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "product_id" uuid not null,
  "supplier_id" uuid not null,
  "supplier_price" numeric(12,2) default 0,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."products" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "category_id" uuid,
  "name" text not null,
  "sku" text,
  "barcode" text,
  "description" text,
  "image_url" text,
  "unit" text default 'piece'::text not null,
  "buying_price" numeric(12,2) default 0 not null,
  "price" numeric(12,2) default 0 not null,
  "allow_portion_sales" boolean default false,
  "portions_per_unit" numeric(12,3),
  "portion_price" numeric(12,2),
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."profiles" (
  "id" uuid not null,
  "full_name" text,
  "phone" text,
  "email" text,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."purchase_order_items" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "purchase_order_id" uuid not null,
  "product_id" uuid not null,
  "product_name" text not null,
  "quantity_ordered" numeric(12,3) not null,
  "quantity_received" numeric(12,3) default 0 not null,
  "unit" text,
  "buying_price" numeric(12,2) not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "line_total" numeric(12,2) not null,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."purchase_orders" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "supplier_id" uuid not null,
  "order_number" text not null,
  "status" text default 'draft'::text not null,
  "subtotal" numeric(12,2) default 0 not null,
  "discount_amount" numeric(12,2) default 0 not null,
  "tax_amount" numeric(12,2) default 0 not null,
  "total_amount" numeric(12,2) default 0 not null,
  "amount_paid" numeric(12,2) default 0 not null,
  "expected_delivery_date" date,
  "notes" text,
  "created_by" uuid,
  "ordered_at" timestamp with time zone default now(),
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."purchase_receipt_items" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "receipt_id" uuid not null,
  "purchase_order_item_id" uuid not null,
  "quantity_received" numeric(12,3) not null,
  "buying_price" numeric(12,2) not null,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."purchase_receipts" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "purchase_order_id" uuid not null,
  "receipt_number" text not null,
  "status" text default 'posted'::text not null,
  "received_by" uuid,
  "supplier_delivery_reference" text,
  "notes" text,
  "received_at" timestamp with time zone default now(),
  "created_at" timestamp with time zone default now()
);

create table if not exists public."stock_movements" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "branch_id" uuid not null,
  "product_id" uuid not null,
  "movement_type" text not null,
  "previous_stock" numeric(12,3) not null,
  "quantity_changed" numeric(12,3) not null,
  "new_stock" numeric(12,3) not null,
  "reference" text,
  "notes" text,
  "performed_by" uuid,
  "created_at" timestamp with time zone default now()
);

create table if not exists public."storefront_settings" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "store_name" text,
  "store_description" text,
  "logo_url" text,
  "banner_url" text,
  "primary_color" text default '#2563eb'::text,
  "secondary_color" text default '#1e293b'::text,
  "contact_phone" text,
  "contact_email" text,
  "slug" text,
  "is_published" boolean default false,
  "allow_guest_checkout" boolean default true,
  "delivery_enabled" boolean default true,
  "pickup_enabled" boolean default true,
  "minimum_order_amount" numeric(12,2) default 0,
  "settings" jsonb default '{}'::jsonb,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."subscriptions" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "plan" text default 'free'::text not null,
  "status" text default 'trial'::text not null,
  "trial_ends_at" timestamp with time zone,
  "current_period_start" timestamp with time zone,
  "current_period_end" timestamp with time zone,
  "created_at" timestamp with time zone default now(),
  "updated_at" timestamp with time zone default now()
);

create table if not exists public."supplier_payments" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "supplier_id" uuid not null,
  "purchase_order_id" uuid,
  "payment_method" text not null,
  "amount" numeric(12,2) not null,
  "transaction_reference" text,
  "payment_status" text default 'completed'::text not null,
  "notes" text,
  "paid_by" uuid,
  "paid_at" timestamp with time zone default now(),
  "created_at" timestamp with time zone default now()
);

create table if not exists public."suppliers" (
  "id" uuid default gen_random_uuid() not null,
  "business_id" uuid not null,
  "name" text not null,
  "phone" text,
  "email" text,
  "address" text,
  "contact_person" text,
  "is_active" boolean default true,
  "created_at" timestamp with time zone default now()
);

alter table public."branch_product_stock" add constraint "branch_product_stock_pkey" PRIMARY KEY (id);
alter table public."branch_staff" add constraint "branch_staff_pkey" PRIMARY KEY (business_id, branch_id, user_id);
alter table public."branches" add constraint "branches_pkey" PRIMARY KEY (id);
alter table public."business_audit_logs" add constraint "business_audit_logs_pkey" PRIMARY KEY (id);
alter table public."business_domains" add constraint "business_domains_pkey" PRIMARY KEY (id);
alter table public."business_invitations" add constraint "business_invitations_pkey" PRIMARY KEY (id);
alter table public."business_members" add constraint "business_members_pkey" PRIMARY KEY (id);
alter table public."business_settings" add constraint "business_settings_pkey" PRIMARY KEY (id);
alter table public."businesses" add constraint "businesses_pkey" PRIMARY KEY (id);
alter table public."categories" add constraint "categories_pkey" PRIMARY KEY (id);
alter table public."customer_addresses" add constraint "customer_addresses_pkey" PRIMARY KEY (id);
alter table public."customers" add constraint "customers_pkey" PRIMARY KEY (id);
alter table public."notification_preferences" add constraint "notification_preferences_pkey" PRIMARY KEY (id);
alter table public."notifications" add constraint "notifications_pkey" PRIMARY KEY (id);
alter table public."online_order_items" add constraint "online_order_items_pkey" PRIMARY KEY (id);
alter table public."online_order_payments" add constraint "online_order_payments_pkey" PRIMARY KEY (id);
alter table public."online_orders" add constraint "online_orders_pkey" PRIMARY KEY (id);
alter table public."order_status_history" add constraint "order_status_history_pkey" PRIMARY KEY (id);
alter table public."platform_admins" add constraint "platform_admins_pkey" PRIMARY KEY (id);
alter table public."pos_refund_items" add constraint "pos_refund_items_pkey" PRIMARY KEY (id);
alter table public."pos_refunds" add constraint "pos_refunds_pkey" PRIMARY KEY (id);
alter table public."pos_sale_items" add constraint "pos_sale_items_pkey" PRIMARY KEY (id);
alter table public."pos_sale_payments" add constraint "pos_sale_payments_pkey" PRIMARY KEY (id);
alter table public."pos_sales" add constraint "pos_sales_pkey" PRIMARY KEY (id);
alter table public."pos_shifts" add constraint "pos_shifts_pkey" PRIMARY KEY (id);
alter table public."product_suppliers" add constraint "product_suppliers_pkey" PRIMARY KEY (id);
alter table public."products" add constraint "products_pkey" PRIMARY KEY (id);
alter table public."profiles" add constraint "profiles_pkey" PRIMARY KEY (id);
alter table public."purchase_order_items" add constraint "purchase_order_items_pkey" PRIMARY KEY (id);
alter table public."purchase_orders" add constraint "purchase_orders_pkey" PRIMARY KEY (id);
alter table public."purchase_receipt_items" add constraint "purchase_receipt_items_pkey" PRIMARY KEY (id);
alter table public."purchase_receipts" add constraint "purchase_receipts_pkey" PRIMARY KEY (id);
alter table public."stock_movements" add constraint "stock_movements_pkey" PRIMARY KEY (id);
alter table public."storefront_settings" add constraint "storefront_settings_pkey" PRIMARY KEY (id);
alter table public."subscriptions" add constraint "subscriptions_pkey" PRIMARY KEY (id);
alter table public."supplier_payments" add constraint "supplier_payments_pkey" PRIMARY KEY (id);
alter table public."suppliers" add constraint "suppliers_pkey" PRIMARY KEY (id);
alter table public."branch_product_stock" add constraint "branch_product_stock_branch_id_product_id_key" UNIQUE (branch_id, product_id);
alter table public."branches" add constraint "branches_id_business_unique" UNIQUE (id, business_id);
alter table public."business_domains" add constraint "business_domains_domain_key" UNIQUE (domain);
alter table public."business_domains" add constraint "business_domains_id_business_id_key" UNIQUE (id, business_id);
alter table public."business_invitations" add constraint "business_invitations_invitation_token_key" UNIQUE (invitation_token);
alter table public."business_members" add constraint "business_members_business_id_user_id_key" UNIQUE (business_id, user_id);
alter table public."business_settings" add constraint "business_settings_business_id_key" UNIQUE (business_id);
alter table public."businesses" add constraint "businesses_slug_key" UNIQUE (slug);
alter table public."categories" add constraint "categories_business_id_name_key" UNIQUE (business_id, name);
alter table public."categories" add constraint "categories_id_business_id_key" UNIQUE (id, business_id);
alter table public."customer_addresses" add constraint "customer_addresses_id_business_id_key" UNIQUE (id, business_id);
alter table public."customers" add constraint "customers_id_business_id_key" UNIQUE (id, business_id);
alter table public."notification_preferences" add constraint "notification_preferences_business_id_user_id_key" UNIQUE (business_id, user_id);
alter table public."online_orders" add constraint "online_orders_business_id_order_number_key" UNIQUE (business_id, order_number);
alter table public."online_orders" add constraint "online_orders_id_business_id_key" UNIQUE (id, business_id);
alter table public."platform_admins" add constraint "platform_admins_user_id_key" UNIQUE (user_id);
alter table public."pos_refunds" add constraint "pos_refunds_business_id_refund_number_key" UNIQUE (business_id, refund_number);
alter table public."pos_refunds" add constraint "pos_refunds_id_business_id_key" UNIQUE (id, business_id);
alter table public."pos_sale_items" add constraint "pos_sale_items_id_business_id_key" UNIQUE (id, business_id);
alter table public."pos_sales" add constraint "pos_sales_business_id_branch_id_sale_number_key" UNIQUE (business_id, branch_id, sale_number);
alter table public."pos_sales" add constraint "pos_sales_id_business_id_key" UNIQUE (id, business_id);
alter table public."pos_shifts" add constraint "pos_shifts_id_business_id_branch_id_cashier_id_key" UNIQUE (id, business_id, branch_id, cashier_id);
alter table public."product_suppliers" add constraint "product_suppliers_product_id_supplier_id_key" UNIQUE (product_id, supplier_id);
alter table public."products" add constraint "products_id_business_id_key" UNIQUE (id, business_id);
alter table public."purchase_order_items" add constraint "purchase_order_items_id_business_id_key" UNIQUE (id, business_id);
alter table public."purchase_orders" add constraint "purchase_orders_business_id_order_number_key" UNIQUE (business_id, order_number);
alter table public."purchase_orders" add constraint "purchase_orders_id_business_id_key" UNIQUE (id, business_id);
alter table public."purchase_receipts" add constraint "purchase_receipts_business_id_receipt_number_key" UNIQUE (business_id, receipt_number);
alter table public."purchase_receipts" add constraint "purchase_receipts_id_business_id_key" UNIQUE (id, business_id);
alter table public."storefront_settings" add constraint "storefront_settings_business_id_key" UNIQUE (business_id);
alter table public."storefront_settings" add constraint "storefront_settings_slug_key" UNIQUE (slug);
alter table public."subscriptions" add constraint "subscriptions_business_id_key" UNIQUE (business_id);
alter table public."suppliers" add constraint "suppliers_id_business_id_key" UNIQUE (id, business_id);
alter table public."branch_product_stock" add constraint "stock_quantity_check" CHECK ((quantity >= (0)::numeric));
alter table public."branch_product_stock" add constraint "stock_reorder_check" CHECK ((reorder_level >= (0)::numeric));
alter table public."business_domains" add constraint "business_domains_domain_type_check" CHECK ((domain_type = ANY (ARRAY['subdomain'::text, 'custom'::text])));
alter table public."business_domains" add constraint "business_domains_verification_status_check" CHECK ((verification_status = ANY (ARRAY['pending'::text, 'verified'::text, 'failed'::text])));
alter table public."business_invitations" add constraint "business_invitations_role_check" CHECK ((role = ANY (ARRAY['admin'::text, 'manager'::text, 'cashier'::text])));
alter table public."business_members" add constraint "business_members_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'manager'::text, 'cashier'::text])));
alter table public."business_settings" add constraint "business_settings_tax_rate_check" CHECK ((tax_rate >= (0)::numeric));
alter table public."online_order_items" add constraint "online_order_items_buying_price_check" CHECK ((buying_price >= (0)::numeric));
alter table public."online_order_items" add constraint "online_order_items_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."online_order_items" add constraint "online_order_items_line_total_check" CHECK ((line_total >= (0)::numeric));
alter table public."online_order_items" add constraint "online_order_items_quantity_check" CHECK ((quantity > (0)::numeric));
alter table public."online_order_items" add constraint "online_order_items_unit_price_check" CHECK ((unit_price >= (0)::numeric));
alter table public."online_order_payments" add constraint "online_order_payments_amount_check" CHECK ((amount > (0)::numeric));
alter table public."online_order_payments" add constraint "online_order_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'mpesa'::text, 'card'::text, 'bank'::text, 'other'::text])));
alter table public."online_order_payments" add constraint "online_order_payments_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'completed'::text, 'failed'::text, 'reversed'::text])));
alter table public."online_orders" add constraint "online_orders_amount_paid_check" CHECK ((amount_paid >= (0)::numeric));
alter table public."online_orders" add constraint "online_orders_delivery_fee_check" CHECK ((delivery_fee >= (0)::numeric));
alter table public."online_orders" add constraint "online_orders_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."online_orders" add constraint "online_orders_fulfillment_type_check" CHECK ((fulfillment_type = ANY (ARRAY['delivery'::text, 'pickup'::text])));
alter table public."online_orders" add constraint "online_orders_order_status_check" CHECK ((order_status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'processing'::text, 'ready'::text, 'dispatched'::text, 'delivered'::text, 'cancelled'::text, 'partially_fulfilled'::text, 'refunded'::text])));
alter table public."online_orders" add constraint "online_orders_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'paid'::text, 'partially_paid'::text, 'failed'::text, 'refunded'::text, 'partially_refunded'::text])));
alter table public."online_orders" add constraint "online_orders_subtotal_check" CHECK ((subtotal >= (0)::numeric));
alter table public."online_orders" add constraint "online_orders_tax_amount_check" CHECK ((tax_amount >= (0)::numeric));
alter table public."online_orders" add constraint "online_orders_total_amount_check" CHECK ((total_amount >= (0)::numeric));
alter table public."pos_refund_items" add constraint "pos_refund_items_quantity_check" CHECK ((quantity > (0)::numeric));
alter table public."pos_refund_items" add constraint "pos_refund_items_refund_amount_check" CHECK ((refund_amount > (0)::numeric));
alter table public."pos_refunds" add constraint "pos_refunds_refund_amount_check" CHECK ((refund_amount > (0)::numeric));
alter table public."pos_refunds" add constraint "pos_refunds_refund_method_check" CHECK ((refund_method = ANY (ARRAY['cash'::text, 'mpesa'::text, 'card'::text, 'bank'::text, 'other'::text])));
alter table public."pos_refunds" add constraint "pos_refunds_status_check" CHECK ((status = ANY (ARRAY['completed'::text, 'cancelled'::text])));
alter table public."pos_sale_items" add constraint "pos_sale_items_buying_price_check" CHECK ((buying_price >= (0)::numeric));
alter table public."pos_sale_items" add constraint "pos_sale_items_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."pos_sale_items" add constraint "pos_sale_items_line_total_check" CHECK ((line_total >= (0)::numeric));
alter table public."pos_sale_items" add constraint "pos_sale_items_quantity_check" CHECK ((quantity > (0)::numeric));
alter table public."pos_sale_items" add constraint "pos_sale_items_unit_price_check" CHECK ((unit_price >= (0)::numeric));
alter table public."pos_sale_payments" add constraint "pos_sale_payments_amount_check" CHECK ((amount > (0)::numeric));
alter table public."pos_sale_payments" add constraint "pos_sale_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'mpesa'::text, 'card'::text, 'bank'::text, 'other'::text])));
alter table public."pos_sales" add constraint "pos_sales_amount_paid_check" CHECK ((amount_paid >= (0)::numeric));
alter table public."pos_sales" add constraint "pos_sales_change_amount_check" CHECK ((change_amount >= (0)::numeric));
alter table public."pos_sales" add constraint "pos_sales_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."pos_sales" add constraint "pos_sales_status_check" CHECK ((status = ANY (ARRAY['completed'::text, 'voided'::text, 'partially_refunded'::text, 'refunded'::text])));
alter table public."pos_sales" add constraint "pos_sales_subtotal_check" CHECK ((subtotal >= (0)::numeric));
alter table public."pos_sales" add constraint "pos_sales_tax_amount_check" CHECK ((tax_amount >= (0)::numeric));
alter table public."pos_sales" add constraint "pos_sales_total_amount_check" CHECK ((total_amount >= (0)::numeric));
alter table public."pos_shifts" add constraint "pos_shifts_closing_cash_check" CHECK (((closing_cash IS NULL) OR (closing_cash >= (0)::numeric)));
alter table public."pos_shifts" add constraint "pos_shifts_opening_cash_check" CHECK ((opening_cash >= (0)::numeric));
alter table public."pos_shifts" add constraint "pos_shifts_status_check" CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])));
alter table public."products" add constraint "products_portion_check" CHECK (((allow_portion_sales = false) OR ((portions_per_unit > (0)::numeric) AND (portion_price >= (0)::numeric))));
alter table public."products" add constraint "products_price_check" CHECK (((buying_price >= (0)::numeric) AND (price >= (0)::numeric)));
alter table public."purchase_order_items" add constraint "purchase_order_items_buying_price_check" CHECK ((buying_price >= (0)::numeric));
alter table public."purchase_order_items" add constraint "purchase_order_items_check" CHECK ((quantity_received <= quantity_ordered));
alter table public."purchase_order_items" add constraint "purchase_order_items_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."purchase_order_items" add constraint "purchase_order_items_line_total_check" CHECK ((line_total >= (0)::numeric));
alter table public."purchase_order_items" add constraint "purchase_order_items_quantity_ordered_check" CHECK ((quantity_ordered > (0)::numeric));
alter table public."purchase_order_items" add constraint "purchase_order_items_quantity_received_check" CHECK ((quantity_received >= (0)::numeric));
alter table public."purchase_orders" add constraint "purchase_orders_amount_paid_check" CHECK ((amount_paid >= (0)::numeric));
alter table public."purchase_orders" add constraint "purchase_orders_discount_amount_check" CHECK ((discount_amount >= (0)::numeric));
alter table public."purchase_orders" add constraint "purchase_orders_status_check" CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'partially_received'::text, 'received'::text, 'cancelled'::text])));
alter table public."purchase_orders" add constraint "purchase_orders_subtotal_check" CHECK ((subtotal >= (0)::numeric));
alter table public."purchase_orders" add constraint "purchase_orders_tax_amount_check" CHECK ((tax_amount >= (0)::numeric));
alter table public."purchase_orders" add constraint "purchase_orders_total_amount_check" CHECK ((total_amount >= (0)::numeric));
alter table public."purchase_receipt_items" add constraint "purchase_receipt_items_buying_price_check" CHECK ((buying_price >= (0)::numeric));
alter table public."purchase_receipt_items" add constraint "purchase_receipt_items_quantity_received_check" CHECK ((quantity_received > (0)::numeric));
alter table public."purchase_receipts" add constraint "purchase_receipts_status_check" CHECK ((status = ANY (ARRAY['posted'::text, 'cancelled'::text])));
alter table public."stock_movements" add constraint "stock_movements_movement_type_check" CHECK ((movement_type = ANY (ARRAY['opening'::text, 'purchase'::text, 'sale'::text, 'adjustment'::text, 'transfer_in'::text, 'transfer_out'::text, 'return'::text, 'damage'::text, 'correction'::text])));
alter table public."storefront_settings" add constraint "storefront_settings_minimum_order_amount_check" CHECK ((minimum_order_amount >= (0)::numeric));
alter table public."subscriptions" add constraint "subscriptions_status_check" CHECK ((status = ANY (ARRAY['trial'::text, 'active'::text, 'past_due'::text, 'cancelled'::text, 'expired'::text])));
alter table public."supplier_payments" add constraint "supplier_payments_amount_check" CHECK ((amount > (0)::numeric));
alter table public."supplier_payments" add constraint "supplier_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'mpesa'::text, 'bank'::text, 'card'::text, 'other'::text])));
alter table public."supplier_payments" add constraint "supplier_payments_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'completed'::text, 'failed'::text, 'reversed'::text])));
alter table public."branch_product_stock" add constraint "stock_branch_business_fk" FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id) ON DELETE CASCADE;
alter table public."branch_product_stock" add constraint "stock_product_business_fk" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id) ON DELETE CASCADE;
alter table public."branch_staff" add constraint "branch_staff_branch_id_business_id_fkey" FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id) ON DELETE CASCADE;
alter table public."branch_staff" add constraint "branch_staff_business_id_user_id_fkey" FOREIGN KEY (business_id, user_id) REFERENCES business_members(business_id, user_id) ON DELETE CASCADE;
alter table public."branches" add constraint "branches_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."business_audit_logs" add constraint "business_audit_logs_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."business_audit_logs" add constraint "business_audit_logs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public."business_domains" add constraint "business_domains_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."business_invitations" add constraint "business_invitations_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."business_invitations" add constraint "business_invitations_invited_by_fkey" FOREIGN KEY (invited_by) REFERENCES auth.users(id);
alter table public."business_members" add constraint "business_members_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."business_members" add constraint "business_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."business_settings" add constraint "business_settings_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."categories" add constraint "categories_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."customer_addresses" add constraint "customer_addresses_customer_id_business_id_fkey" FOREIGN KEY (customer_id, business_id) REFERENCES customers(id, business_id) ON DELETE CASCADE;
alter table public."customers" add constraint "customers_auth_user_id_fkey" FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public."customers" add constraint "customers_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."notification_preferences" add constraint "notification_preferences_business_id_user_id_fkey" FOREIGN KEY (business_id, user_id) REFERENCES business_members(business_id, user_id) ON DELETE CASCADE;
alter table public."notifications" add constraint "notifications_business_id_user_id_fkey" FOREIGN KEY (business_id, user_id) REFERENCES business_members(business_id, user_id) ON DELETE CASCADE;
alter table public."online_order_items" add constraint "online_order_items_order_id_business_id_fkey" FOREIGN KEY (order_id, business_id) REFERENCES online_orders(id, business_id);
alter table public."online_order_items" add constraint "online_order_items_product_id_business_id_fkey" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id);
alter table public."online_order_payments" add constraint "online_order_payments_order_id_business_id_fkey" FOREIGN KEY (order_id, business_id) REFERENCES online_orders(id, business_id);
alter table public."online_orders" add constraint "online_orders_address_id_business_id_fkey" FOREIGN KEY (address_id, business_id) REFERENCES customer_addresses(id, business_id);
alter table public."online_orders" add constraint "online_orders_branch_id_business_id_fkey" FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id);
alter table public."online_orders" add constraint "online_orders_customer_id_business_id_fkey" FOREIGN KEY (customer_id, business_id) REFERENCES customers(id, business_id);
alter table public."order_status_history" add constraint "order_status_history_changed_by_fkey" FOREIGN KEY (changed_by) REFERENCES auth.users(id);
alter table public."order_status_history" add constraint "order_status_history_order_id_business_id_fkey" FOREIGN KEY (order_id, business_id) REFERENCES online_orders(id, business_id);
alter table public."platform_admins" add constraint "platform_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."pos_refund_items" add constraint "pos_refund_items_refund_id_business_id_fkey" FOREIGN KEY (refund_id, business_id) REFERENCES pos_refunds(id, business_id);
alter table public."pos_refund_items" add constraint "pos_refund_items_sale_item_id_business_id_fkey" FOREIGN KEY (sale_item_id, business_id) REFERENCES pos_sale_items(id, business_id);
alter table public."pos_refunds" add constraint "pos_refunds_processed_by_fkey" FOREIGN KEY (processed_by) REFERENCES auth.users(id);
alter table public."pos_refunds" add constraint "pos_refunds_sale_id_business_id_fkey" FOREIGN KEY (sale_id, business_id) REFERENCES pos_sales(id, business_id);
alter table public."pos_sale_items" add constraint "pos_sale_items_product_id_business_id_fkey" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id);
alter table public."pos_sale_items" add constraint "pos_sale_items_sale_id_business_id_fkey" FOREIGN KEY (sale_id, business_id) REFERENCES pos_sales(id, business_id) ON DELETE RESTRICT;
alter table public."pos_sale_payments" add constraint "pos_sale_payments_sale_id_business_id_fkey" FOREIGN KEY (sale_id, business_id) REFERENCES pos_sales(id, business_id) ON DELETE RESTRICT;
alter table public."pos_sales" add constraint "pos_sales_business_id_branch_id_cashier_id_fkey" FOREIGN KEY (business_id, branch_id, cashier_id) REFERENCES branch_staff(business_id, branch_id, user_id);
alter table public."pos_sales" add constraint "pos_sales_shift_id_business_id_branch_id_cashier_id_fkey" FOREIGN KEY (shift_id, business_id, branch_id, cashier_id) REFERENCES pos_shifts(id, business_id, branch_id, cashier_id);
alter table public."pos_sales" add constraint "pos_sales_voided_by_fkey" FOREIGN KEY (voided_by) REFERENCES auth.users(id);
alter table public."pos_shifts" add constraint "pos_shifts_business_id_branch_id_cashier_id_fkey" FOREIGN KEY (business_id, branch_id, cashier_id) REFERENCES branch_staff(business_id, branch_id, user_id);
alter table public."product_suppliers" add constraint "product_suppliers_product_id_business_id_fkey" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id) ON DELETE CASCADE;
alter table public."product_suppliers" add constraint "product_suppliers_supplier_id_business_id_fkey" FOREIGN KEY (supplier_id, business_id) REFERENCES suppliers(id, business_id) ON DELETE CASCADE;
alter table public."products" add constraint "products_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."products" add constraint "products_category_business_fk" FOREIGN KEY (category_id, business_id) REFERENCES categories(id, business_id);
alter table public."profiles" add constraint "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."purchase_order_items" add constraint "purchase_order_items_product_id_business_id_fkey" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id);
alter table public."purchase_order_items" add constraint "purchase_order_items_purchase_order_id_business_id_fkey" FOREIGN KEY (purchase_order_id, business_id) REFERENCES purchase_orders(id, business_id);
alter table public."purchase_orders" add constraint "purchase_orders_branch_id_business_id_fkey" FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id);
alter table public."purchase_orders" add constraint "purchase_orders_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public."purchase_orders" add constraint "purchase_orders_supplier_id_business_id_fkey" FOREIGN KEY (supplier_id, business_id) REFERENCES suppliers(id, business_id);
alter table public."purchase_receipt_items" add constraint "purchase_receipt_items_purchase_order_item_id_business_id_fkey" FOREIGN KEY (purchase_order_item_id, business_id) REFERENCES purchase_order_items(id, business_id);
alter table public."purchase_receipt_items" add constraint "purchase_receipt_items_receipt_id_business_id_fkey" FOREIGN KEY (receipt_id, business_id) REFERENCES purchase_receipts(id, business_id);
alter table public."purchase_receipts" add constraint "purchase_receipts_purchase_order_id_business_id_fkey" FOREIGN KEY (purchase_order_id, business_id) REFERENCES purchase_orders(id, business_id);
alter table public."purchase_receipts" add constraint "purchase_receipts_received_by_fkey" FOREIGN KEY (received_by) REFERENCES auth.users(id);
alter table public."stock_movements" add constraint "stock_movements_branch_id_business_id_fkey" FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id);
alter table public."stock_movements" add constraint "stock_movements_branch_id_product_id_fkey" FOREIGN KEY (branch_id, product_id) REFERENCES branch_product_stock(branch_id, product_id);
alter table public."stock_movements" add constraint "stock_movements_performed_by_fkey" FOREIGN KEY (performed_by) REFERENCES auth.users(id);
alter table public."stock_movements" add constraint "stock_movements_product_id_business_id_fkey" FOREIGN KEY (product_id, business_id) REFERENCES products(id, business_id);
alter table public."storefront_settings" add constraint "storefront_settings_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."subscriptions" add constraint "subscriptions_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;
alter table public."supplier_payments" add constraint "supplier_payments_paid_by_fkey" FOREIGN KEY (paid_by) REFERENCES auth.users(id);
alter table public."supplier_payments" add constraint "supplier_payments_purchase_order_id_business_id_fkey" FOREIGN KEY (purchase_order_id, business_id) REFERENCES purchase_orders(id, business_id);
alter table public."supplier_payments" add constraint "supplier_payments_supplier_id_business_id_fkey" FOREIGN KEY (supplier_id, business_id) REFERENCES suppliers(id, business_id);
alter table public."suppliers" add constraint "suppliers_business_id_fkey" FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS branch_stock_business_idx ON public.branch_product_stock USING btree (business_id);
CREATE INDEX IF NOT EXISTS branch_stock_product_idx ON public.branch_product_stock USING btree (product_id);
CREATE INDEX IF NOT EXISTS branch_staff_user_idx ON public.branch_staff USING btree (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS one_main_branch_per_business ON public.branches USING btree (business_id) WHERE (is_main = true);
CREATE INDEX IF NOT EXISTS audit_logs_business_idx ON public.business_audit_logs USING btree (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON public.business_audit_logs USING btree (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS one_primary_domain_per_business ON public.business_domains USING btree (business_id) WHERE (is_primary = true);
CREATE INDEX IF NOT EXISTS idx_business_settings_updated_at ON public.business_settings USING btree (updated_at);
CREATE INDEX IF NOT EXISTS idx_categories_business_active ON public.categories USING btree (business_id, is_active);
CREATE INDEX IF NOT EXISTS idx_categories_business_id ON public.categories USING btree (business_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_business_name_lower ON public.categories USING btree (business_id, lower(name));
CREATE INDEX IF NOT EXISTS customer_addresses_idx ON public.customer_addresses USING btree (customer_id);
CREATE INDEX IF NOT EXISTS customers_business_idx ON public.customers USING btree (business_id);
CREATE INDEX IF NOT EXISTS customers_phone_idx ON public.customers USING btree (business_id, phone);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications USING btree (user_id, is_read) WHERE (is_read = false);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS online_order_items_order_idx ON public.online_order_items USING btree (order_id);
CREATE INDEX IF NOT EXISTS online_order_payments_idx ON public.online_order_payments USING btree (order_id);
CREATE INDEX IF NOT EXISTS online_orders_branch_idx ON public.online_orders USING btree (branch_id);
CREATE INDEX IF NOT EXISTS online_orders_business_idx ON public.online_orders USING btree (business_id);
CREATE INDEX IF NOT EXISTS online_orders_customer_idx ON public.online_orders USING btree (customer_id);
CREATE INDEX IF NOT EXISTS online_orders_date_idx ON public.online_orders USING btree (placed_at DESC);
CREATE INDEX IF NOT EXISTS online_orders_status_idx ON public.online_orders USING btree (order_status);
CREATE INDEX IF NOT EXISTS order_status_history_idx ON public.order_status_history USING btree (order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS pos_refunds_sale_idx ON public.pos_refunds USING btree (sale_id);
CREATE INDEX IF NOT EXISTS pos_sale_items_product_idx ON public.pos_sale_items USING btree (product_id);
CREATE INDEX IF NOT EXISTS pos_sale_items_sale_idx ON public.pos_sale_items USING btree (sale_id);
CREATE INDEX IF NOT EXISTS pos_sale_payments_sale_idx ON public.pos_sale_payments USING btree (sale_id);
CREATE INDEX IF NOT EXISTS pos_sales_branch_idx ON public.pos_sales USING btree (branch_id);
CREATE INDEX IF NOT EXISTS pos_sales_business_idx ON public.pos_sales USING btree (business_id);
CREATE INDEX IF NOT EXISTS pos_sales_cashier_idx ON public.pos_sales USING btree (cashier_id);
CREATE INDEX IF NOT EXISTS pos_sales_date_idx ON public.pos_sales USING btree (sold_at DESC);
CREATE INDEX IF NOT EXISTS pos_sales_status_idx ON public.pos_sales USING btree (status);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift_per_cashier ON public.pos_shifts USING btree (business_id, branch_id, cashier_id) WHERE (status = 'open'::text);
CREATE INDEX IF NOT EXISTS products_business_idx ON public.products USING btree (business_id);
CREATE UNIQUE INDEX IF NOT EXISTS products_business_sku_unique ON public.products USING btree (business_id, lower(sku)) WHERE (sku IS NOT NULL);
CREATE INDEX IF NOT EXISTS products_category_idx ON public.products USING btree (category_id);
CREATE INDEX IF NOT EXISTS purchase_order_items_order_idx ON public.purchase_order_items USING btree (purchase_order_id);
CREATE INDEX IF NOT EXISTS purchase_orders_branch_idx ON public.purchase_orders USING btree (branch_id);
CREATE INDEX IF NOT EXISTS purchase_orders_business_idx ON public.purchase_orders USING btree (business_id);
CREATE INDEX IF NOT EXISTS purchase_orders_date_idx ON public.purchase_orders USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS purchase_orders_supplier_idx ON public.purchase_orders USING btree (supplier_id);
CREATE INDEX IF NOT EXISTS purchase_receipts_order_idx ON public.purchase_receipts USING btree (purchase_order_id);
CREATE INDEX IF NOT EXISTS stock_movements_branch_idx ON public.stock_movements USING btree (branch_id);
CREATE INDEX IF NOT EXISTS stock_movements_business_idx ON public.stock_movements USING btree (business_id);
CREATE INDEX IF NOT EXISTS stock_movements_date_idx ON public.stock_movements USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS stock_movements_product_idx ON public.stock_movements USING btree (product_id);
CREATE INDEX IF NOT EXISTS supplier_payments_order_idx ON public.supplier_payments USING btree (purchase_order_id);
CREATE INDEX IF NOT EXISTS supplier_payments_supplier_idx ON public.supplier_payments USING btree (supplier_id);

CREATE OR REPLACE FUNCTION public.can_access_branch(p_business_id uuid, p_branch_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = p_business_id
          AND bm.user_id = (SELECT auth.uid())
          AND bm.is_active = TRUE
          AND bm.role IN ('owner', 'admin', 'manager')
    )
    OR EXISTS (
        SELECT 1
        FROM public.branch_staff bs
        WHERE bs.business_id = p_business_id
          AND bs.branch_id = p_branch_id
          AND bs.user_id = (SELECT auth.uid())
          AND bs.is_active = TRUE
    );
$function$;

CREATE OR REPLACE FUNCTION public.create_business(p_name text, p_slug text, p_phone text DEFAULT NULL::text, p_address text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_user_id UUID;
    v_business_id UUID;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NULLIF(TRIM(p_name), '') IS NULL
       OR NULLIF(TRIM(p_slug), '') IS NULL THEN
        RAISE EXCEPTION 'Business name and slug are required';
    END IF;

    INSERT INTO public.businesses (
        name, slug, phone, address
    )
    VALUES (
        TRIM(p_name),
        LOWER(TRIM(p_slug)),
        p_phone,
        p_address
    )
    RETURNING id INTO v_business_id;

    INSERT INTO public.business_members (
        business_id, user_id, role
    )
    VALUES (
        v_business_id, v_user_id, 'owner'
    );

    INSERT INTO public.branches (
        business_id, name, is_main
    )
    VALUES (
        v_business_id, 'Main Branch', TRUE
    );

    INSERT INTO public.subscriptions (
        business_id, plan, status,
        trial_ends_at
    )
    VALUES (
        v_business_id, 'free', 'trial',
        NOW() + INTERVAL '14 days'
    );

    RETURN v_business_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    INSERT INTO public.profiles (id, email, full_name)
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data ->> 'full_name'
    );

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.has_business_role(p_business_id uuid, p_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = p_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.is_active = TRUE
        AND bm.role = ANY(p_roles)
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_business_member(p_business_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = p_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.is_active = TRUE
    );
$function$;

CREATE OR REPLACE FUNCTION public.set_categories_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

drop trigger if exists "on_auth_user_created" on auth."users";
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
drop trigger if exists "categories_updated_at_trigger" on public."categories";
CREATE TRIGGER categories_updated_at_trigger BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION set_categories_updated_at();

alter table public."branch_product_stock" enable row level security;
alter table public."branch_staff" enable row level security;
alter table public."branches" enable row level security;
alter table public."business_audit_logs" enable row level security;
alter table public."business_domains" enable row level security;
alter table public."business_invitations" enable row level security;
alter table public."business_members" enable row level security;
alter table public."business_settings" enable row level security;
alter table public."businesses" enable row level security;
alter table public."categories" enable row level security;
alter table public."customer_addresses" enable row level security;
alter table public."customers" enable row level security;
alter table public."notification_preferences" enable row level security;
alter table public."notifications" enable row level security;
alter table public."online_order_items" enable row level security;
alter table public."online_order_payments" enable row level security;
alter table public."online_orders" enable row level security;
alter table public."order_status_history" enable row level security;
alter table public."platform_admins" enable row level security;
alter table public."pos_refund_items" enable row level security;
alter table public."pos_refunds" enable row level security;
alter table public."pos_sale_items" enable row level security;
alter table public."pos_sale_payments" enable row level security;
alter table public."pos_sales" enable row level security;
alter table public."pos_shifts" enable row level security;
alter table public."product_suppliers" enable row level security;
alter table public."products" enable row level security;
alter table public."profiles" enable row level security;
alter table public."purchase_order_items" enable row level security;
alter table public."purchase_orders" enable row level security;
alter table public."purchase_receipt_items" enable row level security;
alter table public."purchase_receipts" enable row level security;
alter table public."stock_movements" enable row level security;
alter table public."storefront_settings" enable row level security;
alter table public."subscriptions" enable row level security;
alter table public."supplier_payments" enable row level security;
alter table public."suppliers" enable row level security;

drop policy if exists "Managers manage branch stock" on public."branch_product_stock";
create policy "Managers manage branch stock" on public."branch_product_stock" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view branch stock" on public."branch_product_stock";
create policy "Members view branch stock" on public."branch_product_stock" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "View branch staff" on public."branch_staff";
create policy "View branch staff" on public."branch_staff" for select to authenticated
  using (((user_id = ( SELECT auth.uid() AS uid)) OR has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text])));
drop policy if exists "Members can view their branches" on public."branches";
create policy "Members can view their branches" on public."branches" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Owners and admins can manage branches" on public."branches";
create policy "Owners and admins can manage branches" on public."branches" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Managers view audit logs" on public."business_audit_logs";
create policy "Managers view audit logs" on public."business_audit_logs" for select to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Members view business domains" on public."business_domains";
create policy "Members view business domains" on public."business_domains" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Owners manage business domains" on public."business_domains";
create policy "Owners manage business domains" on public."business_domains" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text]));
drop policy if exists "Owners and admins can manage invitations" on public."business_invitations";
create policy "Owners and admins can manage invitations" on public."business_invitations" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Users can view their memberships" on public."business_members";
create policy "Users can view their memberships" on public."business_members" for select to authenticated
  using (((user_id = ( SELECT auth.uid() AS uid)) OR has_business_role(business_id, ARRAY['owner'::text, 'admin'::text])));
drop policy if exists "Business members can read settings" on public."business_settings";
create policy "Business members can read settings" on public."business_settings" for select to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Business owners can create settings" on public."business_settings";
create policy "Business owners can create settings" on public."business_settings" for insert to authenticated
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Business owners can update settings" on public."business_settings";
create policy "Business owners can update settings" on public."business_settings" for update to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Members view business settings" on public."business_settings";
create policy "Members view business settings" on public."business_settings" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Owners manage business settings" on public."business_settings";
create policy "Owners manage business settings" on public."business_settings" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "Members can view their businesses" on public."businesses";
create policy "Members can view their businesses" on public."businesses" for select to authenticated
  using (is_business_member(id));
drop policy if exists "Managers manage categories" on public."categories";
create policy "Managers manage categories" on public."categories" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view categories" on public."categories";
create policy "Members view categories" on public."categories" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "categories_delete_policy" on public."categories";
create policy "categories_delete_policy" on public."categories" for delete to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text]));
drop policy if exists "categories_insert_policy" on public."categories";
create policy "categories_insert_policy" on public."categories" for insert to authenticated
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "categories_select_policy" on public."categories";
create policy "categories_select_policy" on public."categories" for select to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "categories_update_policy" on public."categories";
create policy "categories_update_policy" on public."categories" for update to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "View customer addresses" on public."customer_addresses";
create policy "View customer addresses" on public."customer_addresses" for select to authenticated
  using ((is_business_member(business_id) OR (EXISTS ( SELECT 1
   FROM customers c
  WHERE ((c.id = customer_addresses.customer_id) AND (c.business_id = customer_addresses.business_id) AND (c.auth_user_id = ( SELECT auth.uid() AS uid)))))));
drop policy if exists "Business members view customers" on public."customers";
create policy "Business members view customers" on public."customers" for select to authenticated
  using ((is_business_member(business_id) OR (auth_user_id = ( SELECT auth.uid() AS uid))));
drop policy if exists "Users manage own notification preferences" on public."notification_preferences";
create policy "Users manage own notification preferences" on public."notification_preferences" for all to authenticated
  using ((user_id = ( SELECT auth.uid() AS uid)))
  with check ((user_id = ( SELECT auth.uid() AS uid)));
drop policy if exists "Users update own notifications" on public."notifications";
create policy "Users update own notifications" on public."notifications" for update to authenticated
  using ((user_id = ( SELECT auth.uid() AS uid)))
  with check ((user_id = ( SELECT auth.uid() AS uid)));
drop policy if exists "Users view own notifications" on public."notifications";
create policy "Users view own notifications" on public."notifications" for select to authenticated
  using ((user_id = ( SELECT auth.uid() AS uid)));
drop policy if exists "View accessible online order items" on public."online_order_items";
create policy "View accessible online order items" on public."online_order_items" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM online_orders o
  WHERE ((o.id = online_order_items.order_id) AND (o.business_id = online_order_items.business_id) AND (is_business_member(o.business_id) OR (EXISTS ( SELECT 1
           FROM customers c
          WHERE ((c.id = o.customer_id) AND (c.auth_user_id = ( SELECT auth.uid() AS uid))))))))));
drop policy if exists "View accessible online payments" on public."online_order_payments";
create policy "View accessible online payments" on public."online_order_payments" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM online_orders o
  WHERE ((o.id = online_order_payments.order_id) AND (o.business_id = online_order_payments.business_id) AND (is_business_member(o.business_id) OR (EXISTS ( SELECT 1
           FROM customers c
          WHERE ((c.id = o.customer_id) AND (c.auth_user_id = ( SELECT auth.uid() AS uid))))))))));
drop policy if exists "View accessible online orders" on public."online_orders";
create policy "View accessible online orders" on public."online_orders" for select to authenticated
  using ((is_business_member(business_id) OR (EXISTS ( SELECT 1
   FROM customers c
  WHERE ((c.id = online_orders.customer_id) AND (c.business_id = online_orders.business_id) AND (c.auth_user_id = ( SELECT auth.uid() AS uid)))))));
drop policy if exists "View accessible order history" on public."order_status_history";
create policy "View accessible order history" on public."order_status_history" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM online_orders o
  WHERE ((o.id = order_status_history.order_id) AND (o.business_id = order_status_history.business_id) AND (is_business_member(o.business_id) OR (EXISTS ( SELECT 1
           FROM customers c
          WHERE ((c.id = o.customer_id) AND (c.auth_user_id = ( SELECT auth.uid() AS uid))))))))));
drop policy if exists "View accessible refund items" on public."pos_refund_items";
create policy "View accessible refund items" on public."pos_refund_items" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM (pos_refunds r
     JOIN pos_sales s ON ((s.id = r.sale_id)))
  WHERE ((r.id = pos_refund_items.refund_id) AND can_access_branch(s.business_id, s.branch_id)))));
drop policy if exists "View accessible refunds" on public."pos_refunds";
create policy "View accessible refunds" on public."pos_refunds" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM pos_sales s
  WHERE ((s.id = pos_refunds.sale_id) AND can_access_branch(s.business_id, s.branch_id)))));
drop policy if exists "View accessible sale items" on public."pos_sale_items";
create policy "View accessible sale items" on public."pos_sale_items" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM pos_sales s
  WHERE ((s.id = pos_sale_items.sale_id) AND can_access_branch(s.business_id, s.branch_id)))));
drop policy if exists "View accessible payments" on public."pos_sale_payments";
create policy "View accessible payments" on public."pos_sale_payments" for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM pos_sales s
  WHERE ((s.id = pos_sale_payments.sale_id) AND can_access_branch(s.business_id, s.branch_id)))));
drop policy if exists "View accessible sales" on public."pos_sales";
create policy "View accessible sales" on public."pos_sales" for select to authenticated
  using (can_access_branch(business_id, branch_id));
drop policy if exists "View accessible shifts" on public."pos_shifts";
create policy "View accessible shifts" on public."pos_shifts" for select to authenticated
  using (can_access_branch(business_id, branch_id));
drop policy if exists "Managers manage product suppliers" on public."product_suppliers";
create policy "Managers manage product suppliers" on public."product_suppliers" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view product suppliers" on public."product_suppliers";
create policy "Members view product suppliers" on public."product_suppliers" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage products" on public."products";
create policy "Managers manage products" on public."products" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view products" on public."products";
create policy "Members view products" on public."products" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Users can update own profile" on public."profiles";
create policy "Users can update own profile" on public."profiles" for update to authenticated
  using ((id = ( SELECT auth.uid() AS uid)))
  with check ((id = ( SELECT auth.uid() AS uid)));
drop policy if exists "Users can view own profile" on public."profiles";
create policy "Users can view own profile" on public."profiles" for select to authenticated
  using ((id = ( SELECT auth.uid() AS uid)));
drop policy if exists "Managers manage purchase items" on public."purchase_order_items";
create policy "Managers manage purchase items" on public."purchase_order_items" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view purchase items" on public."purchase_order_items";
create policy "Members view purchase items" on public."purchase_order_items" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage purchase orders" on public."purchase_orders";
create policy "Managers manage purchase orders" on public."purchase_orders" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view purchase orders" on public."purchase_orders";
create policy "Members view purchase orders" on public."purchase_orders" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage receipt items" on public."purchase_receipt_items";
create policy "Managers manage receipt items" on public."purchase_receipt_items" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view receipt items" on public."purchase_receipt_items";
create policy "Members view receipt items" on public."purchase_receipt_items" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage purchase receipts" on public."purchase_receipts";
create policy "Managers manage purchase receipts" on public."purchase_receipts" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view purchase receipts" on public."purchase_receipts";
create policy "Members view purchase receipts" on public."purchase_receipts" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage stock movements" on public."stock_movements";
create policy "Managers manage stock movements" on public."stock_movements" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view stock movements" on public."stock_movements";
create policy "Members view stock movements" on public."stock_movements" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage storefront settings" on public."storefront_settings";
create policy "Managers manage storefront settings" on public."storefront_settings" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view storefront settings" on public."storefront_settings";
create policy "Members view storefront settings" on public."storefront_settings" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Business owners can view subscriptions" on public."subscriptions";
create policy "Business owners can view subscriptions" on public."subscriptions" for select to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text]));
drop policy if exists "Managers manage supplier payments" on public."supplier_payments";
create policy "Managers manage supplier payments" on public."supplier_payments" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view supplier payments" on public."supplier_payments";
create policy "Members view supplier payments" on public."supplier_payments" for select to authenticated
  using (is_business_member(business_id));
drop policy if exists "Managers manage suppliers" on public."suppliers";
create policy "Managers manage suppliers" on public."suppliers" for all to authenticated
  using (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]))
  with check (has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'manager'::text]));
drop policy if exists "Members view suppliers" on public."suppliers";
create policy "Members view suppliers" on public."suppliers" for select to authenticated
  using (is_business_member(business_id));

create or replace view public."report_pos_daily" as
SELECT business_id,
    branch_id,
    date(sold_at) AS sale_date,
    count(*) FILTER (WHERE (status <> 'voided'::text)) AS transactions,
    COALESCE(sum(total_amount) FILTER (WHERE (status <> 'voided'::text)), (0)::numeric) AS revenue,
    COALESCE(sum(discount_amount) FILTER (WHERE (status <> 'voided'::text)), (0)::numeric) AS discounts,
    COALESCE(sum(amount_paid) FILTER (WHERE (status <> 'voided'::text)), (0)::numeric) AS amount_paid
   FROM pos_sales
  GROUP BY business_id, branch_id, (date(sold_at));
create or replace view public."report_online_daily" as
SELECT business_id,
    branch_id,
    date(placed_at) AS order_date,
    count(*) FILTER (WHERE (order_status <> 'cancelled'::text)) AS orders,
    COALESCE(sum(total_amount) FILTER (WHERE (order_status <> 'cancelled'::text)), (0)::numeric) AS order_value,
    COALESCE(sum(amount_paid), (0)::numeric) AS amount_paid
   FROM online_orders
  GROUP BY business_id, branch_id, (date(placed_at));
create or replace view public."report_branch_performance" as
SELECT b.business_id,
    b.id AS branch_id,
    b.name AS branch_name,
    COALESCE(ps.transactions, (0)::bigint) AS pos_transactions,
    COALESCE(ps.pos_revenue, (0)::numeric) AS pos_revenue,
    COALESCE(os.online_orders, (0)::bigint) AS online_orders,
    COALESCE(os.online_revenue, (0)::numeric) AS online_revenue,
    (COALESCE(ps.pos_revenue, (0)::numeric) + COALESCE(os.online_revenue, (0)::numeric)) AS total_revenue
   FROM ((branches b
     LEFT JOIN ( SELECT pos_sales.business_id,
            pos_sales.branch_id,
            count(*) AS transactions,
            sum(pos_sales.total_amount) AS pos_revenue
           FROM pos_sales
          WHERE (pos_sales.status <> 'voided'::text)
          GROUP BY pos_sales.business_id, pos_sales.branch_id) ps ON (((ps.business_id = b.business_id) AND (ps.branch_id = b.id))))
     LEFT JOIN ( SELECT online_orders.business_id,
            online_orders.branch_id,
            count(*) AS online_orders,
            sum(online_orders.total_amount) AS online_revenue
           FROM online_orders
          WHERE (online_orders.order_status <> ALL (ARRAY['cancelled'::text, 'refunded'::text]))
          GROUP BY online_orders.business_id, online_orders.branch_id) os ON (((os.business_id = b.business_id) AND (os.branch_id = b.id))))
  WHERE (b.is_active = true);
create or replace view public."report_product_performance" as
SELECT business_id,
    product_id,
    product_name,
    sum(quantity) AS quantity_sold,
    sum(line_total) AS revenue,
    sum(
        CASE
            WHEN is_portion_sale THEN (0)::numeric
            ELSE ((unit_price - buying_price) * quantity)
        END) AS estimated_gross_profit
   FROM ( SELECT si.business_id,
            si.product_id,
            si.product_name,
            si.quantity,
            si.line_total,
            si.unit_price,
            si.buying_price,
            si.is_portion_sale
           FROM (pos_sale_items si
             JOIN pos_sales s ON ((s.id = si.sale_id)))
          WHERE (s.status <> 'voided'::text)
        UNION ALL
         SELECT oi.business_id,
            oi.product_id,
            oi.product_name,
            oi.quantity,
            oi.line_total,
            oi.unit_price,
            oi.buying_price,
            oi.is_portion_sale
           FROM (online_order_items oi
             JOIN online_orders o ON ((o.id = oi.order_id)))
          WHERE (o.order_status <> ALL (ARRAY['cancelled'::text, 'refunded'::text]))) sales
  GROUP BY business_id, product_id, product_name;
create or replace view public."report_inventory_valuation" as
SELECT s.business_id,
    s.branch_id,
    b.name AS branch_name,
    s.product_id,
    p.name AS product_name,
    p.category_id,
    s.quantity,
    p.buying_price,
    p.price AS selling_price,
    (s.quantity * p.buying_price) AS stock_cost_value,
    (s.quantity * p.price) AS potential_sales_value,
    s.reorder_level,
        CASE
            WHEN (s.quantity <= s.reorder_level) THEN true
            ELSE false
        END AS is_low_stock
   FROM ((branch_product_stock s
     JOIN products p ON (((p.id = s.product_id) AND (p.business_id = s.business_id))))
     JOIN branches b ON (((b.id = s.branch_id) AND (b.business_id = s.business_id))));
create or replace view public."report_low_stock" as
SELECT business_id,
    branch_id,
    branch_name,
    product_id,
    product_name,
    quantity,
    reorder_level,
    (reorder_level - quantity) AS quantity_to_reorder
   FROM report_inventory_valuation
  WHERE (quantity <= reorder_level);
create or replace view public."report_payment_methods" as
SELECT p.business_id,
    s.branch_id,
    p.payment_method,
    'POS'::text AS sales_channel,
    count(*) AS payment_transactions,
    sum(p.amount) AS total_amount
   FROM (pos_sale_payments p
     JOIN pos_sales s ON ((s.id = p.sale_id)))
  WHERE (s.status <> 'voided'::text)
  GROUP BY p.business_id, s.branch_id, p.payment_method
UNION ALL
 SELECT p.business_id,
    o.branch_id,
    p.payment_method,
    'ONLINE'::text AS sales_channel,
    count(*) AS payment_transactions,
    sum(p.amount) AS total_amount
   FROM (online_order_payments p
     JOIN online_orders o ON ((o.id = p.order_id)))
  WHERE ((p.payment_status = 'completed'::text) AND (o.order_status <> ALL (ARRAY['cancelled'::text, 'refunded'::text])))
  GROUP BY p.business_id, o.branch_id, p.payment_method;
create or replace view public."report_cashier_performance" as
SELECT s.business_id,
    s.branch_id,
    s.cashier_id,
    p.full_name AS cashier_name,
    count(*) AS transactions,
    sum(s.total_amount) AS total_sales,
    avg(s.total_amount) AS average_transaction
   FROM (pos_sales s
     LEFT JOIN profiles p ON ((p.id = s.cashier_id)))
  WHERE (s.status <> 'voided'::text)
  GROUP BY s.business_id, s.branch_id, s.cashier_id, p.full_name;
