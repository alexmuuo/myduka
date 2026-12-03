-- ============================================================
-- 0014: Support tickets
--
-- Run in the Supabase SQL editor after 0013. Safe to run twice.
--
-- A business owner or manager opens a ticket and the platform team replies
-- from the Super Admin inbox.
--   open      waiting for the platform team
--   pending   the platform team replied, waiting for the business
--   resolved  answered; a new message from the business reopens it
--   closed    finished; no more messages
-- Both tables are private to the backend role.
-- ============================================================

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  subject text not null check (length(trim(subject)) between 3 and 150),
  category text not null default 'general'
    check (category in ('general', 'billing', 'technical', 'account')),
  status text not null default 'open'
    check (status in ('open', 'pending', 'resolved', 'closed')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  author_type text not null check (author_type in ('business', 'platform')),
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists support_tickets_business_idx
  on public.support_tickets (business_id, last_message_at desc);
create index if not exists support_tickets_status_idx
  on public.support_tickets (status, last_message_at desc);
create index if not exists support_messages_ticket_idx
  on public.support_messages (ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_tickets from anon, authenticated;
revoke all on public.support_messages from anon, authenticated;
