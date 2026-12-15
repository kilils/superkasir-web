-- SuperKasir Web — skema inti.
-- Semua tabel bisnis punya store_id agar siap multi-cabang. Uang disimpan dalam rupiah penuh (bigint).

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;
comment on schema app is 'Fungsi bantu internal (tidak diekspos lewat API).';

-- ---------------------------------------------------------------- toko & staf
create table public.stores (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 80),
  address     text not null default '' check (length(address) <= 200),
  phone       text not null default '' check (length(phone) <= 60),
  timezone    text not null default 'Asia/Jakarta',
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table public.staff (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores(id) on delete cascade,
  name           text not null check (length(name) between 1 and 40),
  role           text not null check (role in ('OWNER','ADMIN','CASHIER','KITCHEN')),
  pin_hash       text not null,
  is_default_pin boolean not null default false,
  is_active      boolean not null default true,
  auth_user_id   uuid unique references auth.users(id) on delete set null,
  sort_order     int not null default 0,
  created_at     timestamptz not null default now()
);
create index staff_store_idx on public.staff(store_id);
-- Satu Owner per toko (Owner yang memegang email & mendaftarkan perangkat).
create unique index staff_one_owner on public.staff(store_id) where role = 'OWNER';

-- Perangkat (browser) yang didaftarkan Owner. Token hanya disimpan sebagai hash.
create table public.devices (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  name         text not null check (length(name) between 1 and 40),
  code         text not null check (code ~ '^[A-Z0-9]{1,4}$'),
  kind         text not null default 'POS' check (kind in ('POS','KITCHEN','TV')),
  token_hash   text not null unique,
  created_by   uuid references public.staff(id) on delete set null,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  unique (store_id, code)
);

-- Perlindungan tebak PIN: per perangkat + staf.
create table public.login_attempts (
  device_id    uuid not null references public.devices(id) on delete cascade,
  staff_id     uuid not null references public.staff(id) on delete cascade,
  failures     int not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (device_id, staff_id)
);

-- ---------------------------------------------------------------- katalog
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(name) between 1 and 60),
  sort_order int not null default 0,
  color      text not null default '#8B1E1E' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  is_active  boolean not null default true
);
create index categories_store_idx on public.categories(store_id);

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  store_id            uuid not null references public.stores(id) on delete cascade,
  category_id         uuid references public.categories(id) on delete set null,
  name                text not null check (length(name) between 1 and 80),
  description         text not null default '',
  price               bigint not null check (price >= 0),
  sku                 text not null default '',
  badge               text not null default '',
  image_url           text,
  is_active           boolean not null default true,
  track_stock         boolean not null default false,
  stock               int not null default 0,
  low_stock_threshold int not null default 5,
  sort_order          int not null default 0,
  sold_out            boolean not null default false,
  updated_at          timestamptz not null default now()
);
create index products_store_idx on public.products(store_id);
create index products_category_idx on public.products(category_id);

create table public.channels (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores(id) on delete cascade,
  name           text not null check (length(name) between 1 and 40),
  markup_percent numeric(6,2) not null default 0 check (markup_percent >= 0),
  round_to       bigint not null default 0 check (round_to >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0
);
create index channels_store_idx on public.channels(store_id);

create table public.product_channel_prices (
  product_id uuid not null references public.products(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  store_id   uuid not null references public.stores(id) on delete cascade,
  price      bigint not null check (price >= 0),
  primary key (product_id, channel_id)
);
create index pcp_store_idx on public.product_channel_prices(store_id);

create table public.modifier_groups (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  min_select int not null default 0 check (min_select >= 0),
  max_select int not null default 0 check (max_select >= 0),
  sort_order int not null default 0,
  is_active  boolean not null default true
);
create index modifier_groups_store_idx on public.modifier_groups(store_id);

create table public.modifier_options (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  group_id   uuid not null references public.modifier_groups(id) on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  price      bigint not null default 0 check (price >= 0),
  sort_order int not null default 0,
  is_active  boolean not null default true
);
create index modifier_options_group_idx on public.modifier_options(group_id);
create index modifier_options_store_idx on public.modifier_options(store_id);

create table public.product_modifier_groups (
  product_id uuid not null references public.products(id) on delete cascade,
  group_id   uuid not null references public.modifier_groups(id) on delete cascade,
  store_id   uuid not null references public.stores(id) on delete cascade,
  sort_order int not null default 0,
  primary key (product_id, group_id)
);
create index pmg_store_idx on public.product_modifier_groups(store_id);

-- ---------------------------------------------------------------- promo & voucher
create table public.promos (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores(id) on delete cascade,
  name           text not null check (length(name) between 1 and 60),
  description    text not null default '',
  type           text not null check (type in ('PERCENT','AMOUNT','SPECIAL_PRICE','BUY_X_GET_Y')),
  scope          text not null check (scope in ('ORDER','CATEGORY','PRODUCT')),
  value          numeric(12,2) not null default 0,
  special_price  bigint,
  min_purchase   bigint not null default 0,
  max_discount   bigint,
  start_date     date,
  end_date       date,
  days_mask      int not null default 127 check (days_mask between 0 and 127),
  start_minute   int check (start_minute between 0 and 1439),
  end_minute     int check (end_minute between 0 and 1439),
  channel_ids    uuid[] not null default '{}',
  target_ids     uuid[] not null default '{}',
  buy_product_id uuid references public.products(id) on delete set null,
  buy_qty        int not null default 1,
  get_product_id uuid references public.products(id) on delete set null,
  get_qty        int not null default 1,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
create index promos_store_idx on public.promos(store_id);

create table public.vouchers (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  code         text not null check (code ~ '^[A-Z0-9_-]{2,20}$'),
  name         text not null check (length(name) between 1 and 60),
  type         text not null check (type in ('PERCENT','AMOUNT')),
  value        numeric(12,2) not null,
  min_purchase bigint not null default 0,
  max_discount bigint,
  start_date   date,
  end_date     date,
  days_mask    int not null default 127 check (days_mask between 0 and 127),
  quota        int,
  used_count   int not null default 0,
  stackable    boolean not null default true,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (store_id, code)
);

-- ---------------------------------------------------------------- transaksi
create table public.shifts (
  id            uuid primary key,
  store_id      uuid not null references public.stores(id) on delete cascade,
  device_id     uuid references public.devices(id) on delete set null,
  staff_id      uuid references public.staff(id) on delete set null,
  staff_name    text not null,
  opened_at     timestamptz not null,
  opening_cash  bigint not null check (opening_cash >= 0),
  closed_at     timestamptz,
  closed_by     text,
  expected_cash bigint,
  closing_cash  bigint,
  note          text not null default ''
);
create index shifts_store_idx on public.shifts(store_id, opened_at desc);
create unique index shifts_one_open_per_device on public.shifts(device_id) where closed_at is null;

create table public.orders (
  id                 uuid primary key,
  store_id           uuid not null references public.stores(id) on delete cascade,
  device_id          uuid references public.devices(id) on delete set null,
  number             text not null,
  status             text not null check (status in ('OPEN','PAID','VOID')),
  channel_id         uuid references public.channels(id) on delete set null,
  channel_name       text not null default '-',
  customer_name      text not null default '' check (length(customer_name) <= 40),
  table_no           text not null default '' check (length(table_no) <= 10),
  note               text not null default '' check (length(note) <= 300),
  subtotal           bigint not null default 0,
  promo_discount     bigint not null default 0,
  voucher_id         uuid references public.vouchers(id) on delete set null,
  voucher_code       text,
  voucher_discount   bigint not null default 0,
  service_charge     bigint not null default 0,
  tax                bigint not null default 0,
  total              bigint not null default 0,
  paid_amount        bigint not null default 0,
  change_amount      bigint not null default 0,
  created_at         timestamptz not null,
  updated_at         timestamptz not null default now(),
  paid_at            timestamptz,
  cashier_id         uuid references public.staff(id) on delete set null,
  cashier_name       text not null,
  shift_id           uuid references public.shifts(id) on delete set null,
  void_reason        text,
  voided_at          timestamptz,
  voided_by          text,
  offline            boolean not null default false,
  receipt_token      text unique,
  receipt_expires_at timestamptz,
  unique (store_id, number)
);
create index orders_store_status_idx on public.orders(store_id, status);
create index orders_store_paid_idx on public.orders(store_id, paid_at desc);
create index orders_shift_idx on public.orders(shift_id);

create table public.order_items (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  product_id      uuid,
  product_name    text not null,
  category_id     uuid,
  category_name   text not null default '',
  unit_price      bigint not null,
  qty             int not null check (qty > 0),
  modifiers_total bigint not null default 0,
  modifiers       jsonb not null default '[]'::jsonb,
  discount        bigint not null default 0,
  promo_name      text,
  line_total      bigint not null,
  note            text not null default '',
  sent_qty        int not null default 0,
  sort_order      int not null default 0
);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_store_idx on public.order_items(store_id);

create table public.order_discounts (
  id       uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  source   text not null check (source in ('PROMO','VOUCHER')),
  ref_id   uuid,
  name     text not null,
  amount   bigint not null
);
create index order_discounts_order_idx on public.order_discounts(order_id);

create table public.payments (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  store_id   uuid not null references public.stores(id) on delete cascade,
  method     text not null check (method in ('CASH','QRIS','TRANSFER','EWALLET')),
  amount     bigint not null check (amount > 0),
  reference  text not null default '',
  created_at timestamptz not null
);
create index payments_order_idx on public.payments(order_id);
create index payments_store_idx on public.payments(store_id, created_at);

create table public.stock_movements (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  product_id   uuid references public.products(id) on delete set null,
  product_name text not null,
  delta        int not null,
  stock_after  int not null,
  reason       text not null check (reason in ('SALE','VOID','RESTOCK','ADJUST','WASTE')),
  note         text not null default '',
  order_id     uuid references public.orders(id) on delete set null,
  staff_name   text not null,
  created_at   timestamptz not null default now()
);
create index stock_movements_store_idx on public.stock_movements(store_id, created_at desc);

create table public.kitchen_tickets (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  order_id      uuid references public.orders(id) on delete cascade,
  order_number  text not null,
  table_no      text not null default '',
  customer_name text not null default '',
  channel_name  text not null default '',
  cashier_name  text not null default '',
  note          text not null default '',
  items         jsonb not null,
  is_addition   boolean not null default false,
  status        text not null default 'NEW' check (status in ('NEW','COOKING','READY','SERVED','CANCELLED','CLOSED')),
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ready_at      timestamptz,
  served_at     timestamptz,
  updated_at    timestamptz not null default now()
);
create index kitchen_tickets_store_idx on public.kitchen_tickets(store_id, created_at desc);
create index kitchen_tickets_order_idx on public.kitchen_tickets(order_id);

-- Hal yang perlu ditinjau Owner (mis. konflik transaksi offline).
create table public.review_items (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  kind        text not null check (kind in ('STOCK_NEGATIVE','VOUCHER_QUOTA','VOUCHER_INACTIVE','NUMBER_COLLISION','PAID_AFTER_VOID','PRICE_MISMATCH','OTHER')),
  order_id    uuid references public.orders(id) on delete cascade,
  message     text not null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);
create index review_items_store_idx on public.review_items(store_id, resolved_at, created_at desc);
