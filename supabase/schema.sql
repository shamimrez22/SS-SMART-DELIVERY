-- SS SMART DELIVERY — Ready-to-Paste Supabase PostgreSQL Schema
-- Run this once inside Supabase Dashboard -> SQL Editor -> New query -> Run.

create table if not exists public.products (
  id text primary key,
  sku text not null,
  post_id text,
  name text not null,
  name_en text not null default '',
  category text not null,
  subcategory text,
  price double precision not null default 0,
  discount_percent double precision,
  dhaka_delivery_charge integer,
  outside_delivery_charge integer,
  stock integer not null default 0,
  unit text,
  material text,
  origin text,
  description text not null default '',
  description_en text,
  care_instructions text,
  image text not null default '',
  gallery jsonb not null default '[]'::jsonb,
  variants jsonb not null default '[]'::jsonb,
  tags jsonb not null default '[]'::jsonb,
  featured boolean not null default false,
  direct_to_landing boolean not null default false,
  rating double precision not null default 5,
  vendor_id text not null default 'v-rupgonj',
  created_at text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id text primary key,
  slug text not null,
  name text not null,
  name_en text not null default '',
  subtitle text not null default '',
  image text not null default '',
  promo_banner text,
  subcategories jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.coupons (
  id text primary key,
  code text not null unique,
  label text not null default '',
  type text not null default 'percent',
  value double precision not null default 0,
  min_order double precision not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.landing_pages (
  id text primary key,
  slug text not null,
  headline text not null,
  subheadline text not null default '',
  product_id text not null default '',
  main_image text,
  related_category text,
  related_product_ids jsonb not null default '[]'::jsonb,
  offer_price double precision not null default 0,
  regular_price double precision not null default 0,
  badge_text text not null default 'SPECIAL OFFER',
  highlights jsonb not null default '[]'::jsonb,
  cta_text text not null default 'ORDER NOW',
  active boolean not null default true,
  created_at text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.hero_slides (
  id text primary key,
  kicker text not null default '',
  title text not null default '',
  subtitle text not null default '',
  cta_label text not null default 'ORDER NOW',
  cta_category text,
  image text not null default '',
  full_banner boolean not null default false,
  gradient text,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  address text not null,
  city text not null,
  delivery_area text not null default 'dhaka',
  payment_method text not null default 'cod',
  payment_sender_number text,
  transaction_id text,
  coupon_code text,
  discount_amount double precision not null default 0,
  subtotal double precision not null default 0,
  delivery_charge double precision not null default 0,
  total double precision not null default 0,
  status text not null default 'Pending',
  items jsonb not null default '[]'::jsonb,
  note text,
  user_id text,
  created_at text not null,
  updated_at text not null
);

create table if not exists public.payment_messages (
  id text primary key,
  method text not null default 'bkash',
  sender_number text not null,
  transaction_id text not null,
  amount double precision,
  customer_name text,
  order_id text,
  note text,
  status text not null default 'Unread',
  created_at text not null,
  updated_at text not null
);

create table if not exists public.site_settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.store_meta (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Keep-alive table so automated pings prevent Supabase 7-day free-tier auto-pause
create table if not exists public.keepalive_pings (
  id integer primary key default 1,
  last_ping timestamptz not null default now()
);

insert into public.keepalive_pings (id, last_ping)
values (1, now())
on conflict (id) do update set last_ping = now();

-- Enable Row Level Security (RLS)
alter table public.products enable row level security;
alter table public.categories enable row level security;
alter table public.coupons enable row level security;
alter table public.landing_pages enable row level security;
alter table public.hero_slides enable row level security;
alter table public.orders enable row level security;
alter table public.payment_messages enable row level security;
alter table public.site_settings enable row level security;
alter table public.store_meta enable row level security;
alter table public.keepalive_pings enable row level security;

-- Public read policies for storefront catalog
drop policy if exists "public_read_products" on public.products;
create policy "public_read_products" on public.products for select using (true);

drop policy if exists "public_read_categories" on public.categories;
create policy "public_read_categories" on public.categories for select using (true);

drop policy if exists "public_read_coupons" on public.coupons;
create policy "public_read_coupons" on public.coupons for select using (true);

drop policy if exists "public_read_landing_pages" on public.landing_pages;
create policy "public_read_landing_pages" on public.landing_pages for select using (true);

drop policy if exists "public_read_hero_slides" on public.hero_slides;
create policy "public_read_hero_slides" on public.hero_slides for select using (true);

drop policy if exists "public_read_site_settings" on public.site_settings;
create policy "public_read_site_settings" on public.site_settings for select using (true);

drop policy if exists "public_read_store_meta" on public.store_meta;
create policy "public_read_store_meta" on public.store_meta for select using (true);

-- Keep-alive read policy (safe: returns only timestamp, no customer data)
drop policy if exists "public_read_keepalive" on public.keepalive_pings;
create policy "public_read_keepalive" on public.keepalive_pings for select using (true);

-- Public insert policies for checkout orders & payment verification messages (forced initial status)
drop policy if exists "public_create_orders" on public.orders;
create policy "public_create_orders" on public.orders for insert with check (status = 'Pending');

drop policy if exists "public_create_payment_messages" on public.payment_messages;
create policy "public_create_payment_messages" on public.payment_messages for insert with check (status = 'Unread');

-- Optional exact PostgreSQL database size RPC for the Admin Panel Database tab (service_role only)
create or replace function public.get_db_size_bytes()
returns bigint
language sql
security definer
set search_path = public
as $$
  select pg_database_size(current_database())::bigint;
$$;

revoke all on function public.get_db_size_bytes() from public, anon, authenticated;
grant execute on function public.get_db_size_bytes() to service_role;
