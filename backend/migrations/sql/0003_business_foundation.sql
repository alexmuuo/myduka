-- ============================================================
-- MyDuka Phase 2: Business Foundation
-- ============================================================
--
-- Additive and idempotent. Safe to run more than once.
-- It never drops, renames, retypes or rewrites an existing
-- table, column or row.
--
-- HOW TO APPLY
--   1. Review this file.
--   2. Back up the database, then EITHER run it once in the Supabase
--      SQL editor (role: postgres) OR run `flask db upgrade` (revision
--      0003_business_foundation, which executes this file inside one
--      transaction). If any statement fails, nothing is applied.
--      On a database already stamped at 0002, `flask db upgrade`
--      applies only this file.
--   3. Deploy the Phase 2 backend.
--
-- Phase 1 sign-in and business registration do not read the new
-- businesses/branches columns, so they keep working even before
-- this file is applied. The Phase 2 branch, staff and invitation
-- endpoints need it.
--
-- The backend connects with DATABASE_URL (a server-side role) and
-- is not affected by the row level security enabled below.
-- ============================================================


-- ------------------------------------------------------------
-- 1. businesses: profile and location details
-- ------------------------------------------------------------

ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS description text,
    ADD COLUMN IF NOT EXISTS website     text,
    ADD COLUMN IF NOT EXISTS city        text,
    ADD COLUMN IF NOT EXISTS region      text,
    ADD COLUMN IF NOT EXISTS country     text,
    ADD COLUMN IF NOT EXISTS latitude    numeric(9, 6),
    ADD COLUMN IF NOT EXISTS longitude   numeric(9, 6);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'businesses_latitude_range_check'
          AND conrelid = 'public.businesses'::regclass
    ) THEN
        ALTER TABLE public.businesses
            ADD CONSTRAINT businesses_latitude_range_check
            CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'businesses_longitude_range_check'
          AND conrelid = 'public.businesses'::regclass
    ) THEN
        ALTER TABLE public.businesses
            ADD CONSTRAINT businesses_longitude_range_check
            CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
    END IF;
END
$$;


-- ------------------------------------------------------------
-- 2. branches: optional branch manager
-- ------------------------------------------------------------
-- The manager must be a member of the SAME business. The composite
-- foreign key relies on the existing unique constraint
-- business_members (business_id, user_id), the same one that
-- branch_staff already references. A NULL manager is not checked.

ALTER TABLE public.branches
    ADD COLUMN IF NOT EXISTS manager_user_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'branches_manager_member_fkey'
          AND conrelid = 'public.branches'::regclass
    ) THEN
        ALTER TABLE public.branches
            ADD CONSTRAINT branches_manager_member_fkey
            FOREIGN KEY (business_id, manager_user_id)
            REFERENCES public.business_members (business_id, user_id);
    END IF;
END
$$;

-- One branch name per business (case and surrounding space
-- insensitive). Skipped, with a notice, if duplicates already exist
-- so that existing rows are never touched.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.branches
        GROUP BY business_id, lower(btrim(name))
        HAVING count(*) > 1
    ) THEN
        RAISE NOTICE
            'Skipped unique branch-name index: duplicate branch names '
            'already exist. Rename them, then run this file again.';
    ELSE
        CREATE UNIQUE INDEX IF NOT EXISTS branches_business_lower_name_key
            ON public.branches (business_id, lower(btrim(name)));
    END IF;
END
$$;


-- ------------------------------------------------------------
-- 3. business_members: index used by role / last-owner checks
-- ------------------------------------------------------------

CREATE INDEX IF NOT EXISTS business_members_business_role_active_idx
    ON public.business_members (business_id, role)
    WHERE is_active;


-- ------------------------------------------------------------
-- 4. business_invitations (EXISTING table, extended)
-- ------------------------------------------------------------
-- The live database already has business_invitations (id, business_id,
-- email, role, invitation_token, invited_by, expires_at, accepted_at,
-- created_at). Nothing in the Flask backend used it before Phase 2.
-- This only ADDS columns; existing columns and rows are kept.
--
-- Lifecycle: pending -> accepted | revoked | expired.
-- Phase 2 stores only a SHA-256 hash of the token (token_hash). The
-- legacy plaintext invitation_token column keeps its random default
-- and is never read, returned or accepted by the API.

ALTER TABLE public.business_invitations
    ADD COLUMN IF NOT EXISTS token_hash  text,
    ADD COLUMN IF NOT EXISTS status      text NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS accepted_by uuid
        REFERENCES auth.users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS revoked_by  uuid
        REFERENCES auth.users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS revoked_at  timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at  timestamptz NOT NULL DEFAULT now();

-- Legacy rows have no token_hash, so they can never be accepted
-- through the Phase 2 flow. Record that honestly instead of leaving
-- them "pending". Rows already handled by this file are untouched
-- (token_hash is set on every row the API creates).
UPDATE public.business_invitations
SET status = CASE
        WHEN accepted_at IS NOT NULL THEN 'accepted'
        ELSE 'expired'
    END
WHERE token_hash IS NULL
  AND status = 'pending';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'business_invitations_status_check'
          AND conrelid = 'public.business_invitations'::regclass
    ) THEN
        ALTER TABLE public.business_invitations
            ADD CONSTRAINT business_invitations_status_check
            CHECK (status IN ('pending', 'accepted', 'revoked', 'expired'));
    END IF;

    -- NOT VALID: applies to new and updated rows without failing on
    -- any legacy row that was stored with capital letters.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'business_invitations_email_lowercase_check'
          AND conrelid = 'public.business_invitations'::regclass
    ) THEN
        ALTER TABLE public.business_invitations
            ADD CONSTRAINT business_invitations_email_lowercase_check
            CHECK (email = lower(email)) NOT VALID;
    END IF;
END
$$;

-- The existing role check allows admin/manager/cashier. The API only
-- ever writes manager or cashier (ownership is never granted by
-- invitation), so that constraint is left as it is.

CREATE UNIQUE INDEX IF NOT EXISTS business_invitations_token_hash_key
    ON public.business_invitations (token_hash)
    WHERE token_hash IS NOT NULL;

-- At most one pending invitation per business and email address.
CREATE UNIQUE INDEX IF NOT EXISTS business_invitations_one_pending_key
    ON public.business_invitations (business_id, email)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS business_invitations_business_status_idx
    ON public.business_invitations (business_id, status, created_at DESC);


-- ------------------------------------------------------------
-- 5. business_invitation_branches
-- ------------------------------------------------------------
-- Branches the invited employee will be assigned to on acceptance.
-- The API verifies that every branch belongs to the invitation's
-- business, both when the invitation is created and again when it is
-- accepted.

CREATE TABLE IF NOT EXISTS public.business_invitation_branches (
    invitation_id uuid NOT NULL
                  REFERENCES public.business_invitations (id)
                  ON DELETE CASCADE,

    branch_id     uuid NOT NULL
                  REFERENCES public.branches (id)
                  ON DELETE CASCADE,

    PRIMARY KEY (invitation_id, branch_id)
);

CREATE INDEX IF NOT EXISTS business_invitation_branches_branch_idx
    ON public.business_invitation_branches (branch_id);


-- ------------------------------------------------------------
-- 6. Access to the invitation tables
-- ------------------------------------------------------------
-- business_invitations already has row level security and a policy
-- for owners/admins; that is left unchanged. The new link table is
-- locked away from the public REST API: it is reachable only through
-- the Flask backend.

ALTER TABLE public.business_invitation_branches
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_invitation_branches
    FROM anon, authenticated;



-- ============================================================
-- MANUAL ROLLBACK (not run automatically)
-- ============================================================
-- DROP TABLE IF EXISTS public.business_invitation_branches;
-- The business_invitations table pre-dates Phase 2; only drop the
-- columns/indexes this file added:
-- DROP INDEX IF EXISTS public.business_invitations_one_pending_key;
-- DROP INDEX IF EXISTS public.business_invitations_token_hash_key;
-- DROP INDEX IF EXISTS public.business_invitations_business_status_idx;
-- ALTER TABLE public.business_invitations
--     DROP CONSTRAINT IF EXISTS business_invitations_status_check,
--     DROP CONSTRAINT IF EXISTS business_invitations_email_lowercase_check,
--     DROP COLUMN IF EXISTS token_hash, DROP COLUMN IF EXISTS status,
--     DROP COLUMN IF EXISTS accepted_by, DROP COLUMN IF EXISTS revoked_by,
--     DROP COLUMN IF EXISTS revoked_at, DROP COLUMN IF EXISTS updated_at;
-- DROP INDEX IF EXISTS public.business_members_business_role_active_idx;
-- DROP INDEX IF EXISTS public.branches_business_lower_name_key;
-- ALTER TABLE public.branches
--     DROP CONSTRAINT IF EXISTS branches_manager_member_fkey,
--     DROP COLUMN IF EXISTS manager_user_id;
-- ALTER TABLE public.businesses
--     DROP CONSTRAINT IF EXISTS businesses_latitude_range_check,
--     DROP CONSTRAINT IF EXISTS businesses_longitude_range_check,
--     DROP COLUMN IF EXISTS description,
--     DROP COLUMN IF EXISTS website,
--     DROP COLUMN IF EXISTS city,
--     DROP COLUMN IF EXISTS region,
--     DROP COLUMN IF EXISTS country,
--     DROP COLUMN IF EXISTS latitude,
--     DROP COLUMN IF EXISTS longitude;
