-- Karma Wrapped: Monatskennzahlen aus Social Media (Instagram, TikTok, Pinterest, Search Console)
-- und aus dem operativen Betrieb (Karma-App: Mengen, Reste, Feedback). Beides sind Momentaufnahmen
-- je Monat (Key/Value + optionale Details), nur für die Geschäftsführung lesbar/schreibbar.
create table if not exists public.social_monthly (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  platform text not null check (platform in ('instagram','tiktok','pinterest','search_console')),
  metric text not null,
  value numeric,
  detail jsonb,
  updated_at timestamptz not null default now(),
  unique (period_start, platform, metric)
);
create table if not exists public.ops_monthly (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  metric text not null,
  value numeric,
  detail jsonb,
  updated_at timestamptz not null default now(),
  unique (period_start, metric)
);
alter table public.social_monthly enable row level security;
alter table public.ops_monthly enable row level security;
drop policy if exists "social_monthly_admin_all" on public.social_monthly;
create policy "social_monthly_admin_all" on public.social_monthly for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "ops_monthly_admin_all" on public.ops_monthly;
create policy "ops_monthly_admin_all" on public.ops_monthly for all using (public.is_admin()) with check (public.is_admin());
