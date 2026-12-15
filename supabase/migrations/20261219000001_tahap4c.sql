-- Tahap 4C: multi-cabang.
-- Satu menu pusat; tiap cabang punya harga sendiri (opsional), bisa menyembunyikan menu, dan stok sendiri.
-- Perangkat milik satu cabang. Staf ditugaskan ke cabang (atau semua cabang).
-- Cabang sesi = cabang perangkat tempat staf masuk dengan PIN (staff_sessions, berdasarkan session_id di JWT).

-- ================================================================ cabang
create table public.branches (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 40),
  address    text not null default '' check (length(address) <= 200),
  phone      text not null default '' check (length(phone) <= 60),
  is_active  boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create unique index branches_store_name_idx on public.branches(store_id, lower(btrim(name)));
create index branches_store_idx on public.branches(store_id, sort_order);

-- Toko lama: satu cabang "Utama" dengan alamat toko.
insert into public.branches(store_id, name, address, phone)
select st.id, 'Utama', st.address, st.phone from public.stores st;

-- Cabang pertama/utama toko (aktif, urutan teratas).
create or replace function app.main_branch(p_store uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select b.id from public.branches b where b.store_id = p_store
  order by b.is_active desc, b.sort_order, b.created_at limit 1
$$;

-- Toko baru otomatis punya cabang "Utama".
create or replace function app.stores_default_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.branches(store_id, name, address, phone) values (new.id, 'Utama', new.address, new.phone);
  return null;
end $$;
create trigger stores_default_branch after insert on public.stores
  for each row execute function app.stores_default_branch();

-- ================================================================ staf per cabang
alter table public.staff add column all_branches boolean not null default false;
update public.staff set all_branches = true where role in ('OWNER','ADMIN');

create table public.staff_branches (
  staff_id  uuid not null references public.staff(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  store_id  uuid not null references public.stores(id) on delete cascade,
  primary key (staff_id, branch_id)
);
create index staff_branches_branch_idx on public.staff_branches(branch_id);

insert into public.staff_branches(staff_id, branch_id, store_id)
select s.id, app.main_branch(s.store_id), s.store_id from public.staff s where s.role <> 'OWNER';

-- Staf baru (Kasir/Dapur/Admin cabang) otomatis ditugaskan ke cabang utama; server lalu mengatur penugasan yang dipilih.
create or replace function app.staff_default_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role <> 'OWNER' and not new.all_branches then
    insert into public.staff_branches(staff_id, branch_id, store_id)
    select new.id, app.main_branch(new.store_id), new.store_id where app.main_branch(new.store_id) is not null
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger staff_default_branch after insert on public.staff
  for each row execute function app.staff_default_branch();

-- ================================================================ perangkat per cabang
alter table public.devices add column branch_id uuid references public.branches(id) on delete restrict;
update public.devices d set branch_id = app.main_branch(d.store_id);
alter table public.devices alter column branch_id set not null;
create index devices_branch_idx on public.devices(branch_id);

create or replace function app.devices_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.branch_id is null then new.branch_id := app.main_branch(new.store_id); end if;
  if not exists (select 1 from public.branches b where b.id = new.branch_id and b.store_id = new.store_id) then
    raise exception 'Cabang tidak ditemukan' using errcode = 'P0002';
  end if;
  return new;
end $$;
create trigger devices_branch before insert or update of branch_id on public.devices
  for each row execute function app.devices_branch();

-- ================================================================ sesi staf -> perangkat
-- Diisi server saat staf masuk dengan PIN. Tanpa policy (hanya server & fungsi internal).
create table public.staff_sessions (
  session_id uuid primary key,
  staff_id   uuid not null references public.staff(id) on delete cascade,
  device_id  uuid not null references public.devices(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index staff_sessions_staff_idx on public.staff_sessions(staff_id);

-- ================================================================ fungsi bantu cabang
create or replace function app.jwt_session_id() returns uuid
language sql stable set search_path = '' as $$
  select case when coalesce(auth.jwt() ->> 'session_id', '') ~ '^[0-9a-fA-F-]{36}$' then (auth.jwt() ->> 'session_id')::uuid end
$$;

-- Cabang yang boleh diakses staf yang sedang login (Owner & staf "semua cabang": seluruh cabang toko).
create or replace function app.my_branch_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when s.role = 'OWNER' or s.all_branches
                then array(select b.id from public.branches b where b.store_id = s.store_id)
                else array(select sb.branch_id from public.staff_branches sb where sb.staff_id = s.id) end
    from public.staff s where s.auth_user_id = auth.uid() and s.is_active limit 1), '{}')
$$;

-- Kantor pusat: Owner atau Admin semua cabang. Hanya mereka yang mengubah menu pusat, promo, dan pengaturan toko.
create or replace function app.is_hq() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.role = 'OWNER' or (s.role = 'ADMIN' and s.all_branches)
                   from public.staff s where s.auth_user_id = auth.uid() and s.is_active limit 1), false)
$$;

-- Cabang perangkat tempat sesi ini masuk dengan PIN; null bila sesi tidak terikat perangkat atau staf tidak punya akses.
create or replace function app.session_branch_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select d.branch_id from public.staff_sessions ss
  join public.staff s on s.id = ss.staff_id and s.auth_user_id = auth.uid() and s.is_active
  join public.devices d on d.id = ss.device_id and d.revoked_at is null
  where ss.session_id = app.jwt_session_id() and d.branch_id = any(app.my_branch_ids())
$$;

create or replace function app.session_device_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select ss.device_id from public.staff_sessions ss
  join public.staff s on s.id = ss.staff_id and s.auth_user_id = auth.uid()
  where ss.session_id = app.jwt_session_id()
$$;

-- Cabang kerja sesi ini. Sesi lama/tanpa perangkat: cabang aktif pertama yang boleh diakses.
create or replace function app.current_branch_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  if exists (select 1 from public.staff_sessions ss where ss.session_id = app.jwt_session_id()) then
    return app.session_branch_id();
  end if;
  select b.id into v from public.branches b where b.id = any(app.my_branch_ids())
  order by b.is_active desc, b.sort_order, b.created_at limit 1;
  return v;
end $$;

-- Data operasional yang terlihat: Admin+ semua cabangnya, Kasir/Dapur hanya cabang tempat ia masuk.
create or replace function app.visible_branch_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when app.has_role('ADMIN') then app.my_branch_ids()
              else coalesce(array_remove(array[app.current_branch_id()], null), '{}') end
$$;

-- Cabang untuk filter laporan: null = semua cabang yang boleh diakses.
create or replace function app.branch_scope(p_branch uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_branch is null then return app.my_branch_ids(); end if;
  if not (p_branch = any(app.my_branch_ids())) then
    raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501';
  end if;
  return array[p_branch];
end $$;

-- Cabang untuk data baru (pesanan, shift): sesi > perangkat di payload (bila boleh diakses) > cabang kerja.
create or replace function app.pick_branch(p_store uuid, p_device uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  v := app.session_branch_id();
  if v is not null then return v; end if;
  select d.branch_id into v from public.devices d where d.id = p_device and d.store_id = p_store;
  if (app.current_staff()).id is null then
    return coalesce(v, app.main_branch(p_store));  -- data dari server/seed
  end if;
  if v is not null and v = any(app.my_branch_ids()) then return v; end if;
  v := app.current_branch_id();
  if v is null then raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501'; end if;
  return v;
end $$;

-- ================================================================ menu per cabang
create table public.product_branches (
  product_id   uuid not null references public.products(id) on delete cascade,
  branch_id    uuid not null references public.branches(id) on delete cascade,
  store_id     uuid not null references public.stores(id) on delete cascade,
  price        bigint check (price is null or price >= 0),   -- null = ikut harga pusat
  is_available boolean not null default true,                -- false = disembunyikan di cabang ini
  stock        int not null default 0,
  sold_out     boolean not null default false,
  updated_at   timestamptz not null default now(),
  primary key (product_id, branch_id)
);
create index product_branches_branch_idx on public.product_branches(branch_id);
create index product_branches_store_idx on public.product_branches(store_id);

insert into public.product_branches(product_id, branch_id, store_id, stock, sold_out)
select p.id, b.id, p.store_id, case when b.id = app.main_branch(p.store_id) then p.stock else 0 end,
       case when b.id = app.main_branch(p.store_id) then p.sold_out else false end
from public.products p join public.branches b on b.store_id = p.store_id;

-- Stok & status habis kini per cabang.
alter table public.products drop column stock, drop column sold_out;

create or replace function app.products_branch_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.product_branches(product_id, branch_id, store_id)
  select new.id, b.id, new.store_id from public.branches b where b.store_id = new.store_id
  on conflict do nothing;
  return null;
end $$;
create trigger products_branch_rows after insert on public.products
  for each row execute function app.products_branch_rows();

create or replace function app.branches_product_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.product_branches(product_id, branch_id, store_id)
  select p.id, new.id, new.store_id from public.products p where p.store_id = new.store_id
  on conflict do nothing;
  return null;
end $$;
create trigger branches_product_rows after insert on public.branches
  for each row execute function app.branches_product_rows();

-- ================================================================ promo & voucher per cabang ({} = semua cabang)
alter table public.promos add column branch_ids uuid[] not null default '{}';
alter table public.vouchers add column branch_ids uuid[] not null default '{}';

-- ================================================================ cabang di data transaksi
alter table public.orders add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.shifts add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.order_items add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.order_discounts add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.payments add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.kitchen_tickets add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.stock_movements add column branch_id uuid references public.branches(id) on delete restrict;
alter table public.review_items add column branch_id uuid references public.branches(id) on delete set null;
alter table public.audit_log add column branch_id uuid references public.branches(id) on delete set null;

update public.orders set branch_id = app.main_branch(store_id);
update public.shifts set branch_id = app.main_branch(store_id);
update public.order_items set branch_id = app.main_branch(store_id);
update public.order_discounts set branch_id = app.main_branch(store_id);
update public.payments set branch_id = app.main_branch(store_id);
update public.kitchen_tickets set branch_id = app.main_branch(store_id);
update public.stock_movements set branch_id = app.main_branch(store_id);
update public.review_items set branch_id = app.main_branch(store_id);

alter table public.orders alter column branch_id set not null;
alter table public.shifts alter column branch_id set not null;
alter table public.order_items alter column branch_id set not null;
alter table public.order_discounts alter column branch_id set not null;
alter table public.payments alter column branch_id set not null;
alter table public.kitchen_tickets alter column branch_id set not null;
alter table public.stock_movements alter column branch_id set not null;

create index orders_branch_status_idx on public.orders(branch_id, status);
create index orders_branch_paid_idx on public.orders(branch_id, paid_at desc);
create index shifts_branch_idx on public.shifts(branch_id, opened_at desc);
create index order_items_branch_idx on public.order_items(branch_id);
create index payments_branch_idx on public.payments(branch_id, created_at);
create index kitchen_tickets_branch_idx on public.kitchen_tickets(branch_id, status, created_at);
create index stock_movements_branch_idx on public.stock_movements(branch_id, created_at desc);
create index review_items_branch_idx on public.review_items(branch_id) where resolved_at is null;

-- Cabang diisi otomatis saat baris dibuat.
create or replace function app.set_branch_from_device() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.branch_id is null then new.branch_id := app.pick_branch(new.store_id, new.device_id); end if;
  return new;
end $$;
create trigger orders_branch before insert on public.orders for each row execute function app.set_branch_from_device();
create trigger shifts_branch before insert on public.shifts for each row execute function app.set_branch_from_device();

create or replace function app.set_branch_from_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.branch_id is null then
    new.branch_id := coalesce((select o.branch_id from public.orders o where o.id = new.order_id),
                              app.current_branch_id(), app.main_branch(new.store_id));
  end if;
  return new;
end $$;
create trigger order_items_branch before insert on public.order_items for each row execute function app.set_branch_from_order();
create trigger order_discounts_branch before insert on public.order_discounts for each row execute function app.set_branch_from_order();
create trigger payments_branch before insert on public.payments for each row execute function app.set_branch_from_order();
create trigger kitchen_tickets_branch before insert on public.kitchen_tickets for each row execute function app.set_branch_from_order();
create trigger stock_movements_branch before insert on public.stock_movements for each row execute function app.set_branch_from_order();

create or replace function app.review_items_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.branch_id is null then
    new.branch_id := coalesce((select o.branch_id from public.orders o where o.id = new.order_id), app.session_branch_id());
  end if;
  return new;
end $$;
create trigger review_items_branch before insert on public.review_items for each row execute function app.review_items_branch();

-- Log: cabang tempat aksi dilakukan (perangkat), atau cabang sesi.
create or replace function app.audit_log_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.branch_id is null then
    new.branch_id := coalesce((select d.branch_id from public.devices d where d.id = new.device_id), app.session_branch_id());
  end if;
  if new.device_id is null then new.device_id := app.session_device_id(); end if;
  return new;
end $$;
create trigger audit_log_branch before insert on public.audit_log for each row execute function app.audit_log_branch();

-- ================================================================ hak akses (RLS)
-- Cabang: dibaca semua staf toko; diubah hanya Owner.
alter table public.branches enable row level security;
grant select, insert, update (name, address, phone, is_active, sort_order) on public.branches to authenticated;
create policy branches_select on public.branches for select to authenticated
  using (store_id = (select app.current_store_id()));
create policy branches_insert on public.branches for insert to authenticated
  with check (store_id = (select app.current_store_id()) and (select app.has_role('OWNER')));
create policy branches_update on public.branches for update to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('OWNER')))
  with check (store_id = (select app.current_store_id()));

alter table public.staff_branches enable row level security;
grant select on public.staff_branches to authenticated;
create policy staff_branches_select on public.staff_branches for select to authenticated
  using (store_id = (select app.current_store_id()));
grant select (all_branches) on public.staff to authenticated;

alter table public.staff_sessions enable row level security;
revoke all on public.staff_sessions from anon, authenticated;

alter table public.product_branches enable row level security;
grant select on public.product_branches to authenticated;
create policy product_branches_select on public.product_branches for select to authenticated
  using (store_id = (select app.current_store_id()) and branch_id = any((select app.visible_branch_ids())::uuid[]));

-- Menu pusat, promo, voucher, katalog: diubah hanya kantor pusat.
do $$
declare t text;
begin
  foreach t in array array['categories','products','channels','product_channel_prices','modifier_groups',
                           'modifier_options','product_modifier_groups','promos','vouchers'] loop
    execute format('drop policy %1$s_insert on public.%1$I', t);
    execute format('drop policy %1$s_update on public.%1$I', t);
    execute format('drop policy %1$s_delete on public.%1$I', t);
    execute format($p$create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$I for update to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()))
      with check (store_id = (select app.current_store_id()))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()))$p$, t);
  end loop;
end $$;

drop policy stores_update on public.stores;
create policy stores_update on public.stores for update to authenticated
  using (id = (select app.current_store_id()) and (select app.has_role('ADMIN')) and (select app.is_hq()))
  with check (id = (select app.current_store_id()));

-- Data transaksi: hanya cabang yang terlihat.
do $$
declare t text;
begin
  foreach t in array array['orders','order_items','order_discounts','payments','shifts'] loop
    execute format('drop policy %1$s_select on public.%1$I', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('CASHIER'))
             and branch_id = any((select app.visible_branch_ids())::uuid[]))$p$, t);
  end loop;
end $$;

drop policy kitchen_tickets_select on public.kitchen_tickets;
create policy kitchen_tickets_select on public.kitchen_tickets for select to authenticated
  using (store_id = (select app.current_store_id()) and branch_id = any((select app.visible_branch_ids())::uuid[]));

drop policy stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN'))
         and branch_id = any((select app.my_branch_ids())::uuid[]));

drop policy review_items_select on public.review_items;
create policy review_items_select on public.review_items for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN'))
         and (branch_id = any((select app.my_branch_ids())::uuid[]) or (branch_id is null and (select app.is_hq()))));

-- Realtime: menu habis & stok per cabang.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.product_branches;
  end if;
end $$;

-- ================================================================ harga
-- Harga satuan: harga khusus channel > markup channel dari harga cabang > harga cabang (atau pusat).
drop function app.catalog_price(uuid, uuid);
create or replace function app.catalog_price(p_product uuid, p_channel uuid, p_branch uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select cp.price from public.product_channel_prices cp where cp.product_id = p_product and cp.channel_id = p_channel),
    (select case
       when c.id is null or c.markup_percent <= 0 or x.base = 0 then x.base
       else (select case when c.round_to <= 1 or raised % c.round_to = 0 then raised
                         else raised + (c.round_to - raised % c.round_to) end
             from (select x.base + round(x.base * c.markup_percent / 100.0)::bigint as raised) r)
     end
     from (select coalesce(pb.price, pr.price) as base from public.products pr
           left join public.product_branches pb on pb.product_id = pr.id and pb.branch_id = p_branch
           where pr.id = p_product) x
     left join public.channels c on c.id = p_channel))
$$;

-- ================================================================ bayar (stok per cabang)
create or replace function app.pay_order_core(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  v_id uuid := (p->>'id')::uuid;
  o public.orders;
  was_void boolean := false;
  v_now timestamptz := app.client_time(p->>'paid_at');
  v_channel uuid;
  v_voucher public.vouchers;
  v_total bigint := (p->>'total')::bigint;
  v_tendered bigint;
  v_change bigint;
  pay record;
  r record;
  v_stock int;
  v_name text;
  mismatch jsonb := '[]'::jsonb;
begin
  perform app.validate_order(p, true);
  select c.id into v_channel from public.channels c where c.id = nullif(p->>'channel_id', '')::uuid and c.store_id = me.store_id;
  if nullif(p->>'voucher_id', '') is not null and coalesce((p->>'voucher_discount')::bigint, 0) > 0 then
    select * into v_voucher from public.vouchers v where v.id = (p->>'voucher_id')::uuid and v.store_id = me.store_id;
  end if;
  select coalesce(sum((x->>'amount')::bigint), 0) into v_tendered from jsonb_array_elements(p->'payments') x;
  v_change := v_tendered - v_total;

  select * into o from public.orders where id = v_id for update;
  if found then
    if o.store_id <> me.store_id then raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002'; end if;
    if o.status = 'PAID' then
      return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'receipt_token', o.receipt_token, 'duplicate', true);
    end if;
    was_void := o.status = 'VOID';
  end if;

  insert into public.orders as t (id, store_id, device_id, number, status, channel_id, channel_name, customer_name, table_no, note,
      subtotal, promo_discount, voucher_id, voucher_code, voucher_discount, service_charge, tax, total, paid_amount, change_amount,
      created_at, updated_at, paid_at, cashier_id, cashier_name, shift_id, offline, receipt_token, receipt_expires_at)
  values (v_id, me.store_id, app.valid_device(me.store_id, p->>'device_id'),
      case when o.id is null then app.unique_number(me.store_id, p->>'number', v_id) else o.number end,
      'PAID', v_channel, app.text_in(p, 'channel_name', 40), app.text_in(p, 'customer_name', 40), app.text_in(p, 'table_no', 10),
      app.text_in(p, 'note', 300), (p->>'subtotal')::bigint, coalesce((p->>'promo_discount')::bigint, 0),
      v_voucher.id, v_voucher.code, case when v_voucher.id is null then 0 else coalesce((p->>'voucher_discount')::bigint, 0) end,
      coalesce((p->>'service_charge')::bigint, 0), coalesce((p->>'tax')::bigint, 0), v_total, v_tendered, v_change,
      coalesce(o.created_at, app.client_time(p->>'created_at')), now(), v_now, me.id, me.name,
      (select s.id from public.shifts s where s.id = nullif(p->>'shift_id', '')::uuid and s.store_id = me.store_id),
      coalesce((p->>'offline')::boolean, false), app.new_token(), v_now + interval '7 days')
  on conflict (id) do update set
      status = 'PAID', channel_id = excluded.channel_id, channel_name = excluded.channel_name,
      customer_name = excluded.customer_name, table_no = excluded.table_no, note = excluded.note,
      subtotal = excluded.subtotal, promo_discount = excluded.promo_discount, voucher_id = excluded.voucher_id,
      voucher_code = excluded.voucher_code, voucher_discount = excluded.voucher_discount,
      service_charge = excluded.service_charge, tax = excluded.tax, total = excluded.total,
      paid_amount = excluded.paid_amount, change_amount = excluded.change_amount, updated_at = now(),
      paid_at = excluded.paid_at, cashier_id = excluded.cashier_id, cashier_name = excluded.cashier_name,
      shift_id = coalesce(excluded.shift_id, t.shift_id), offline = excluded.offline,
      receipt_token = excluded.receipt_token, receipt_expires_at = excluded.receipt_expires_at
  returning * into o;

  if was_void then
    perform app.add_review(me.store_id, 'PAID_AFTER_VOID', o.id,
      'Pesanan ' || o.number || ' dibayar padahal sudah dibatalkan. Periksa apakah perlu dibatalkan lagi.');
  end if;

  if nullif(p->>'voucher_id', '') is not null and v_voucher.id is null and coalesce((p->>'voucher_discount')::bigint, 0) > 0 then
    perform app.add_review(me.store_id, 'VOUCHER_INACTIVE', o.id, 'Voucher pada pesanan ' || o.number || ' tidak ditemukan');
  end if;

  perform app.write_items(o.id, me.store_id, p->'items', true);

  delete from public.order_discounts where order_id = o.id;
  insert into public.order_discounts(order_id, store_id, source, ref_id, name, amount)
  select o.id, me.store_id, d->>'source', nullif(d->>'ref_id', '')::uuid, left(coalesce(d->>'name', '-'), 80), (d->>'amount')::bigint
  from jsonb_array_elements(coalesce(p->'discounts', '[]'::jsonb)) d where (d->>'amount')::bigint > 0;

  delete from public.payments where order_id = o.id;
  for pay in
    select x->>'method' as method, (x->>'amount')::bigint as amount, left(btrim(coalesce(x->>'reference', '')), 60) as reference
    from jsonb_array_elements(p->'payments') with ordinality as t(x, ord)
    order by case when x->>'method' = 'CASH' then 0 else 1 end, ord
  loop
    declare reduce bigint := least(v_change, pay.amount);
    begin
      v_change := v_change - reduce;
      if pay.amount - reduce > 0 then
        insert into public.payments(order_id, store_id, method, amount, reference, created_at)
        values (o.id, me.store_id, pay.method, pay.amount - reduce, pay.reference, v_now);
      end if;
    end;
  end loop;

  -- Stok cabang pesanan: transaksi tetap diterima walau stok minus, lalu dicatat untuk ditinjau.
  for r in
    select (x->>'product_id')::uuid as product_id, sum((x->>'qty')::int)::int as qty
    from jsonb_array_elements(p->'items') x where nullif(x->>'product_id', '') is not null group by 1
  loop
    update public.product_branches pb set stock = pb.stock - r.qty, updated_at = now()
      from public.products pr
      where pb.product_id = r.product_id and pb.branch_id = o.branch_id
        and pr.id = pb.product_id and pr.store_id = me.store_id and pr.track_stock
      returning pb.stock, pr.name into v_stock, v_name;
    if found then
      insert into public.stock_movements(store_id, branch_id, product_id, product_name, delta, stock_after, reason, note, order_id, staff_name, created_at)
      values (me.store_id, o.branch_id, r.product_id, v_name, -r.qty, v_stock, 'SALE', o.number, o.id, me.name, v_now);
      if v_stock < 0 then
        perform app.add_review(me.store_id, 'STOCK_NEGATIVE', o.id,
          'Stok ' || v_name || ' menjadi ' || v_stock || ' setelah pesanan ' || o.number,
          jsonb_build_object('product_id', r.product_id, 'stock', v_stock));
      end if;
    end if;
  end loop;

  if v_voucher.id is not null then
    update public.vouchers set used_count = used_count + 1 where id = v_voucher.id returning * into v_voucher;
    if v_voucher.quota is not null and v_voucher.used_count > v_voucher.quota then
      perform app.add_review(me.store_id, 'VOUCHER_QUOTA', o.id,
        'Voucher ' || v_voucher.code || ' melewati kuota (' || v_voucher.used_count || '/' || v_voucher.quota || ')');
    elsif not v_voucher.is_active then
      perform app.add_review(me.store_id, 'VOUCHER_INACTIVE', o.id, 'Voucher ' || v_voucher.code || ' dipakai saat tidak aktif');
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('name', x->>'product_name', 'price', (x->>'unit_price')::bigint, 'catalog', cp)), '[]'::jsonb)
    into mismatch
  from jsonb_array_elements(p->'items') x
  cross join lateral (select app.catalog_price((x->>'product_id')::uuid, v_channel, o.branch_id) as cp) c
  where nullif(x->>'product_id', '') is not null and c.cp is not null and c.cp <> (x->>'unit_price')::bigint;
  if jsonb_array_length(mismatch) > 0 then
    perform app.add_review(me.store_id, 'PRICE_MISMATCH', o.id, 'Harga di pesanan ' || o.number || ' berbeda dari katalog', jsonb_build_object('items', mismatch));
  end if;

  perform app.insert_ticket(o, p->'kitchen', me.name);
  return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'receipt_token', o.receipt_token, 'duplicate', false);
end $$;
revoke all on function app.pay_order_core(jsonb) from public, anon, authenticated;

-- Pesanan cabang lain tidak bisa diubah/dibayar.
create or replace function app.assert_order_branch(p_order uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select o.branch_id into v from public.orders o where o.id = p_order;
  if found and not (v = any(app.my_branch_ids())) then
    raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002';
  end if;
end $$;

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
  return v_res;
end $$;

create or replace function public.save_open_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
begin
  perform app.assert_order_branch(nullif(p->>'id', '')::uuid);
  select * into o from public.orders where id = nullif(p->>'id', '')::uuid and store_id = me.store_id;
  if found and o.status <> 'OPEN' and coalesce((p->>'offline')::boolean, false) then
    perform app.add_review(me.store_id, 'OPEN_ORDER_CONFLICT', o.id,
      'Perubahan offline untuk pesanan ' || o.number || ' tidak diterapkan karena pesanan sudah '
        || case o.status when 'PAID' then 'lunas' else 'dibatalkan' end || '.',
      jsonb_build_object('items', p->'items', 'kitchen', p->'kitchen', 'cashier', me.name));
    return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'conflict', true);
  end if;
  return app.save_open_order_core(p);
end $$;

create or replace function public.cancel_open_order(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Isi alasan pembatalan' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_order and store_id = me.store_id
    and branch_id = any(app.my_branch_ids()) for update;
  if not found then raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002'; end if;
  if o.status = 'VOID' then return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status); end if;
  if o.status = 'PAID' then
    raise exception 'Pesanan % sudah lunas. Pembatalan pesanan lunas hanya oleh Admin.', o.number using errcode = '55000';
  end if;
  update public.orders set status = 'VOID', void_reason = left(btrim(p_reason), 200), voided_at = now(),
    voided_by = me.name, updated_at = now()
  where id = o.id returning * into o;
  update public.kitchen_tickets set status = 'CANCELLED', updated_at = now()
    where order_id = o.id and status in ('NEW','COOKING','READY');
  return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status);
end $$;

create or replace function public.void_order(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  o public.orders;
  r record;
  v_stock int;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Isi alasan pembatalan' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_order and store_id = me.store_id
    and branch_id = any(app.my_branch_ids()) for update;
  if not found then raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002'; end if;
  if o.status = 'VOID' then return jsonb_build_object('id', o.id, 'status', o.status); end if;
  if o.status = 'PAID' then
    for r in select i.product_id, sum(i.qty)::int as qty from public.order_items i where i.order_id = o.id and i.product_id is not null group by 1 loop
      update public.product_branches pb set stock = pb.stock + r.qty, updated_at = now()
        from public.products pr
        where pb.product_id = r.product_id and pb.branch_id = o.branch_id and pr.id = pb.product_id
          and pr.store_id = me.store_id and pr.track_stock
        returning pb.stock into v_stock;
      if found then
        insert into public.stock_movements(store_id, branch_id, product_id, product_name, delta, stock_after, reason, note, order_id, staff_name)
        select me.store_id, o.branch_id, r.product_id, pr.name, r.qty, v_stock, 'VOID', o.number, o.id, me.name
        from public.products pr where pr.id = r.product_id;
      end if;
    end loop;
    if o.voucher_id is not null then
      update public.vouchers set used_count = greatest(0, used_count - 1) where id = o.voucher_id;
    end if;
  end if;
  update public.orders set status = 'VOID', void_reason = left(btrim(p_reason), 200), voided_at = now(), voided_by = me.name, updated_at = now()
    where id = o.id returning * into o;
  update public.kitchen_tickets set status = 'CANCELLED', updated_at = now()
    where order_id = o.id and status in ('NEW','COOKING','READY');
  return jsonb_build_object('id', o.id, 'status', o.status);
end $$;

-- ================================================================ shift (cabang perangkat)
create or replace function public.shift_summary(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  s public.shifts;
  v jsonb;
begin
  select * into s from public.shifts where id = p_shift and store_id = me.store_id and branch_id = any(app.my_branch_ids());
  if not found then raise exception 'Shift tidak ditemukan' using errcode = 'P0002'; end if;
  select jsonb_build_object(
    'shift', to_jsonb(s),
    'order_count', count(*) filter (where o.status = 'PAID'),
    'sales', coalesce(sum(o.total) filter (where o.status = 'PAID'), 0),
    'discounts', coalesce(sum(o.promo_discount + o.voucher_discount) filter (where o.status = 'PAID'), 0),
    'void_count', count(*) filter (where o.status = 'VOID'),
    'open_orders', (select count(*) from public.orders x where x.store_id = me.store_id and x.status = 'OPEN' and x.shift_id = s.id),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'total', total, 'count', cnt) order by method)
       from (select pm.method, sum(pm.amount) as total, count(*) as cnt from public.payments pm
             join public.orders oo on oo.id = pm.order_id
             where oo.shift_id = s.id and oo.status = 'PAID' group by pm.method) q), '[]'::jsonb)
  ) into v
  from public.orders o where o.shift_id = s.id;
  v := v || jsonb_build_object('expected_cash', s.opening_cash + coalesce(
    (select sum((e->>'total')::bigint) from jsonb_array_elements(v->'payments') e where e->>'method' = 'CASH'), 0));
  return v;
end $$;

create or replace function public.close_shift(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  s public.shifts;
  summary jsonb;
begin
  select * into s from public.shifts where id = (p->>'id')::uuid and store_id = me.store_id
    and branch_id = any(app.my_branch_ids()) for update;
  if not found then raise exception 'Shift tidak ditemukan' using errcode = 'P0002'; end if;
  if coalesce((p->>'closing_cash')::bigint, -1) < 0 then raise exception 'Uang tunai dihitung tidak valid' using errcode = '22023'; end if;
  if s.closed_at is not null then return public.shift_summary(s.id); end if;
  summary := public.shift_summary(s.id);
  update public.shifts set closed_at = app.client_time(p->>'closed_at'), closed_by = me.name,
    expected_cash = (summary->>'expected_cash')::bigint, closing_cash = (p->>'closing_cash')::bigint,
    note = left(btrim(coalesce(p->>'note', '')), 300)
  where id = s.id;
  return public.shift_summary(s.id);
end $$;

-- ================================================================ dapur (cabang sendiri)
create or replace function public.set_ticket_status(p_ticket uuid, p_status text) returns public.kitchen_tickets
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('KITCHEN');
  t public.kitchen_tickets;
begin
  if p_status not in ('NEW','COOKING','READY','SERVED','CANCELLED','CLOSED') then
    raise exception 'Status tidak valid' using errcode = '22023';
  end if;
  update public.kitchen_tickets k set
    status = p_status,
    started_at = case when p_status = 'COOKING' then coalesce(k.started_at, now()) else k.started_at end,
    ready_at = case when p_status = 'READY' then now() when p_status in ('NEW','COOKING') then null else k.ready_at end,
    served_at = case when p_status = 'SERVED' then now() else k.served_at end,
    updated_at = now()
  where k.id = p_ticket and k.store_id = me.store_id and k.branch_id = any(app.visible_branch_ids())
  returning * into t;
  if not found then raise exception 'Tiket tidak ditemukan' using errcode = 'P0002'; end if;
  return t;
end $$;

create or replace function public.toggle_ticket_item(p_ticket uuid, p_index int) returns public.kitchen_tickets
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('KITCHEN');
  t public.kitchen_tickets;
begin
  select * into t from public.kitchen_tickets where id = p_ticket and store_id = me.store_id
    and branch_id = any(app.visible_branch_ids()) for update;
  if not found then raise exception 'Tiket tidak ditemukan' using errcode = 'P0002'; end if;
  if p_index < 0 or p_index >= jsonb_array_length(t.items) then return t; end if;
  update public.kitchen_tickets set
    items = jsonb_set(items, array[p_index::text, 'done'], to_jsonb(not coalesce((items->p_index->>'done')::boolean, false))),
    updated_at = now()
  where id = t.id returning * into t;
  return t;
end $$;

-- Menu habis: berlaku di cabang tempat staf masuk.
create or replace function public.set_sold_out(p_product uuid, p_sold_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('KITCHEN');
  v_branch uuid := app.current_branch_id();
begin
  update public.product_branches set sold_out = p_sold_out, updated_at = now()
  where product_id = p_product and branch_id = v_branch and store_id = me.store_id;
  if not found then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
end $$;

-- ================================================================ kelola menu
-- Menu pusat (kantor pusat). Stok awal masuk ke cabang kerja.
create or replace function public.save_product(p jsonb) returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_new boolean := not exists (select 1 from public.products where id = v_id);
  v_cat uuid := nullif(p->>'category_id', '')::uuid;
  v_price bigint := coalesce((p->>'price')::bigint, -1);
  v_init int := greatest(0, coalesce((p->>'initial_stock')::int, 0));
  v_branch uuid := app.current_branch_id();
  pr public.products;
begin
  if not app.is_hq() then raise exception 'Menu pusat hanya bisa diubah Owner atau Admin semua cabang' using errcode = '42501'; end if;
  if btrim(coalesce(p->>'name', '')) = '' then raise exception 'Nama menu wajib diisi' using errcode = '22023'; end if;
  if v_price < 0 then raise exception 'Harga tidak valid' using errcode = '22023'; end if;
  if v_cat is not null and not exists (select 1 from public.categories where id = v_cat and store_id = me.store_id) then
    raise exception 'Kategori tidak ditemukan' using errcode = 'P0002';
  end if;
  if not v_new and not exists (select 1 from public.products where id = v_id and store_id = me.store_id) then
    raise exception 'Menu tidak ditemukan' using errcode = 'P0002';
  end if;

  insert into public.products as x (id, store_id, category_id, name, description, price, sku, badge, image_url, is_active,
    track_stock, low_stock_threshold, sort_order, updated_at)
  values (v_id, me.store_id, v_cat, app.text_in(p, 'name', 80), app.text_in(p, 'description', 300), v_price,
    app.text_in(p, 'sku', 40), app.text_in(p, 'badge', 20), nullif(btrim(coalesce(p->>'image_url', '')), ''),
    coalesce((p->>'is_active')::boolean, true), coalesce((p->>'track_stock')::boolean, false),
    greatest(0, coalesce((p->>'low_stock_threshold')::int, 5)),
    coalesce((select max(sort_order) + 1 from public.products where store_id = me.store_id), 0), now())
  on conflict (id) do update set
    category_id = excluded.category_id, name = excluded.name, description = excluded.description, price = excluded.price,
    sku = excluded.sku, badge = excluded.badge, image_url = excluded.image_url, is_active = excluded.is_active,
    track_stock = excluded.track_stock, low_stock_threshold = excluded.low_stock_threshold, updated_at = now()
  where x.store_id = me.store_id
  returning * into pr;

  if v_new and pr.track_stock and v_init > 0 and v_branch is not null then
    update public.product_branches set stock = v_init, updated_at = now() where product_id = pr.id and branch_id = v_branch;
    insert into public.stock_movements(store_id, branch_id, product_id, product_name, delta, stock_after, reason, note, staff_name)
    values (me.store_id, v_branch, pr.id, pr.name, v_init, v_init, 'ADJUST', 'Stok awal', me.name);
  end if;

  if p ? 'channel_prices' then
    delete from public.product_channel_prices where product_id = pr.id;
    insert into public.product_channel_prices(product_id, channel_id, store_id, price)
    select pr.id, c.id, me.store_id, (e->>'price')::bigint
    from jsonb_array_elements(coalesce(p->'channel_prices', '[]'::jsonb)) e
    join public.channels c on c.id = (e->>'channel_id')::uuid and c.store_id = me.store_id
    where (e->>'price') is not null and (e->>'price')::bigint >= 0
    on conflict do nothing;
  end if;

  if p ? 'group_ids' then
    delete from public.product_modifier_groups where product_id = pr.id;
    insert into public.product_modifier_groups(product_id, group_id, store_id, sort_order)
    select pr.id, g.id, me.store_id, t.ord::int
    from jsonb_array_elements_text(coalesce(p->'group_ids', '[]'::jsonb)) with ordinality t(gid, ord)
    join public.modifier_groups g on g.id = t.gid::uuid and g.store_id = me.store_id
    on conflict do nothing;
  end if;
  return pr;
end $$;

alter function public.save_modifier_group(jsonb) rename to save_modifier_group_core;
alter function public.save_modifier_group_core(jsonb) set schema app;
revoke all on function app.save_modifier_group_core(jsonb) from public, anon, authenticated;
create or replace function public.save_modifier_group(p jsonb) returns public.modifier_groups
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('ADMIN');
  if not app.is_hq() then raise exception 'Add-on hanya bisa diubah Owner atau Admin semua cabang' using errcode = '42501'; end if;
  return app.save_modifier_group_core(p);
end $$;

-- Harga, tampil/sembunyi, dan habis per cabang.
-- p_items: [{product_id, price (null = ikut pusat), is_available, sold_out}]
create or replace function public.save_branch_menu(p_branch uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  e jsonb;
  n int := 0;
begin
  if not (p_branch = any(app.my_branch_ids())) then raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Data menu tidak valid' using errcode = '22023';
  end if;
  for e in select * from jsonb_array_elements(p_items) loop
    if nullif(e->>'price', '') is not null and (e->>'price')::bigint < 0 then
      raise exception 'Harga tidak valid' using errcode = '22023';
    end if;
    update public.product_branches pb set
      price = case when e ? 'price' then nullif(e->>'price', '')::bigint else pb.price end,
      is_available = coalesce((e->>'is_available')::boolean, pb.is_available),
      sold_out = coalesce((e->>'sold_out')::boolean, pb.sold_out),
      updated_at = now()
    where pb.product_id = (e->>'product_id')::uuid and pb.branch_id = p_branch and pb.store_id = me.store_id
      and (pb.price is distinct from case when e ? 'price' then nullif(e->>'price', '')::bigint else pb.price end
           or pb.is_available is distinct from coalesce((e->>'is_available')::boolean, pb.is_available)
           or pb.sold_out is distinct from coalesce((e->>'sold_out')::boolean, pb.sold_out));
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Stok per cabang (null = cabang kerja).
drop function public.adjust_stock(uuid, text, int, text);
create or replace function public.adjust_stock(p_product uuid, p_mode text, p_qty int, p_note text default '', p_branch uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_branch uuid := coalesce(p_branch, app.current_branch_id());
  pr public.products;
  pb public.product_branches;
  v_delta int;
begin
  if p_mode not in ('RESTOCK','WASTE','ADJUST') then raise exception 'Jenis perubahan stok tidak valid' using errcode = '22023'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 1000000 then raise exception 'Jumlah tidak valid' using errcode = '22023'; end if;
  if p_mode <> 'ADJUST' and p_qty = 0 then raise exception 'Jumlah harus lebih dari 0' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Catatan terlalu panjang' using errcode = '22001'; end if;
  if v_branch is null or not (v_branch = any(app.my_branch_ids())) then
    raise exception 'Tidak punya akses ke cabang ini' using errcode = '42501';
  end if;
  select * into pr from public.products where id = p_product and store_id = me.store_id;
  if not found then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
  if not pr.track_stock then raise exception 'Stok menu ini tidak dilacak' using errcode = '22023'; end if;
  select * into pb from public.product_branches where product_id = pr.id and branch_id = v_branch for update;
  if not found then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
  v_delta := case p_mode when 'RESTOCK' then p_qty when 'WASTE' then -p_qty else p_qty - pb.stock end;
  if v_delta <> 0 then
    update public.product_branches set stock = stock + v_delta, updated_at = now()
    where product_id = pr.id and branch_id = v_branch returning * into pb;
    insert into public.stock_movements(store_id, branch_id, product_id, product_name, delta, stock_after, reason, note, staff_name)
    values (me.store_id, v_branch, pr.id, pr.name, v_delta, pb.stock, p_mode, btrim(coalesce(p_note, '')), me.name);
  end if;
  return jsonb_build_object('product_id', pr.id, 'branch_id', v_branch, 'stock', pb.stock);
end $$;

create or replace function public.resolve_review(p_id uuid, p_note text default '') returns public.review_items
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  r public.review_items;
begin
  update public.review_items set resolved_at = coalesce(resolved_at, now()), resolved_by = coalesce(resolved_by, me.name),
    details = details || jsonb_build_object('resolution_note', left(btrim(coalesce(p_note, '')), 200))
  where id = p_id and store_id = me.store_id
    and (branch_id = any(app.my_branch_ids()) or (branch_id is null and app.is_hq()))
  returning * into r;
  if not found then raise exception 'Data tinjauan tidak ditemukan' using errcode = 'P0002'; end if;
  return r;
end $$;

-- ================================================================ laporan & dasbor per cabang
drop function public.sales_report(date, date);
drop function app.sales_report(uuid, date, date);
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
    select i.* from public.order_items i join o on o.id = i.order_id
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
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'total', coalesce(q.total, 0), 'count', coalesce(q.cnt, 0))
                   order by coalesce(q.total, 0) desc, b.sort_order)
              from public.branches b
              left join (select branch_id, sum(total) as total, count(*) as cnt from o group by 1) q on q.branch_id = b.id
              where b.id = any(p_branches) and (b.is_active or q.cnt > 0)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'total', total) order by total desc, qty desc)
              from (select product_name as name, sum(qty) as qty, sum(line_total) as total from it
                    group by 1 order by sum(line_total) desc, sum(qty) desc limit 100) q), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.sales_report(p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.staff := app.require_staff('ADMIN');
begin
  return app.sales_report(me.store_id, p_from, p_to, app.branch_scope(p_branch));
end $$;

drop function public.dashboard_live();
create or replace function public.dashboard_live(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  scope uuid[] := app.branch_scope(p_branch);
  tz text := coalesce((select timezone from public.stores where id = me.store_id), 'Asia/Jakarta');
  today date := (now() at time zone tz)::date;
begin
  return jsonb_build_object(
    'today', app.sales_report(me.store_id, today, today, scope),
    'yesterday', (select jsonb_build_object('net_sales', coalesce(sum(total), 0), 'order_count', count(*))
                  from public.orders where store_id = me.store_id and branch_id = any(scope) and status = 'PAID'
                    and paid_at >= (today - 1)::timestamp at time zone tz
                    and paid_at < (now() - interval '1 day')),
    'open_orders', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0))
                    from public.orders where store_id = me.store_id and branch_id = any(scope) and status = 'OPEN'),
    'kitchen', (select jsonb_build_object(
                  'new', count(*) filter (where status = 'NEW'),
                  'cooking', count(*) filter (where status = 'COOKING'),
                  'ready', count(*) filter (where status = 'READY'))
                from public.kitchen_tickets where store_id = me.store_id and branch_id = any(scope) and status in ('NEW','COOKING','READY')),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', s.id, 'staff_name', s.staff_name, 'opened_at', s.opened_at, 'opening_cash', s.opening_cash,
                  'device_name', d.name, 'device_code', d.code, 'branch_name', b.name,
                  'sales', coalesce((select sum(o.total) from public.orders o where o.shift_id = s.id and o.status = 'PAID'), 0),
                  'cash', s.opening_cash + coalesce((select sum(pm.amount) from public.payments pm join public.orders o on o.id = pm.order_id
                             where o.shift_id = s.id and o.status = 'PAID' and pm.method = 'CASH'), 0),
                  'order_count', (select count(*) from public.orders o where o.shift_id = s.id and o.status = 'PAID'))
                order by b.sort_order, s.opened_at)
               from public.shifts s left join public.devices d on d.id = s.device_id join public.branches b on b.id = s.branch_id
               where s.store_id = me.store_id and s.branch_id = any(scope) and s.closed_at is null), '[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'stock', pb.stock,
                    'threshold', p.low_stock_threshold, 'branch_id', b.id, 'branch_name', b.name)
                  order by pb.stock, p.name, b.sort_order)
               from public.products p join public.product_branches pb on pb.product_id = p.id
               join public.branches b on b.id = pb.branch_id and b.is_active
               where p.store_id = me.store_id and pb.branch_id = any(scope) and p.is_active and pb.is_available and p.track_stock
                 and pb.stock <= p.low_stock_threshold), '[]'::jsonb),
    'reviews_pending', (select count(*) from public.review_items where store_id = me.store_id and resolved_at is null
                          and (branch_id = any(scope) or (branch_id is null and p_branch is null and app.is_hq()))),
    'generated_at', now()
  );
end $$;

drop function public.shift_history(date, date);
create or replace function public.shift_history(p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  scope uuid[] := app.branch_scope(p_branch);
  tz text;
  v jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 370 then
    raise exception 'Rentang tanggal tidak valid' using errcode = '22023';
  end if;
  select st.timezone into tz from public.stores st where st.id = me.store_id;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.opened_at desc), '[]'::jsonb) into v from (
    select s.id, s.opened_at, s.closed_at, s.staff_name, s.closed_by, s.opening_cash, s.note,
           d.name as device_name, d.code as device_code, s.branch_id, b.name as branch_name,
           coalesce(o.order_count, 0) as order_count, coalesce(o.sales, 0) as sales, coalesce(o.void_count, 0) as void_count,
           coalesce(c.cash, 0) as cash_sales,
           coalesce(s.expected_cash, s.opening_cash + coalesce(c.cash, 0)) as expected_cash,
           s.closing_cash,
           case when s.closing_cash is null then null else s.closing_cash - s.expected_cash end as diff
    from public.shifts s
    left join public.devices d on d.id = s.device_id
    join public.branches b on b.id = s.branch_id
    left join lateral (
      select count(*) filter (where x.status = 'PAID') as order_count, sum(x.total) filter (where x.status = 'PAID') as sales,
             count(*) filter (where x.status = 'VOID') as void_count
      from public.orders x where x.shift_id = s.id) o on true
    left join lateral (
      select sum(pm.amount) as cash from public.payments pm join public.orders oo on oo.id = pm.order_id
      where oo.shift_id = s.id and oo.status = 'PAID' and pm.method = 'CASH') c on true
    where s.store_id = me.store_id and s.branch_id = any(scope) and (s.opened_at at time zone tz)::date between p_from and p_to
    order by s.opened_at desc
    limit 500
  ) q;
  return v;
end $$;

-- ================================================================ profil sesi
create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.current_staff();
  v_branch uuid;
begin
  if me.id is null then return null; end if;
  v_branch := app.current_branch_id();
  return jsonb_build_object(
    'staff', jsonb_build_object('id', me.id, 'name', me.name, 'role', me.role, 'isDefaultPin', me.is_default_pin,
                                'allBranches', me.role = 'OWNER' or me.all_branches, 'hq', app.is_hq()),
    'store', (select jsonb_build_object('id', st.id, 'name', st.name, 'address', st.address, 'phone', st.phone,
                'timezone', st.timezone, 'settings', st.settings) from public.stores st where st.id = me.store_id),
    'branch', (select jsonb_build_object('id', b.id, 'name', b.name, 'address', b.address, 'phone', b.phone)
               from public.branches b where b.id = v_branch),
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'address', b.address, 'phone', b.phone,
                  'is_active', b.is_active) order by b.sort_order, b.created_at)
               from public.branches b where b.id = any(app.my_branch_ids())), '[]'::jsonb),
    'branchCount', (select count(*) from public.branches b where b.store_id = me.store_id and b.is_active));
end $$;

-- ================================================================ struk digital: alamat cabang
create or replace function public.receipt_by_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.orders;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 64 then return null; end if;
  select * into o from public.orders where receipt_token = p_token and receipt_expires_at > now() and status in ('PAID','VOID');
  if not found then return null; end if;
  return jsonb_build_object(
    'order', jsonb_build_object('number', o.number, 'status', o.status, 'created_at', o.created_at, 'paid_at', o.paid_at,
      'cashier_name', o.cashier_name, 'channel_name', o.channel_name, 'table_no', o.table_no, 'customer_name', o.customer_name,
      'subtotal', o.subtotal, 'service_charge', o.service_charge, 'tax', o.tax, 'total', o.total, 'paid_amount', o.paid_amount,
      'change_amount', o.change_amount, 'void_reason', o.void_reason, 'voucher_code', o.voucher_code,
      'receipt_expires_at', o.receipt_expires_at),
    'items', coalesce((select jsonb_agg(jsonb_build_object('product_name', i.product_name, 'qty', i.qty, 'unit_price', i.unit_price,
        'modifiers_total', i.modifiers_total, 'discount', i.discount, 'promo_name', i.promo_name, 'note', i.note,
        'modifiers', i.modifiers) order by i.sort_order) from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('source', d.source, 'name', d.name, 'amount', d.amount))
        from public.order_discounts d where d.order_id = o.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', pm.method, 'amount', pm.amount, 'reference', pm.reference)
        order by pm.created_at) from public.payments pm where pm.order_id = o.id), '[]'::jsonb),
    -- Satu cabang aktif: identitas toko (Pengaturan). Beberapa cabang: nama, alamat & telepon cabang (bila diisi).
    'store', (select jsonb_build_object('name', st.name,
        'branchName', case when m.multi then b.name end,
        'address', case when m.multi then coalesce(nullif(b.address, ''), st.address) else st.address end,
        'phone', case when m.multi then coalesce(nullif(b.phone, ''), st.phone) else st.phone end,
        'timezone', st.timezone,
        'receiptHeader', coalesce(st.settings->>'receiptHeader', ''), 'receiptFooter', coalesce(st.settings->>'receiptFooter', ''),
        'logoUrl', st.settings->>'logoUrl', 'servicePercent', coalesce((st.settings->>'servicePercent')::numeric, 0),
        'taxName', coalesce(st.settings->>'taxName', 'Pajak'), 'taxPercent', coalesce((st.settings->>'taxPercent')::numeric, 0))
      from public.stores st left join public.branches b on b.id = o.branch_id
      cross join lateral (select count(*) > 1 as multi from public.branches x where x.store_id = st.id and x.is_active) m
      where st.id = o.store_id)
  );
end $$;

-- ================================================================ server-only: ikat sesi PIN ke perangkat
create or replace function public.bind_session(p_session uuid, p_staff uuid, p_device uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_sessions(session_id, staff_id, device_id) values (p_session, p_staff, p_device)
  on conflict (session_id) do update set staff_id = excluded.staff_id, device_id = excluded.device_id, created_at = now();
  -- Bersihkan sesi yang sudah keluar/dicabut (bila tabel sesi Auth bisa dibaca).
  begin
    delete from public.staff_sessions ss where ss.staff_id = p_staff and ss.session_id <> p_session
      and not exists (select 1 from auth.sessions a where a.id = ss.session_id);
  exception when others then null;
  end;
end $$;

-- ================================================================ audit
drop function app.audit(uuid, text, text, jsonb, uuid);
create or replace function app.audit(p_store uuid, p_action text, p_summary text, p_details jsonb default '{}'::jsonb,
  p_device uuid default null, p_branch uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.staff := app.current_staff();
begin
  if me.id is null or me.store_id is distinct from p_store then return; end if;
  insert into public.audit_log(store_id, staff_id, staff_name, staff_role, device_id, branch_id, action, summary, details)
  values (p_store, me.id, me.name, me.role, p_device, p_branch, p_action, left(p_summary, 300), coalesce(p_details, '{}'::jsonb));
end $$;

create or replace function app.audit_orders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'VOID' and old.status <> 'VOID' then
    perform app.audit(new.store_id, case when old.status = 'PAID' then 'ORDER_VOID' else 'ORDER_CANCEL' end,
      case when old.status = 'PAID' then 'Membatalkan transaksi ' else 'Membatalkan pesanan terbuka ' end
        || new.number || ' (' || app.rp(new.total) || ')' || coalesce(': ' || nullif(new.void_reason, ''), ''),
      jsonb_build_object('order_id', new.id, 'number', new.number, 'total', new.total, 'reason', new.void_reason),
      null, new.branch_id);
  end if;
  return null;
end $$;

create or replace function app.audit_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.audit(new.store_id, 'STOCK',
    case new.reason when 'RESTOCK' then 'Restock ' when 'WASTE' then 'Catat terbuang ' else 'Koreksi stok ' end
      || new.product_name || ' ' || case when new.delta > 0 then '+' else '' end || new.delta
      || ' (stok ' || new.stock_after || ')' || coalesce(' — ' || nullif(new.note, ''), ''),
    jsonb_build_object('product_id', new.product_id, 'delta', new.delta, 'stock_after', new.stock_after,
      'reason', new.reason, 'note', new.note),
    null, new.branch_id);
  return null;
end $$;

create or replace function app.audit_shifts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_diff bigint;
begin
  select d.code into v_code from public.devices d where d.id = new.device_id;
  if tg_op = 'INSERT' then
    perform app.audit(new.store_id, 'SHIFT_OPEN', 'Buka shift ' || coalesce(v_code || ' ', '') || '— modal ' || app.rp(new.opening_cash),
      jsonb_build_object('shift_id', new.id, 'opening_cash', new.opening_cash), new.device_id, new.branch_id);
  elsif old.closed_at is null and new.closed_at is not null then
    v_diff := coalesce(new.closing_cash, 0) - coalesce(new.expected_cash, 0);
    perform app.audit(new.store_id, 'SHIFT_CLOSE',
      'Tutup shift ' || coalesce(v_code || ' ', '') || '(' || new.staff_name || '): kas ' || app.rp(coalesce(new.closing_cash, 0))
        || ', selisih ' || case when v_diff > 0 then '+' else '' end || app.rp(v_diff),
      jsonb_build_object('shift_id', new.id, 'expected', new.expected_cash, 'counted', new.closing_cash, 'diff', v_diff, 'note', new.note),
      new.device_id, new.branch_id);
  end if;
  return null;
end $$;

-- Harga & tampil per cabang.
create or replace function app.audit_product_branches() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_branch text; v_base bigint;
begin
  select p.name, p.price into v_name, v_base from public.products p where p.id = new.product_id;
  select b.name into v_branch from public.branches b where b.id = new.branch_id;
  if new.price is distinct from old.price then
    perform app.audit(new.store_id, 'MENU_PRICE',
      'Harga ' || v_name || ' di cabang ' || v_branch || ': '
        || coalesce(app.rp(old.price), 'ikut pusat') || ' → ' || coalesce(app.rp(new.price), 'ikut pusat (' || app.rp(v_base) || ')'),
      jsonb_build_object('product_id', new.product_id, 'branch_id', new.branch_id, 'old', old.price, 'new', new.price),
      null, new.branch_id);
  end if;
  if new.is_available is distinct from old.is_available then
    perform app.audit(new.store_id, 'MENU_UPDATE',
      case when new.is_available then 'Menu ditampilkan di cabang ' else 'Menu disembunyikan di cabang ' end || v_branch || ': ' || v_name,
      jsonb_build_object('product_id', new.product_id, 'branch_id', new.branch_id, 'fields', jsonb_build_array('is_available')),
      null, new.branch_id);
  end if;
  return null;
end $$;
create trigger product_branches_audit after update of price, is_available on public.product_branches
  for each row execute function app.audit_product_branches();

create trigger branches_audit after insert or update or delete on public.branches
  for each row execute function app.audit_generic('BRANCH', 'Cabang', 'name');

-- ================================================================ hak eksekusi
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
-- Dipakai di policy RLS (dievaluasi dengan hak pemanggil).
grant execute on function app.role_level(text), app.current_staff(), app.current_store_id(), app.has_role(text),
  app.require_staff(text), app.my_branch_ids(), app.is_hq(), app.visible_branch_ids(), app.current_branch_id(),
  app.session_branch_id(), app.jwt_session_id()
  to authenticated, service_role;

revoke all on function public.save_branch_menu(uuid, jsonb), public.adjust_stock(uuid, text, int, text, uuid),
  public.sales_report(date, date, uuid), public.dashboard_live(uuid), public.shift_history(date, date, uuid),
  public.save_modifier_group(jsonb), public.bind_session(uuid, uuid, uuid) from public, anon;
grant execute on function public.save_branch_menu(uuid, jsonb), public.adjust_stock(uuid, text, int, text, uuid),
  public.sales_report(date, date, uuid), public.dashboard_live(uuid), public.shift_history(date, date, uuid),
  public.save_modifier_group(jsonb) to authenticated;
revoke execute on function public.bind_session(uuid, uuid, uuid) from authenticated;
grant execute on function public.bind_session(uuid, uuid, uuid) to service_role;
revoke execute on function public.receipt_by_token(text) from authenticated;
