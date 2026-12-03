-- ============================================================
-- 0015: Security hardening found by the December 2026 audit
--
-- Run in the Supabase SQL editor after 0014. Safe to run twice.
--
-- 1. public.create_business is reachable by any signed-in user through the
--    public REST API (the backend itself calls it that way, with the user's
--    token, so access cannot simply be revoked). It now refuses when the
--    platform owner has closed registrations, so the "registrations open"
--    setting cannot be bypassed by calling the function directly. It also
--    uses the platform's default trial length.
-- 2. Tables that only the backend role reads (RLS on, no policy) are marked
--    with a comment so the advisor's "no policy" notice is understood as
--    intentional.
-- The helper functions is_business_member, has_business_role and
-- can_access_branch stay executable: row-level-security policies call them as
-- the signed-in role, and they only answer about the caller's own memberships.
-- ============================================================

create or replace function public.create_business(
  p_name text,
  p_slug text,
  p_phone text default null,
  p_address text default null
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid;
  v_business_id uuid;
  v_open jsonb;
  v_trial_days integer;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select value into v_open from public.platform_settings where key = 'registrations_open';
  if v_open is not null and v_open = 'false'::jsonb then
    raise exception 'Business registration is closed';
  end if;

  if nullif(trim(p_name), '') is null or nullif(trim(p_slug), '') is null then
    raise exception 'Business name and slug are required';
  end if;

  select case when jsonb_typeof(value) = 'number' then (value #>> '{}')::integer end
    into v_trial_days
    from public.platform_settings where key = 'default_trial_days';
  v_trial_days := coalesce(v_trial_days, 14);

  insert into public.businesses (name, slug, phone, address)
  values (trim(p_name), lower(trim(p_slug)), p_phone, p_address)
  returning id into v_business_id;

  insert into public.business_members (business_id, user_id, role)
  values (v_business_id, v_user_id, 'owner');

  insert into public.branches (business_id, name, is_main)
  values (v_business_id, 'Main Branch', true);

  insert into public.subscriptions (business_id, plan, status, trial_ends_at)
  values (v_business_id, 'free', 'trial', now() + make_interval(days => v_trial_days));

  return v_business_id;
end;
$function$;

revoke all on function public.create_business(text, text, text, text) from public;
revoke all on function public.create_business(text, text, text, text) from anon;
grant execute on function public.create_business(text, text, text, text) to authenticated;

comment on table public.plans is 'Backend only: RLS on with no policy on purpose.';
comment on table public.platform_admins is 'Backend only: RLS on with no policy on purpose.';
comment on table public.platform_settings is 'Backend only: RLS on with no policy on purpose.';
comment on table public.support_tickets is 'Backend only: RLS on with no policy on purpose.';
comment on table public.support_messages is 'Backend only: RLS on with no policy on purpose.';
comment on table public.customer_credentials is 'Backend only: RLS on with no policy on purpose.';
comment on table public.stock_reservations is 'Backend only: RLS on with no policy on purpose.';
comment on table public.business_invitation_branches is 'Backend only: RLS on with no policy on purpose.';
