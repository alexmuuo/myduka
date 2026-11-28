-- MyDuka customer profile fields used by the business-scoped Customers workspace.
-- Additive and idempotent. Existing customer records and storefront account fields
-- are preserved.

ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS customer_type text NOT NULL DEFAULT 'individual',
    ADD COLUMN IF NOT EXISTS location text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'customers_customer_type_check'
          AND conrelid = 'public.customers'::regclass
    ) THEN
        ALTER TABLE public.customers
            ADD CONSTRAINT customers_customer_type_check
            CHECK (customer_type IN ('individual', 'business'));
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_customers_business_created_at
    ON public.customers (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_business_phone
    ON public.customers (business_id, phone);
