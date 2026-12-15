-- Tahap 4A: log aktivitas (audit) dan riwayat shift.

-- ---------------------------------------------------------------- log aktivitas
-- Hanya bisa ditambah (append-only): tidak ada yang boleh mengubah atau menghapus baris, termasuk server aplikasi.
create table public.audit_log (
  id         bigint generated always as identity primary key,
  store_id   uuid not null references public.stores(id) on delete cascade,
  at         timestamptz not null default now(),
  staff_id   uuid references public.staff(id) on delete set null,
  staff_name text not null default '',
  staff_role text not null default '',
  device_id  uuid references public.devices(id) on delete set null,
  action     text not null check (action ~ '^[A-Z_]{2,30}$'),
  summary    text not null check (length(summary) <= 300),
  details    jsonb not null default '{}'::jsonb
);
create index audit_log_store_idx on public.audit_log(store_id, id desc);
create index audit_log_store_action_idx on public.audit_log(store_id, action, id desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
revoke update, delete, truncate on public.audit_log from service_role;
grant select, insert on public.audit_log to service_role;
create policy audit_log_select on public.audit_log for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('OWNER')));

-- Rupiah untuk ringkasan: 15000 -> "Rp15.000".
create or replace function app.rp(n numeric) returns text
language sql immutable set search_path = '' as $$
  select case when n < 0 then '-' else '' end || 'Rp' || replace(to_char(abs(round(n)), 'FM999,999,999,999,990'), ',', '.')
$$;

-- Kunci yang nilainya berubah antara dua objek JSON.
create or replace function app.changed_keys(a jsonb, b jsonb, ignore text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}') from (
    select distinct jsonb_object_keys(coalesce(a, '{}'::jsonb) || coalesce(b, '{}'::jsonb)) as k
  ) q where not (k = any (ignore)) and (a -> k) is distinct from (b -> k)
$$;

-- Nama kolom/pengaturan dalam bahasa Indonesia untuk ringkasan log.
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

-- Catat aksi staf yang sedang login. Diam bila tidak ada staf (mis. data awal dari server).
create or replace function app.audit(p_store uuid, p_action text, p_summary text, p_details jsonb default '{}'::jsonb,
  p_device uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.staff := app.current_staff();
begin
  if me.id is null or me.store_id is distinct from p_store then return; end if;
  insert into public.audit_log(store_id, staff_id, staff_name, staff_role, device_id, action, summary, details)
  values (p_store, me.id, me.name, me.role, p_device, p_action, left(p_summary, 300), coalesce(p_details, '{}'::jsonb));
end $$;

-- ---------------------------------------------------------------- pemicu audit

create or replace function app.audit_orders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'VOID' and old.status <> 'VOID' then
    perform app.audit(new.store_id, case when old.status = 'PAID' then 'ORDER_VOID' else 'ORDER_CANCEL' end,
      case when old.status = 'PAID' then 'Membatalkan transaksi ' else 'Membatalkan pesanan terbuka ' end
        || new.number || ' (' || app.rp(new.total) || ')' || coalesce(': ' || nullif(new.void_reason, ''), ''),
      jsonb_build_object('order_id', new.id, 'number', new.number, 'total', new.total, 'reason', new.void_reason));
  end if;
  return null;
end $$;
create trigger orders_audit after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function app.audit_orders();

create or replace function app.audit_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.audit(new.store_id, 'STOCK',
    case new.reason when 'RESTOCK' then 'Restock ' when 'WASTE' then 'Catat terbuang ' else 'Koreksi stok ' end
      || new.product_name || ' ' || case when new.delta > 0 then '+' else '' end || new.delta
      || ' (stok ' || new.stock_after || ')' || coalesce(' — ' || nullif(new.note, ''), ''),
    jsonb_build_object('product_id', new.product_id, 'delta', new.delta, 'stock_after', new.stock_after,
      'reason', new.reason, 'note', new.note));
  return null;
end $$;
create trigger stock_movements_audit after insert on public.stock_movements
  for each row when (new.reason in ('RESTOCK','ADJUST','WASTE')) execute function app.audit_stock();

create or replace function app.audit_products() returns trigger
language plpgsql security definer set search_path = '' as $$
declare keys text[];
begin
  if tg_op = 'INSERT' then
    perform app.audit(new.store_id, 'MENU_CREATE', 'Menu baru: ' || new.name || ' (' || app.rp(new.price) || ')',
      jsonb_build_object('product_id', new.id, 'price', new.price));
  elsif tg_op = 'DELETE' then
    perform app.audit(old.store_id, 'MENU_DELETE', 'Menu dihapus: ' || old.name, jsonb_build_object('product_id', old.id, 'price', old.price));
  else
    if new.price is distinct from old.price then
      perform app.audit(new.store_id, 'MENU_PRICE', 'Harga ' || new.name || ': ' || app.rp(old.price) || ' → ' || app.rp(new.price),
        jsonb_build_object('product_id', new.id, 'old', old.price, 'new', new.price));
    end if;
    -- Stok, habis, urutan diubah oleh transaksi/dapur/geser urutan: tidak dicatat di sini.
    keys := app.changed_keys(to_jsonb(old), to_jsonb(new), array['price','stock','sold_out','sort_order','updated_at']);
    if cardinality(keys) > 0 then
      perform app.audit(new.store_id, 'MENU_UPDATE',
        case when keys = array['is_active'] then (case when new.is_active then 'Menu ditampilkan: ' else 'Menu disembunyikan: ' end) || new.name
             else 'Menu diubah: ' || new.name || ' (' || app.field_labels(keys) || ')' end,
        jsonb_build_object('product_id', new.id, 'fields', to_jsonb(keys)));
    end if;
  end if;
  return null;
end $$;
create trigger products_audit after insert or update or delete on public.products
  for each row execute function app.audit_products();

-- Pemicu umum: argumen = aksi, nama benda, kolom judul.
create or replace function app.audit_generic() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_action text := tg_argv[0];
  v_noun   text := tg_argv[1];
  j        jsonb := to_jsonb(coalesce(new, old));
  v_title  text := j ->> tg_argv[2];
  keys     text[];
begin
  if tg_op = 'INSERT' then
    perform app.audit((j ->> 'store_id')::uuid, v_action, v_noun || ' dibuat: ' || v_title, jsonb_build_object('id', j -> 'id'));
  elsif tg_op = 'DELETE' then
    perform app.audit((j ->> 'store_id')::uuid, v_action, v_noun || ' dihapus: ' || v_title, jsonb_build_object('id', j -> 'id'));
  else
    keys := app.changed_keys(to_jsonb(old), to_jsonb(new), array['used_count','sort_order','created_at','updated_at']);
    if cardinality(keys) = 0 then return null; end if;
    perform app.audit((j ->> 'store_id')::uuid, v_action,
      case when keys = array['is_active'] then v_noun || case when (j ->> 'is_active')::boolean then ' diaktifkan: ' else ' dinonaktifkan: ' end || v_title
           else v_noun || ' diubah: ' || v_title || ' (' || app.field_labels(keys) || ')' end,
      jsonb_build_object('id', j -> 'id', 'fields', to_jsonb(keys)));
  end if;
  return null;
end $$;
create trigger promos_audit after insert or update or delete on public.promos
  for each row execute function app.audit_generic('PROMO', 'Promo', 'name');
create trigger vouchers_audit after insert or update or delete on public.vouchers
  for each row execute function app.audit_generic('VOUCHER', 'Voucher', 'code');
create trigger categories_audit after insert or update or delete on public.categories
  for each row execute function app.audit_generic('CATALOG', 'Kategori', 'name');
create trigger channels_audit after insert or update or delete on public.channels
  for each row execute function app.audit_generic('CATALOG', 'Channel', 'name');
create trigger modifier_groups_audit after insert or update or delete on public.modifier_groups
  for each row execute function app.audit_generic('CATALOG', 'Grup add-on', 'name');

create or replace function app.audit_stores() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  top  text[] := app.changed_keys(jsonb_build_object('name', old.name, 'address', old.address, 'phone', old.phone),
                                  jsonb_build_object('name', new.name, 'address', new.address, 'phone', new.phone), '{}');
  keys text[] := app.changed_keys(old.settings, new.settings, '{}');
  small text[];
begin
  if cardinality(top) + cardinality(keys) = 0 then return null; end if;
  -- Nilai lama/baru disimpan kecuali gambar (logo & QRIS) yang besar.
  small := array(select k from unnest(keys) k where k not in ('logoUrl','qrisImageUrl'));
  perform app.audit(new.id, 'SETTINGS', 'Pengaturan diubah: ' || app.field_labels(top || keys),
    jsonb_build_object('fields', to_jsonb(top || keys),
      'old', (select coalesce(jsonb_object_agg(k, old.settings -> k), '{}') from unnest(small) k)
             || (select coalesce(jsonb_object_agg(k, to_jsonb(old) -> k), '{}') from unnest(top) k),
      'new', (select coalesce(jsonb_object_agg(k, new.settings -> k), '{}') from unnest(small) k)
             || (select coalesce(jsonb_object_agg(k, to_jsonb(new) -> k), '{}') from unnest(top) k)));
  return null;
end $$;
create trigger stores_audit after update on public.stores
  for each row execute function app.audit_stores();

create or replace function app.audit_shifts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_diff bigint;
begin
  select d.code into v_code from public.devices d where d.id = new.device_id;
  if tg_op = 'INSERT' then
    perform app.audit(new.store_id, 'SHIFT_OPEN', 'Buka shift ' || coalesce(v_code || ' ', '') || '— modal ' || app.rp(new.opening_cash),
      jsonb_build_object('shift_id', new.id, 'opening_cash', new.opening_cash), new.device_id);
  elsif old.closed_at is null and new.closed_at is not null then
    v_diff := coalesce(new.closing_cash, 0) - coalesce(new.expected_cash, 0);
    perform app.audit(new.store_id, 'SHIFT_CLOSE',
      'Tutup shift ' || coalesce(v_code || ' ', '') || '(' || new.staff_name || '): kas ' || app.rp(coalesce(new.closing_cash, 0))
        || ', selisih ' || case when v_diff > 0 then '+' else '' end || app.rp(v_diff),
      jsonb_build_object('shift_id', new.id, 'expected', new.expected_cash, 'counted', new.closing_cash, 'diff', v_diff, 'note', new.note),
      new.device_id);
  end if;
  return null;
end $$;
create trigger shifts_audit after insert or update of closed_at on public.shifts
  for each row execute function app.audit_shifts();

create or replace function app.audit_reviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.audit(new.store_id, 'REVIEW_RESOLVE', 'Tinjauan diselesaikan: ' || left(new.message, 150),
    jsonb_build_object('review_id', new.id, 'note', new.details ->> 'resolution_note'));
  return null;
end $$;
create trigger review_items_audit after update of resolved_at on public.review_items
  for each row when (old.resolved_at is null and new.resolved_at is not null) execute function app.audit_reviews();

-- Login PIN dikunci: dicatat (dipanggil server, jadi staf diambil dari argumen).
create or replace function public.login_record(p_device uuid, p_staff uuid, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare la public.login_attempts;
begin
  if p_ok then
    delete from public.login_attempts where device_id = p_device and staff_id = p_staff;
    return jsonb_build_object('failures', 0);
  end if;
  insert into public.login_attempts as a (device_id, staff_id, failures, updated_at)
  values (p_device, p_staff, 1, now())
  on conflict (device_id, staff_id) do update set failures = a.failures + 1, updated_at = now()
  returning * into la;
  if la.failures >= 5 then
    update public.login_attempts set locked_until = now() + least(interval '30 seconds' * power(2, least(la.failures - 5, 10)), interval '15 minutes')
    where device_id = p_device and staff_id = p_staff returning * into la;
    if la.failures = 5 then
      insert into public.audit_log(store_id, staff_id, staff_name, staff_role, device_id, action, summary, details)
      select s.store_id, s.id, s.name, s.role, d.id, 'LOGIN_LOCKED',
             'PIN salah 5 kali: login ' || s.name || ' dikunci sementara di perangkat ' || coalesce(d.name || ' (' || d.code || ')', '-'),
             jsonb_build_object('failures', la.failures)
      from public.staff s left join public.devices d on d.id = p_device where s.id = p_staff;
    end if;
  end if;
  return jsonb_build_object('failures', la.failures, 'attempts_left', greatest(0, 5 - la.failures), 'locked_until', la.locked_until);
end $$;

-- ---------------------------------------------------------------- riwayat shift
create or replace function public.shift_history(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  tz text;
  v jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 370 then
    raise exception 'Rentang tanggal tidak valid' using errcode = '22023';
  end if;
  select st.timezone into tz from public.stores st where st.id = me.store_id;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.opened_at desc), '[]'::jsonb) into v from (
    select s.id, s.opened_at, s.closed_at, s.staff_name, s.closed_by, s.opening_cash, s.note,
           d.name as device_name, d.code as device_code,
           coalesce(o.order_count, 0) as order_count, coalesce(o.sales, 0) as sales, coalesce(o.void_count, 0) as void_count,
           coalesce(c.cash, 0) as cash_sales,
           coalesce(s.expected_cash, s.opening_cash + coalesce(c.cash, 0)) as expected_cash,
           s.closing_cash,
           case when s.closing_cash is null then null else s.closing_cash - s.expected_cash end as diff
    from public.shifts s
    left join public.devices d on d.id = s.device_id
    left join lateral (
      select count(*) filter (where x.status = 'PAID') as order_count, sum(x.total) filter (where x.status = 'PAID') as sales,
             count(*) filter (where x.status = 'VOID') as void_count
      from public.orders x where x.shift_id = s.id) o on true
    left join lateral (
      select sum(pm.amount) as cash from public.payments pm join public.orders oo on oo.id = pm.order_id
      where oo.shift_id = s.id and oo.status = 'PAID' and pm.method = 'CASH') c on true
    where s.store_id = me.store_id and (s.opened_at at time zone tz)::date between p_from and p_to
    limit 500
  ) q;
  return v;
end $$;

-- ---------------------------------------------------------------- hak eksekusi
revoke all on function app.rp(numeric), app.changed_keys(jsonb, jsonb, text[]), app.field_labels(text[]),
  app.audit(uuid, text, text, jsonb, uuid), app.audit_orders(), app.audit_stock(), app.audit_products(), app.audit_generic(),
  app.audit_stores(), app.audit_shifts(), app.audit_reviews()
  from public, anon, authenticated;
revoke all on function public.login_record(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.login_record(uuid, uuid, boolean) to service_role;
revoke all on function public.shift_history(date, date) from public, anon;
grant execute on function public.shift_history(date, date) to authenticated;
