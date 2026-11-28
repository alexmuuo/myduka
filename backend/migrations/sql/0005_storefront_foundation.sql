-- MyDuka storefront foundation (Phase 6, step A).
-- Additive and idempotent. Back up the database before running.
--
-- 1. storefront_settings.fulfilment_branch_id: the one branch whose stock the
--    online shop shows and that receives online orders (owner's choice).
-- 2. stock_reservations: stock held for placed online orders. Branch stock is
--    only deducted from batches when the owner confirms the order, so the
--    shop shows (branch stock - active reservations) as available.
--    Nothing writes reservations yet; the order-placement step (next) will.

ALTER TABLE public.storefront_settings
    ADD COLUMN IF NOT EXISTS fulfilment_branch_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'storefront_settings_fulfilment_branch_fk'
          AND conrelid = 'public.storefront_settings'::regclass
    ) THEN
        -- Composite FK keeps the branch inside the same business. It is
        -- skipped by Postgres while fulfilment_branch_id is NULL.
        ALTER TABLE public.storefront_settings
            ADD CONSTRAINT storefront_settings_fulfilment_branch_fk
            FOREIGN KEY (fulfilment_branch_id, business_id)
            REFERENCES public.branches (id, business_id);
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.stock_reservations (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id   uuid NOT NULL,
    branch_id     uuid NOT NULL,
    product_id    uuid NOT NULL,
    order_id      uuid NOT NULL REFERENCES public.online_orders (id),
    order_item_id uuid NOT NULL REFERENCES public.online_order_items (id),
    quantity      numeric(12,3) NOT NULL,
    status        text NOT NULL DEFAULT 'active',
    created_at    timestamptz NOT NULL DEFAULT now(),
    resolved_at   timestamptz,
    CONSTRAINT stock_reservations_quantity_check CHECK (quantity > 0),
    CONSTRAINT stock_reservations_status_check
        CHECK (status IN ('active', 'committed', 'released')),
    CONSTRAINT stock_reservations_item_key UNIQUE (order_item_id),
    CONSTRAINT stock_reservations_branch_fk
        FOREIGN KEY (branch_id, business_id)
        REFERENCES public.branches (id, business_id),
    CONSTRAINT stock_reservations_product_fk
        FOREIGN KEY (product_id, business_id)
        REFERENCES public.products (id, business_id)
);

CREATE INDEX IF NOT EXISTS stock_reservations_active_idx
    ON public.stock_reservations (business_id, branch_id, product_id)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS stock_reservations_order_idx
    ON public.stock_reservations (order_id);

-- Same model as the other batch-inventory tables: only the backend (service
-- connection) reads and writes this table, never browser clients.
ALTER TABLE public.stock_reservations ENABLE ROW LEVEL SECURITY;
