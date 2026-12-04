-- ============================================================
-- 0017: categories.color and categories.icon
--
-- Run in the Supabase SQL editor after 0016. Safe to run twice.
--
-- The Category model and the Categories page use a colour and an icon, but the
-- live table never had these columns, so every "list categories" request failed
-- with "column categories.color does not exist" and the Categories page and the
-- product form's category list stayed empty.
-- ============================================================

alter table public.categories add column if not exists color varchar(7) not null default '#64748b';
alter table public.categories add column if not exists icon text;
