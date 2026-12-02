-- WALK BY FAITH: database schema (Supabase / Postgres).
-- Public site reads profiles, public settings and recent gifts; only admins
-- (emails in public.admins) can read all gifts and change things. Payment
-- secrets live in public.secrets, which nobody but the server function
-- (service role) can read.

create table if not exists public.admins (email text primary key);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

-- Profile text the admin can change (name, headline, tag, about, verse, goal, showGoal, goalFrom).
create table if not exists public.profiles (
  id int primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Public payment settings (on/off, brand name, bank details, publishable keys). No secrets here.
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- Secret keys: no policies at all, so only the service role can read or write.
create table if not exists public.secrets (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

-- One row per payment. A monthly gift's first payment has monthly = true;
-- each later month is a new row with parent_id pointing at it.
create table if not exists public.gifts (
  id bigint generated always as identity (start with 1001) primary key,
  token uuid not null default gen_random_uuid() unique,
  profile int not null,
  name text not null default 'Anonymous',
  amount numeric(10,2) not null check (amount >= 1 and amount <= 10000),
  method text not null,
  message text not null default '',
  country text not null default 'ZZ',
  source text not null default 'direct',
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed')),
  monthly boolean not null default false,
  parent_id bigint references public.gifts(id),
  provider text,            -- stripe | paypal | manual
  provider_ref text,        -- checkout session / order / sale id
  subscription_id text,     -- Stripe subscription or PayPal subscription id
  paypal_account text,      -- which PayPal account received it
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists gifts_profile_idx on public.gifts (profile, created_at desc);
create index if not exists gifts_sub_idx on public.gifts (subscription_id);
create unique index if not exists gifts_ref_idx on public.gifts (provider_ref) where provider_ref is not null;

alter table public.admins enable row level security;
alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.secrets enable row level security;
alter table public.gifts enable row level security;

drop policy if exists "admins read self" on public.admins;
create policy "admins read self" on public.admins for select using (public.is_admin());

drop policy if exists "profiles public read" on public.profiles;
create policy "profiles public read" on public.profiles for select using (true);
drop policy if exists "profiles admin write" on public.profiles;
create policy "profiles admin write" on public.profiles for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "settings public read" on public.settings;
create policy "settings public read" on public.settings for select using (true);
drop policy if exists "settings admin write" on public.settings;
create policy "settings admin write" on public.settings for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "gifts admin read" on public.gifts;
create policy "gifts admin read" on public.gifts for select using (public.is_admin());
drop policy if exists "gifts admin update" on public.gifts;
create policy "gifts admin update" on public.gifts for update using (public.is_admin()) with check (public.is_admin());

-- Donor page: recent completed gifts and the goal total, without private fields.
create or replace function public.profile_feed(p_profile int, p_since timestamptz default 'epoch')
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'raised', coalesce((select sum(amount) from gifts where profile = p_profile and status = 'completed' and created_at >= p_since), 0),
    'recent', coalesce((select json_agg(r) from (
      select name, amount, message, created_at, monthly from gifts
      where profile = p_profile and status = 'completed' and parent_id is null
      order by created_at desc limit 6) r), '[]'::json))
$$;

-- Invoice page: one gift by its secret token (the link the donor gets).
create or replace function public.get_invoice(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select row_to_json(g) from (
    select id, profile, name, amount, method, message, country, status, monthly, created_at
    from gifts where token = p_token) g
$$;

grant execute on function public.profile_feed(int, timestamptz) to anon, authenticated;
grant execute on function public.get_invoice(uuid) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Traffic: one row per page visit (no personal data, just profile, page, source, country, a random visitor id).
create table if not exists public.visits (
  id bigint generated always as identity primary key,
  page text not null,
  profile int,
  source text not null default 'direct',
  country text not null default 'ZZ',
  visitor text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists visits_time_idx on public.visits (created_at desc);
alter table public.visits enable row level security;
drop policy if exists "visits admin read" on public.visits;
create policy "visits admin read" on public.visits for select using (public.is_admin());

create or replace function public.log_visit(p_page text, p_profile int, p_source text, p_country text, p_visitor text)
returns void language sql security definer set search_path = public as $$
  insert into visits (page, profile, source, country, visitor)
  values (left(coalesce(p_page, ''), 30), p_profile, left(coalesce(p_source, 'direct'), 20),
          case when p_country ~ '^[A-Z]{2}$' then p_country else 'ZZ' end, left(coalesce(p_visitor, ''), 40))
$$;
grant execute on function public.log_visit(text, int, text, text, text) to anon, authenticated;

-- New projects don't grant table access automatically; RLS policies above still decide which rows.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on public.profiles, public.settings to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant update on public.settings to authenticated;
grant select, update on public.gifts to authenticated;
grant select on public.visits, public.admins to authenticated;
revoke all on public.secrets from anon, authenticated;
