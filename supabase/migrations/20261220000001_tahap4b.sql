-- Tahap 4B: bahan baku, resep, pembelian, HPP rata-rata tertimbang per cabang, laba kotor, stock opname.
-- Bahan dikelola pusat; stok & harga rata-rata bahan per cabang.
-- Menu dengan resep: bahan terpotong otomatis saat lunas, sisa porsi dihitung dari stok bahan.
-- Menu tanpa resep: HPP dari harga modal manual (product_costs).
-- Data biaya hanya bisa dibaca Admin ke atas (tabel terpisah agar Kasir tidak melihat modal).

-- ================================================================ bahan baku
create table public.ingredients (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  unit       text not null default 'g' check (unit in ('g','ml','pcs')),
  pack_name  text not null default '' check (length(pack_name) <= 20),
  pack_size  numeric(14,3) check (pack_size is null or (pack_size > 0 and pack_size <= 10000000)),
  low_stock  numeric(14,3) not null default 0 check (low_stock >= 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ingredients_store_name_idx on public.ingredients(store_id, lower(btrim(name)));

-- Stok & harga rata-rata (Rp per satuan dasar) per cabang.
create table public.ingredient_branches (
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete cascade,
  store_id      uuid not null references public.stores(id) on delete cascade,
  stock         numeric(16,3) not null default 0,
  avg_cost      numeric(16,4) not null default 0 check (avg_cost >= 0),
  updated_at    timestamptz not null default now(),
  primary key (ingredient_id, branch_id)
);
create index ingredient_branches_branch_idx on public.ingredient_branches(branch_id);

create or replace function app.ingredients_branch_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ingredient_branches(ingredient_id, branch_id, store_id)
  select new.id, b.id, new.store_id from public.branches b where b.store_id = new.store_id
  on conflict do nothing;
  return null;
end $$;
create trigger ingredients_branch_rows after insert on public.ingredients
  for each row execute function app.ingredients_branch_rows();

create or replace function app.branches_ingredient_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ingredient_branches(ingredient_id, branch_id, store_id)
  select i.id, new.id, new.store_id from public.ingredients i where i.store_id = new.store_id
  on conflict do nothing;
  return null;
end $$;
create trigger branches_ingredient_rows after insert on public.branches
  for each row execute function app.branches_ingredient_rows();

-- Satuan tidak boleh diganti setelah bahan dipakai (resep/stok akan salah arti).
create or replace function app.ingredients_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.unit <> old.unit and (
       exists (select 1 from public.recipe_items r where r.ingredient_id = old.id)
       or exists (select 1 from public.ingredient_movements m where m.ingredient_id = old.id)) then
    raise exception 'Satuan bahan tidak bisa diganti setelah dipakai di resep atau stok' using errcode = '55000';
  end if;
  return new;
end $$;

-- ================================================================ resep
-- Resep milik satu menu ATAU satu pilihan add-on. qty dalam satuan dasar bahan per 1 porsi.
create table public.recipe_items (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  product_id    uuid references public.products(id) on delete cascade,
  option_id     uuid references public.modifier_options(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  qty           numeric(12,3) not null check (qty > 0 and qty <= 1000000),
  sort_order    int not null default 0,
  check (num_nonnulls(product_id, option_id) = 1)
);
create unique index recipe_items_product_idx on public.recipe_items(product_id, ingredient_id) where product_id is not null;
create unique index recipe_items_option_idx on public.recipe_items(option_id, ingredient_id) where option_id is not null;
create index recipe_items_ingredient_idx on public.recipe_items(ingredient_id);

-- Harga modal manual untuk menu tanpa resep (mis. minuman botol).
create table public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  store_id   uuid not null references public.stores(id) on delete cascade,
  cost_price bigint not null check (cost_price >= 0 and cost_price <= 100000000),
  updated_at timestamptz not null default now()
);

-- Sisa porsi per cabang untuk menu dengan resep (null = tanpa resep). Dibaca kasir lewat product_branches.
alter table public.product_branches add column portions int;

-- ================================================================ mutasi, pembelian, opname
create table public.ingredient_movements (
  id              bigint generated always as identity primary key,
  store_id        uuid not null references public.stores(id) on delete cascade,
  branch_id       uuid not null references public.branches(id) on delete cascade,
  ingredient_id   uuid not null references public.ingredients(id) on delete cascade,
  ingredient_name text not null,
  delta           numeric(16,3) not null,
  stock_after     numeric(16,3) not null,
  unit_cost       numeric(16,4) not null default 0,
  reason          text not null check (reason in ('PURCHASE','PURCHASE_VOID','SALE','VOID','WASTE','ADJUST','OPNAME')),
  order_id        uuid,
  purchase_id     uuid,
  opname_id       uuid,
  note            text not null default '',
  staff_name      text not null default '',
  created_at      timestamptz not null default now()
);
create index ingredient_movements_branch_idx on public.ingredient_movements(store_id, branch_id, created_at desc);
create index ingredient_movements_ingredient_idx on public.ingredient_movements(ingredient_id, created_at desc);
create index ingredient_movements_order_idx on public.ingredient_movements(order_id) where order_id is not null;

create trigger ingredients_guard before update on public.ingredients
  for each row execute function app.ingredients_guard();

create table public.purchases (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  branch_id    uuid not null references public.branches(id) on delete cascade,
  supplier     text not null default '' check (length(supplier) <= 60),
  note         text not null default '' check (length(note) <= 200),
  purchased_on date not null,
  total        bigint not null default 0,
  staff_name   text not null default '',
  status       text not null default 'POSTED' check (status in ('POSTED','VOID')),
  void_reason  text,
  voided_by    text,
  voided_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index purchases_branch_idx on public.purchases(store_id, branch_id, purchased_on desc, created_at desc);

create table public.purchase_items (
  id              uuid primary key default gen_random_uuid(),
  purchase_id     uuid not null references public.purchases(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  branch_id       uuid not null references public.branches(id) on delete cascade,
  ingredient_id   uuid not null references public.ingredients(id) on delete restrict,
  ingredient_name text not null,
  unit            text not null,
  qty             numeric(16,3) not null check (qty > 0),
  pack_qty        numeric(14,3),
  pack_name       text not null default '',
  cost            bigint not null check (cost >= 0),
  sort_order      int not null default 0
);
create index purchase_items_purchase_idx on public.purchase_items(purchase_id);

create table public.stock_opnames (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  note       text not null default '' check (length(note) <= 200),
  staff_name text not null default '',
  item_count int not null default 0,
  diff_count int not null default 0,
  value_diff bigint not null default 0,
  created_at timestamptz not null default now()
);
create index stock_opnames_branch_idx on public.stock_opnames(store_id, branch_id, created_at desc);

create table public.stock_opname_items (
  id              uuid primary key default gen_random_uuid(),
  opname_id       uuid not null references public.stock_opnames(id) on delete cascade,
  store_id        uuid not null references public.stores(id) on delete cascade,
  branch_id       uuid not null references public.branches(id) on delete cascade,
  ingredient_id   uuid not null references public.ingredients(id) on delete cascade,
  ingredient_name text not null,
  unit            text not null,
  system_qty      numeric(16,3) not null,
  counted_qty     numeric(16,3) not null,
  diff            numeric(16,3) not null,
  unit_cost       numeric(16,4) not null default 0,
  value_diff      bigint not null default 0
);
create index stock_opname_items_opname_idx on public.stock_opname_items(opname_id);

-- HPP per baris pesanan (terpisah dari order_items agar tidak terbaca Kasir).
create table public.order_item_costs (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  order_id      uuid not null references public.orders(id) on delete cascade,
  store_id      uuid not null references public.stores(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete cascade,
  unit_cost     numeric(16,4) not null default 0,
  cost          bigint not null default 0,
  has_cost      boolean not null default false
);
create index order_item_costs_order_idx on public.order_item_costs(order_id);
create index order_item_costs_branch_idx on public.order_item_costs(store_id, branch_id);

alter table public.orders add column costs_applied boolean not null default false;

-- ================================================================ sisa porsi
create or replace function app.portions_for(p_product uuid, p_branch uuid) returns int
language sql stable security definer set search_path = '' as $$
  -- Tanpa resep = null (greatest() mengabaikan null, jadi dicek dengan count).
  select case when count(*) = 0 then null else greatest(0, floor(min(coalesce(ib.stock, 0) / r.qty)))::int end
  from public.recipe_items r
  left join public.ingredient_branches ib on ib.ingredient_id = r.ingredient_id and ib.branch_id = p_branch
  where r.product_id = p_product
$$;

create or replace function app.refresh_portions(p_products uuid[], p_branch uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.product_branches pb set portions = app.portions_for(pb.product_id, pb.branch_id)
  where pb.product_id = any(p_products) and (p_branch is null or pb.branch_id = p_branch)
    and pb.portions is distinct from app.portions_for(pb.product_id, pb.branch_id);
end $$;

create or replace function app.product_branches_portions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.portions := app.portions_for(new.product_id, new.branch_id);
  return new;
end $$;
create trigger product_branches_portions before insert on public.product_branches
  for each row execute function app.product_branches_portions();

create or replace function app.ingredient_branches_portions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.refresh_portions(array(select distinct r.product_id from public.recipe_items r
                                     where r.ingredient_id = new.ingredient_id and r.product_id is not null), new.branch_id);
  return null;
end $$;
create trigger ingredient_branches_portions after insert or update of stock on public.ingredient_branches
  for each row execute function app.ingredient_branches_portions();

create or replace function app.recipe_items_portions() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid := coalesce(new.product_id, old.product_id);
begin
  if v is not null then perform app.refresh_portions(array[v], null); end if;
  if tg_op = 'UPDATE' and old.product_id is distinct from new.product_id and old.product_id is not null then
    perform app.refresh_portions(array[old.product_id], null);
  end if;
  return null;
end $$;
create trigger recipe_items_portions after insert or update or delete on public.recipe_items
  for each row execute function app.recipe_items_portions();

-- ================================================================ helper stok bahan
create or replace function app.qty_txt(p numeric, p_unit text) returns text
language sql immutable set search_path = '' as $$
  select replace(trim_scale(round(p, 3))::text, '.', ',') || ' ' || p_unit
$$;

-- Ubah stok bahan di cabang + catat mutasi. Mengembalikan stok sesudahnya.
create or replace function app.move_ingredient(p_store uuid, p_branch uuid, p_ingredient uuid, p_delta numeric, p_reason text,
  p_staff text, p_note text default '', p_order uuid default null, p_purchase uuid default null, p_opname uuid default null)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_stock numeric;
  v_cost numeric;
  v_name text;
begin
  update public.ingredient_branches ib set stock = ib.stock + p_delta, updated_at = now()
  where ib.ingredient_id = p_ingredient and ib.branch_id = p_branch and ib.store_id = p_store
  returning ib.stock, ib.avg_cost into v_stock, v_cost;
  if not found then raise exception 'Bahan tidak ditemukan' using errcode = 'P0002'; end if;
  select i.name into v_name from public.ingredients i where i.id = p_ingredient;
  insert into public.ingredient_movements(store_id, branch_id, ingredient_id, ingredient_name, delta, stock_after, unit_cost,
    reason, order_id, purchase_id, opname_id, note, staff_name)
  values (p_store, p_branch, p_ingredient, v_name, p_delta, v_stock, v_cost, p_reason, p_order, p_purchase, p_opname,
    left(coalesce(p_note, ''), 200), coalesce(p_staff, ''));
  return v_stock;
end $$;

-- ================================================================ HPP pesanan
-- Dipanggil setelah pesanan lunas: hitung HPP tiap baris (harga rata-rata cabang saat itu) dan potong bahan.
create or replace function app.apply_order_costs(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  r record;
  v_stock numeric;
  v_staff text;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or o.status <> 'PAID' or o.costs_applied then return; end if;
  v_staff := coalesce(o.cashier_name, '');

  -- Kebutuhan bahan per baris: resep menu + resep tiap add-on yang dipilih.
  create temp table if not exists _need (line_id uuid, ingredient_id uuid, per_unit numeric, need numeric) on commit drop;
  truncate _need;
  insert into _need
  select i.id, rc.ingredient_id, rc.qty, rc.qty * i.qty
  from public.order_items i join public.recipe_items rc on rc.product_id = i.product_id and rc.store_id = o.store_id
  where i.order_id = o.id
  union all
  select i.id, rc.ingredient_id, rc.qty, rc.qty * i.qty
  from public.order_items i
  cross join lateral jsonb_array_elements(i.modifiers) m
  join public.recipe_items rc on rc.store_id = o.store_id
    and rc.option_id = case when (m->>'option_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                            then (m->>'option_id')::uuid end
  where i.order_id = o.id and jsonb_typeof(i.modifiers) = 'array';

  -- HPP baris: resep (qty x harga rata-rata cabang) + harga modal manual bila menu tanpa resep.
  delete from public.order_item_costs where order_id = o.id;
  insert into public.order_item_costs(order_item_id, order_id, store_id, branch_id, unit_cost, cost, has_cost)
  select i.id, o.id, o.store_id, o.branch_id, q.unit_cost, round(q.unit_cost * i.qty)::bigint, q.has_cost
  from public.order_items i
  cross join lateral (
    select coalesce((select sum(n.per_unit * ib.avg_cost) from _need n
                     join public.ingredient_branches ib on ib.ingredient_id = n.ingredient_id and ib.branch_id = o.branch_id
                     where n.line_id = i.id), 0)
           + case when exists (select 1 from public.recipe_items rc where rc.product_id = i.product_id) then 0
                  else coalesce((select pc.cost_price from public.product_costs pc where pc.product_id = i.product_id), 0) end
             as unit_cost,
           exists (select 1 from _need n where n.line_id = i.id)
           or exists (select 1 from public.product_costs pc where pc.product_id = i.product_id) as has_cost
  ) q
  where i.order_id = o.id;

  -- Potong stok bahan cabang (boleh minus; dicatat untuk ditinjau).
  for r in select n.ingredient_id, sum(n.need) as need from _need n group by 1 loop
    v_stock := app.move_ingredient(o.store_id, o.branch_id, r.ingredient_id, -r.need, 'SALE', v_staff, o.number, o.id);
    if v_stock < 0 then
      perform app.add_review(o.store_id, 'STOCK_NEGATIVE', o.id,
        'Stok bahan ' || (select name from public.ingredients where id = r.ingredient_id) || ' menjadi '
          || app.qty_txt(v_stock, (select unit from public.ingredients where id = r.ingredient_id)) || ' setelah pesanan ' || o.number,
        jsonb_build_object('ingredient_id', r.ingredient_id, 'stock', v_stock));
    end if;
  end loop;
  truncate _need;

  update public.orders set costs_applied = true where id = o.id;
end $$;

-- Pesanan lunas dibatalkan: kembalikan bahan sesuai mutasi penjualannya.
create or replace function app.reverse_order_costs(p_order uuid, p_staff text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  r record;
begin
  select * into o from public.orders where id = p_order;
  if not found or not o.costs_applied then return; end if;
  for r in select m.ingredient_id, sum(m.delta) as delta from public.ingredient_movements m
           where m.order_id = o.id and m.reason in ('SALE','VOID') group by 1 having sum(m.delta) <> 0 loop
    perform app.move_ingredient(o.store_id, o.branch_id, r.ingredient_id, -r.delta, 'VOID', p_staff, o.number, o.id);
  end loop;
  update public.orders set costs_applied = false where id = o.id;
end $$;

create or replace function app.orders_reverse_costs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.reverse_order_costs(new.id, coalesce(new.voided_by, (app.current_staff()).name, ''));
  return null;
end $$;
create trigger orders_reverse_costs after update of status on public.orders
  for each row when (old.status = 'PAID' and new.status <> 'PAID') execute function app.orders_reverse_costs();

-- Bayar: setelah lunas, terapkan HPP & potong bahan.
create or replace function public.pay_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
  v_paid_at timestamptz;
  v_res jsonb;
  v_existed boolean;
begin
  perform app.assert_order_branch(nullif(p->>'id', '')::uuid);
  select * into o from public.orders where id = nullif(p->>'id', '')::uuid and store_id = me.store_id;
  v_existed := found;
  v_res := app.pay_order_core(p);
  if v_existed and o.status = 'PAID' and (v_res->>'duplicate')::boolean then
    v_paid_at := app.client_time(p->>'paid_at');
    if abs(extract(epoch from (v_paid_at - o.paid_at))) > 2 then
      perform app.add_review(me.store_id, 'DOUBLE_PAYMENT', o.id,
        'Pesanan ' || o.number || ' dibayar lagi oleh ' || me.name || ' padahal sudah lunas. Periksa apakah uang perlu dikembalikan.',
        jsonb_build_object('total', p->'total', 'payments', p->'payments', 'paid_at', p->'paid_at', 'cashier', me.name));
    end if;
  end if;
  perform app.apply_order_costs((v_res->>'id')::uuid);
  return v_res;
end $$;

-- ================================================================ pembelian (HPP rata-rata tertimbang)
-- p: {branch_id, supplier, note, purchased_on, items: [{ingredient_id, qty (satuan dasar), pack_qty, pack_name, cost (total baris)}]}
create or replace function public.save_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_branch uuid := coalesce(nullif(p->>'branch_id', '')::uuid, app.current_branch_id());
  v_id uuid := gen_random_uuid();
  v_on date := coalesce(nullif(p->>'purchased_on', '')::date, (now() at time zone coalesce((select timezone from public.stores where id = me.store_id), 'Asia/Jakarta'))::date);
  e jsonb;
  ing public.ingredients;
  ib public.ingredient_branches;
  v_qty numeric;
  v_cost bigint;
  v_base numeric;
  v_total bigint := 0;
  n int := 0;
  v_names text[] := '{}';
begin
  if v_branch is null or not (v_branch = any(app.my_branch_ids())) then
    raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Isi minimal satu bahan' using errcode = '22023';
  end if;
  if jsonb_array_length(p->'items') > 200 then raise exception 'Terlalu banyak baris' using errcode = '22023'; end if;
  if v_on > current_date + 1 or v_on < current_date - 400 then raise exception 'Tanggal pembelian tidak valid' using errcode = '22023'; end if;
  if length(coalesce(p->>'supplier', '')) > 60 or length(coalesce(p->>'note', '')) > 200 then
    raise exception 'Teks terlalu panjang' using errcode = '22001';
  end if;

  insert into public.purchases(id, store_id, branch_id, supplier, note, purchased_on, staff_name)
  values (v_id, me.store_id, v_branch, btrim(coalesce(p->>'supplier', '')), btrim(coalesce(p->>'note', '')), v_on, me.name);

  for e in select * from jsonb_array_elements(p->'items') loop
    v_qty := (e->>'qty')::numeric;
    v_cost := coalesce((e->>'cost')::bigint, -1);
    if v_qty is null or v_qty <= 0 or v_qty > 100000000 then raise exception 'Jumlah bahan tidak valid' using errcode = '22023'; end if;
    if v_cost < 0 or v_cost > 10000000000 then raise exception 'Harga beli tidak valid' using errcode = '22023'; end if;
    select * into ing from public.ingredients where id = (e->>'ingredient_id')::uuid and store_id = me.store_id;
    if not found then raise exception 'Bahan tidak ditemukan' using errcode = 'P0002'; end if;
    select * into ib from public.ingredient_branches where ingredient_id = ing.id and branch_id = v_branch for update;
    -- Rata-rata tertimbang dari stok positif yang ada + pembelian ini.
    v_base := greatest(ib.stock, 0);
    update public.ingredient_branches set avg_cost = round((v_base * avg_cost + v_cost) / (v_base + v_qty), 4)
      where ingredient_id = ing.id and branch_id = v_branch;
    perform app.move_ingredient(me.store_id, v_branch, ing.id, v_qty, 'PURCHASE', me.name,
      nullif(btrim(coalesce(p->>'supplier', '')), ''), null, v_id);
    update public.ingredient_movements set unit_cost = round(v_cost / v_qty, 4)
      where id = (select max(id) from public.ingredient_movements where purchase_id = v_id and ingredient_id = ing.id);
    insert into public.purchase_items(purchase_id, store_id, branch_id, ingredient_id, ingredient_name, unit, qty, pack_qty, pack_name, cost, sort_order)
    values (v_id, me.store_id, v_branch, ing.id, ing.name, ing.unit, v_qty, nullif(e->>'pack_qty', '')::numeric,
      left(coalesce(e->>'pack_name', ''), 20), v_cost, n);
    v_total := v_total + v_cost;
    n := n + 1;
    v_names := v_names || ing.name;
  end loop;
  update public.purchases set total = v_total where id = v_id;

  perform app.audit(me.store_id, 'PURCHASE', 'Pembelian ' || app.rp(v_total)
      || coalesce(' dari ' || nullif(btrim(coalesce(p->>'supplier', '')), ''), '') || ': '
      || array_to_string(v_names[1:5], ', ') || case when n > 5 then ' +' || (n - 5) || ' lainnya' else '' end,
    jsonb_build_object('purchase_id', v_id, 'total', v_total), null, v_branch);
  return jsonb_build_object('id', v_id, 'total', v_total, 'items', n);
end $$;

-- Batalkan pembelian salah input: stok dikurangi, harga rata-rata dihitung balik bila stok masih ada.
create or replace function public.void_purchase(p_purchase uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  pu public.purchases;
  it public.purchase_items;
  ib public.ingredient_branches;
  v_rest numeric;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Isi alasan pembatalan' using errcode = '22023'; end if;
  select * into pu from public.purchases where id = p_purchase and store_id = me.store_id
    and branch_id = any(app.my_branch_ids()) for update;
  if not found then raise exception 'Pembelian tidak ditemukan' using errcode = 'P0002'; end if;
  if pu.status = 'VOID' then return jsonb_build_object('id', pu.id, 'status', pu.status); end if;
  for it in select * from public.purchase_items where purchase_id = pu.id order by sort_order loop
    select * into ib from public.ingredient_branches where ingredient_id = it.ingredient_id and branch_id = pu.branch_id for update;
    v_rest := ib.stock - it.qty;
    if ib.stock > 0 and v_rest > 0 then
      update public.ingredient_branches set avg_cost = greatest(0, round((ib.stock * ib.avg_cost - it.cost) / v_rest, 4))
        where ingredient_id = it.ingredient_id and branch_id = pu.branch_id;
    end if;
    perform app.move_ingredient(me.store_id, pu.branch_id, it.ingredient_id, -it.qty, 'PURCHASE_VOID', me.name,
      left(btrim(p_reason), 200), null, pu.id);
  end loop;
  update public.purchases set status = 'VOID', void_reason = left(btrim(p_reason), 200), voided_by = me.name, voided_at = now()
    where id = pu.id returning * into pu;
  perform app.audit(me.store_id, 'PURCHASE', 'Pembelian ' || app.rp(pu.total) || coalesce(' dari ' || nullif(pu.supplier, ''), '')
    || ' dibatalkan: ' || pu.void_reason, jsonb_build_object('purchase_id', pu.id), null, pu.branch_id);
  return jsonb_build_object('id', pu.id, 'status', pu.status);
end $$;

-- ================================================================ buang / koreksi bahan
create or replace function public.adjust_ingredient(p_ingredient uuid, p_mode text, p_qty numeric, p_note text default '',
  p_branch uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_branch uuid := coalesce(p_branch, app.current_branch_id());
  ing public.ingredients;
  ib public.ingredient_branches;
  v_delta numeric;
  v_stock numeric;
begin
  if p_mode not in ('WASTE','ADJUST') then raise exception 'Jenis perubahan stok tidak valid' using errcode = '22023'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 100000000 then raise exception 'Jumlah tidak valid' using errcode = '22023'; end if;
  if p_mode = 'WASTE' and p_qty = 0 then raise exception 'Jumlah harus lebih dari 0' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Catatan terlalu panjang' using errcode = '22001'; end if;
  if v_branch is null or not (v_branch = any(app.my_branch_ids())) then
    raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501';
  end if;
  select * into ing from public.ingredients where id = p_ingredient and store_id = me.store_id;
  if not found then raise exception 'Bahan tidak ditemukan' using errcode = 'P0002'; end if;
  select * into ib from public.ingredient_branches where ingredient_id = ing.id and branch_id = v_branch for update;
  v_delta := case p_mode when 'WASTE' then -p_qty else p_qty - ib.stock end;
  v_stock := ib.stock;
  if v_delta <> 0 then
    v_stock := app.move_ingredient(me.store_id, v_branch, ing.id, v_delta, p_mode, me.name, btrim(coalesce(p_note, '')));
    perform app.audit(me.store_id, 'INGREDIENT',
      case p_mode when 'WASTE' then 'Bahan terbuang ' else 'Koreksi stok bahan ' end || ing.name || ' '
        || case when v_delta > 0 then '+' else '' end || app.qty_txt(v_delta, ing.unit) || ' (stok ' || app.qty_txt(v_stock, ing.unit) || ')'
        || coalesce(' — ' || nullif(btrim(coalesce(p_note, '')), ''), ''),
      jsonb_build_object('ingredient_id', ing.id, 'delta', v_delta, 'value', round(v_delta * ib.avg_cost)), null, v_branch);
  end if;
  return jsonb_build_object('ingredient_id', ing.id, 'branch_id', v_branch, 'stock', v_stock);
end $$;

-- ================================================================ stock opname
-- p: {branch_id, note, items: [{ingredient_id, counted}]}; bahan yang tidak diisi tidak berubah.
create or replace function public.save_opname(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_branch uuid := coalesce(nullif(p->>'branch_id', '')::uuid, app.current_branch_id());
  v_id uuid := gen_random_uuid();
  e jsonb;
  ing public.ingredients;
  ib public.ingredient_branches;
  v_count numeric;
  v_diff numeric;
  v_value bigint;
  n int := 0;
  nd int := 0;
  v_total bigint := 0;
begin
  if v_branch is null or not (v_branch = any(app.my_branch_ids())) then
    raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Isi hasil hitung minimal satu bahan' using errcode = '22023';
  end if;
  if jsonb_array_length(p->'items') > 1000 then raise exception 'Terlalu banyak baris' using errcode = '22023'; end if;
  if length(coalesce(p->>'note', '')) > 200 then raise exception 'Catatan terlalu panjang' using errcode = '22001'; end if;
  insert into public.stock_opnames(id, store_id, branch_id, note, staff_name)
  values (v_id, me.store_id, v_branch, btrim(coalesce(p->>'note', '')), me.name);
  for e in select * from jsonb_array_elements(p->'items') loop
    v_count := (e->>'counted')::numeric;
    if v_count is null or v_count < 0 or v_count > 100000000 then raise exception 'Jumlah hitung tidak valid' using errcode = '22023'; end if;
    select * into ing from public.ingredients where id = (e->>'ingredient_id')::uuid and store_id = me.store_id;
    if not found then raise exception 'Bahan tidak ditemukan' using errcode = 'P0002'; end if;
    select * into ib from public.ingredient_branches where ingredient_id = ing.id and branch_id = v_branch for update;
    v_diff := v_count - ib.stock;
    v_value := round(v_diff * ib.avg_cost)::bigint;
    insert into public.stock_opname_items(opname_id, store_id, branch_id, ingredient_id, ingredient_name, unit, system_qty, counted_qty,
      diff, unit_cost, value_diff)
    values (v_id, me.store_id, v_branch, ing.id, ing.name, ing.unit, ib.stock, v_count, v_diff, ib.avg_cost, v_value);
    if v_diff <> 0 then
      perform app.move_ingredient(me.store_id, v_branch, ing.id, v_diff, 'OPNAME', me.name, btrim(coalesce(p->>'note', '')), null, null, v_id);
      nd := nd + 1;
    end if;
    n := n + 1;
    v_total := v_total + v_value;
  end loop;
  update public.stock_opnames set item_count = n, diff_count = nd, value_diff = v_total where id = v_id;
  perform app.audit(me.store_id, 'OPNAME', 'Stock opname ' || n || ' bahan, ' || nd || ' selisih (nilai '
      || case when v_total < 0 then '-' else '' end || app.rp(abs(v_total)) || ')',
    jsonb_build_object('opname_id', v_id, 'value_diff', v_total), null, v_branch);
  return jsonb_build_object('id', v_id, 'items', n, 'diffs', nd, 'value_diff', v_total);
end $$;

-- ================================================================ resep & harga modal (kantor pusat)
-- Ganti seluruh resep satu menu / satu add-on. p_items: [{ingredient_id, qty}]
create or replace function public.save_recipe(p_product uuid, p_option uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_name text;
  v_before text;
  v_after text;
  e jsonb;
  n int := 0;
begin
  if not app.is_hq() then raise exception 'Hanya kantor pusat yang bisa mengubah resep' using errcode = '42501'; end if;
  if num_nonnulls(p_product, p_option) <> 1 then raise exception 'Pilih menu atau add-on' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then raise exception 'Resep tidak valid' using errcode = '22023'; end if;
  if p_product is not null then
    select name into v_name from public.products where id = p_product and store_id = me.store_id;
  else
    select g.name || ': ' || o.name into v_name from public.modifier_options o join public.modifier_groups g on g.id = o.group_id
      where o.id = p_option and o.store_id = me.store_id;
  end if;
  if v_name is null then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;

  select string_agg(i.name || ' ' || app.qty_txt(r.qty, i.unit), ', ' order by r.sort_order, i.name) into v_before
  from public.recipe_items r join public.ingredients i on i.id = r.ingredient_id
  where (r.product_id = p_product or r.option_id = p_option);

  for e in select * from jsonb_array_elements(p_items) loop
    if not exists (select 1 from public.ingredients i
                   where i.id = case when (e->>'ingredient_id') ~* '^[0-9a-f-]{36}$' then (e->>'ingredient_id')::uuid end
                     and i.store_id = me.store_id) then
      raise exception 'Bahan tidak ditemukan' using errcode = 'P0002';
    end if;
    if (e->>'qty')::numeric is null or (e->>'qty')::numeric <= 0 or (e->>'qty')::numeric > 1000000 then
      raise exception 'Takaran bahan harus lebih dari 0' using errcode = '22023';
    end if;
  end loop;
  delete from public.recipe_items where product_id = p_product or option_id = p_option;
  -- Bahan yang sama ditulis dua kali: takarannya dijumlahkan.
  insert into public.recipe_items(store_id, product_id, option_id, ingredient_id, qty, sort_order)
  select me.store_id, p_product, p_option, (x->>'ingredient_id')::uuid, round(sum((x->>'qty')::numeric), 3), min(ord)::int - 1
  from jsonb_array_elements(p_items) with ordinality as t(x, ord)
  group by (x->>'ingredient_id')::uuid;
  get diagnostics n = row_count;

  select string_agg(i.name || ' ' || app.qty_txt(r.qty, i.unit), ', ' order by r.sort_order, i.name) into v_after
  from public.recipe_items r join public.ingredients i on i.id = r.ingredient_id
  where (r.product_id = p_product or r.option_id = p_option);
  if v_before is distinct from v_after then
    perform app.audit(me.store_id, 'RECIPE', 'Resep ' || v_name || ': ' || coalesce(v_after, 'dihapus'),
      jsonb_build_object('product_id', p_product, 'option_id', p_option, 'before', v_before, 'after', v_after));
  end if;
  return n;
end $$;

-- Harga modal manual (null = hapus).
create or replace function public.set_product_cost(p_product uuid, p_cost bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_name text;
  v_old bigint;
begin
  if not app.is_hq() then raise exception 'Hanya kantor pusat yang bisa mengubah harga modal' using errcode = '42501'; end if;
  if p_cost is not null and (p_cost < 0 or p_cost > 100000000) then raise exception 'Harga modal tidak valid' using errcode = '22023'; end if;
  select name into v_name from public.products where id = p_product and store_id = me.store_id;
  if v_name is null then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
  select cost_price into v_old from public.product_costs where product_id = p_product;
  if p_cost is null then
    delete from public.product_costs where product_id = p_product;
  else
    insert into public.product_costs(product_id, store_id, cost_price) values (p_product, me.store_id, p_cost)
    on conflict (product_id) do update set cost_price = excluded.cost_price, updated_at = now();
  end if;
  if v_old is distinct from p_cost then
    perform app.audit(me.store_id, 'MENU_COST', 'Harga modal ' || v_name || ': '
      || coalesce(app.rp(v_old), '—') || ' → ' || coalesce(app.rp(p_cost), '—'),
      jsonb_build_object('product_id', p_product, 'before', v_old, 'after', p_cost));
  end if;
end $$;

-- ================================================================ laporan: HPP & laba kotor
create or replace function app.sales_report(p_store uuid, p_from date, p_to date, p_branches uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := coalesce((select timezone from public.stores where id = p_store), 'Asia/Jakarta');
  t0 timestamptz := p_from::timestamp at time zone tz;
  t1 timestamptz := (p_to + 1)::timestamp at time zone tz;
  v jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Rentang tanggal tidak valid' using errcode = '22023'; end if;
  if p_to - p_from > 370 then raise exception 'Rentang laporan maksimal 1 tahun' using errcode = '22023'; end if;

  with o as (
    select * from public.orders where store_id = p_store and branch_id = any(p_branches)
      and status = 'PAID' and paid_at >= t0 and paid_at < t1
  ), it as (
    select i.*, coalesce(c.cost, 0) as cost, coalesce(c.has_cost, false) as has_cost
    from public.order_items i join o on o.id = i.order_id
    left join public.order_item_costs c on c.order_item_id = i.id
  ), vo as (
    select * from public.orders x where x.store_id = p_store and x.branch_id = any(p_branches) and x.status = 'VOID'
      and x.voided_at >= t0 and x.voided_at < t1
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'timezone', tz,
    'order_count', (select count(*) from o),
    'item_count', coalesce((select sum(qty) from it), 0),
    'gross_sales', coalesce((select sum(subtotal) from o), 0),
    'discounts', coalesce((select sum(promo_discount + voucher_discount) from o), 0),
    'service_charge', coalesce((select sum(service_charge) from o), 0),
    'tax', coalesce((select sum(tax) from o), 0),
    'net_sales', coalesce((select sum(total) from o), 0),
    -- Laba kotor = penjualan setelah diskon (tanpa pajak & service) - HPP.
    'cogs', coalesce((select sum(cost) from it), 0),
    'gross_profit', coalesce((select sum(subtotal - promo_discount - voucher_discount) from o), 0) - coalesce((select sum(cost) from it), 0),
    'uncosted_qty', coalesce((select sum(qty) from it where not has_cost), 0),
    'uncosted_products', coalesce((select jsonb_agg(distinct product_name) from it where not has_cost), '[]'::jsonb),
    'void_count', (select count(*) from vo),
    'void_total', coalesce((select sum(total) from vo where paid_at is not null), 0),
    'offline_count', (select count(*) from o where offline),
    'daily', (select jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(s.total, 0), 'count', coalesce(s.cnt, 0)) order by d)
              from generate_series(p_from, p_to, interval '1 day') d
              left join (select (paid_at at time zone tz)::date as day, sum(total) as total, count(*) as cnt from o group by 1) s
                on s.day = d::date),
    'hourly', (select jsonb_agg(jsonb_build_object('hour', h, 'total', coalesce(s.total, 0), 'count', coalesce(s.cnt, 0)) order by h)
              from generate_series(0, 23) h
              left join (select extract(hour from paid_at at time zone tz)::int as hr, sum(total) as total, count(*) as cnt from o group by 1) s
                on s.hr = h),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'total', total, 'count', cnt) order by total desc)
              from (select pm.method, sum(pm.amount) as total, count(distinct pm.order_id) as cnt
                    from public.payments pm join o on o.id = pm.order_id group by 1) q), '[]'::jsonb),
    'channels', coalesce((select jsonb_agg(jsonb_build_object('name', channel_name, 'total', total, 'count', cnt) order by total desc)
              from (select channel_name, sum(total) as total, count(*) as cnt from o group by 1) q), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'total', total, 'count', qty) order by total desc)
              from (select coalesce(nullif(category_name, ''), 'Tanpa kategori') as name, sum(line_total) as total, sum(qty) as qty
                    from it group by 1) q), '[]'::jsonb),
    'cashiers', coalesce((select jsonb_agg(jsonb_build_object('name', cashier_name, 'total', total, 'count', cnt) order by total desc)
              from (select cashier_name, sum(total) as total, count(*) as cnt from o group by 1) q), '[]'::jsonb),
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'total', coalesce(q.total, 0), 'count', coalesce(q.cnt, 0),
                     'cogs', coalesce(c.cogs, 0), 'gross_profit', coalesce(q.rev, 0) - coalesce(c.cogs, 0))
                   order by coalesce(q.total, 0) desc, b.sort_order)
              from public.branches b
              left join (select branch_id, sum(total) as total, count(*) as cnt, sum(subtotal - promo_discount - voucher_discount) as rev
                         from o group by 1) q on q.branch_id = b.id
              left join (select o.branch_id, sum(it.cost) as cogs from it join o on o.id = it.order_id group by 1) c on c.branch_id = b.id
              where b.id = any(p_branches) and (b.is_active or q.cnt > 0)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'total', total, 'cost', cost,
                     'profit', total - discount - cost, 'has_cost', has_cost, 'uncosted_qty', uncosted_qty) order by total desc, qty desc)
              from (select product_name as name, sum(qty) as qty, sum(line_total) as total, sum(discount) as discount,
                           sum(cost) as cost, bool_or(has_cost) as has_cost,
                           coalesce(sum(qty) filter (where not has_cost), 0) as uncosted_qty from it
                    group by 1 order by sum(line_total) desc, sum(qty) desc limit 100) q), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- Label kolom bahan di log aktivitas.
create or replace function app.field_labels(keys text[]) returns text
language sql immutable set search_path = '' as $$
  select string_agg(distinct l, ', ') from (
    select case k
      when 'name' then 'nama' when 'description' then 'deskripsi' when 'price' then 'harga' when 'sku' then 'kode'
      when 'badge' then 'label' when 'image_url' then 'foto' when 'category_id' then 'kategori' when 'is_active' then 'status aktif'
      when 'track_stock' then 'lacak stok' when 'low_stock_threshold' then 'batas stok menipis' when 'color' then 'warna'
      when 'markup_percent' then 'markup' when 'round_to' then 'pembulatan' when 'min_select' then 'minimal pilih'
      when 'max_select' then 'maksimal pilih' when 'type' then 'jenis' when 'scope' then 'berlaku untuk' when 'value' then 'nilai'
      when 'special_price' then 'harga spesial' when 'min_purchase' then 'minimal belanja' when 'max_discount' then 'maksimal potongan'
      when 'start_date' then 'tanggal' when 'end_date' then 'tanggal' when 'days_mask' then 'hari' when 'start_minute' then 'jam'
      when 'end_minute' then 'jam' when 'channel_ids' then 'channel' when 'target_ids' then 'target'
      when 'buy_product_id' then 'menu dibeli' when 'buy_qty' then 'jumlah beli' when 'get_product_id' then 'menu gratis'
      when 'get_qty' then 'jumlah gratis' when 'code' then 'kode' when 'quota' then 'kuota' when 'stackable' then 'gabung promo'
      when 'address' then 'alamat' when 'phone' then 'telepon'
      when 'unit' then 'satuan' when 'pack_name' then 'kemasan' when 'pack_size' then 'isi kemasan' when 'low_stock' then 'batas stok menipis'
      when 'receiptHeader' then 'teks atas struk' when 'receiptFooter' then 'teks bawah struk' when 'paperWidthMm' then 'lebar kertas'
      when 'autoPrintReceipt' then 'cetak otomatis' when 'receiptCopies' then 'salinan struk' when 'printKitchenOnSave' then 'cetak tiket dapur'
      when 'serviceEnabled' then 'service charge' when 'servicePercent' then 'service charge' when 'taxEnabled' then 'pajak'
      when 'taxPercent' then 'pajak' when 'taxName' then 'pajak' when 'requireShift' then 'wajib shift'
      when 'requireCustomerInfo' then 'wajib nama pemesan' when 'defaultChannelId' then 'channel utama'
      when 'kitchenDisplayEnabled' then 'layar dapur' when 'logoUrl' then 'logo' when 'qrisImageUrl' then 'gambar QRIS'
      else replace(k, '_', ' ') end as l
    from unnest(keys) k
  ) q
$$;

-- ================================================================ RLS
alter table public.ingredients enable row level security;
grant select, insert, update on public.ingredients to authenticated;
create policy ingredients_select on public.ingredients for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')));
create policy ingredients_insert on public.ingredients for insert to authenticated
  with check (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()));
create policy ingredients_update on public.ingredients for update to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()))
  with check (store_id = (select app.current_store_id()));

do $$
declare t text;
begin
  -- Data per cabang: Admin cabang yang boleh diakses.
  foreach t in array array['ingredient_branches','ingredient_movements','purchases','purchase_items',
                           'stock_opnames','stock_opname_items','order_item_costs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN'))
             and branch_id = any((select app.my_branch_ids())::uuid[]))$p$, t);
  end loop;
  -- Data pusat: semua Admin toko boleh membaca.
  foreach t in array array['recipe_items','product_costs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')))$p$, t);
  end loop;
end $$;

-- ================================================================ log aktivitas
create trigger ingredients_audit after insert or update on public.ingredients
  for each row execute function app.audit_generic('INGREDIENT', 'Bahan', 'name');

-- ================================================================ data awal toko lama
-- Baris stok bahan untuk cabang yang sudah ada dibuat oleh trigger saat bahan ditambahkan.
update public.product_branches pb set portions = app.portions_for(pb.product_id, pb.branch_id)
where exists (select 1 from public.recipe_items r where r.product_id = pb.product_id);

-- ================================================================ hak eksekusi
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function app.role_level(text), app.current_staff(), app.current_store_id(), app.has_role(text),
  app.require_staff(text), app.my_branch_ids(), app.is_hq(), app.visible_branch_ids(), app.current_branch_id(),
  app.session_branch_id(), app.jwt_session_id()
  to authenticated, service_role;

revoke all on function public.save_purchase(jsonb), public.void_purchase(uuid, text),
  public.adjust_ingredient(uuid, text, numeric, text, uuid), public.save_opname(jsonb),
  public.save_recipe(uuid, uuid, jsonb), public.set_product_cost(uuid, bigint), public.pay_order(jsonb) from public, anon;
grant execute on function public.save_purchase(jsonb), public.void_purchase(uuid, text),
  public.adjust_ingredient(uuid, text, numeric, text, uuid), public.save_opname(jsonb),
  public.save_recipe(uuid, uuid, jsonb), public.set_product_cost(uuid, bigint), public.pay_order(jsonb) to authenticated;
