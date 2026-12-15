-- Fungsi RPC transaksi. Semua atomik & idempoten (aman diulang saat sinkron offline).

-- ---------------------------------------------------------------- utilitas
create or replace function app.add_review(p_store uuid, p_kind text, p_order uuid, p_msg text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.review_items(store_id, kind, order_id, message, details)
  values (p_store, p_kind, p_order, p_msg, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function app.new_token() returns text
language sql volatile set search_path = '' as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_'), '=')
$$;

-- Waktu dari klien (bisa dari mode offline): tidak boleh di masa depan.
create or replace function app.client_time(p text) returns timestamptz
language sql stable set search_path = '' as $$
  select least(coalesce(nullif(p, '')::timestamptz, now()), now())
$$;

create or replace function app.text_in(p jsonb, k text, max_len int) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p->>k, ''));
begin
  if length(v) > max_len then
    raise exception '% terlalu panjang (maks % karakter)', k, max_len using errcode = '22001';
  end if;
  return v;
end $$;

-- Harga katalog satuan sesuai channel (harga khusus channel > markup > harga dasar).
create or replace function app.catalog_price(p_product uuid, p_channel uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select cp.price from public.product_channel_prices cp where cp.product_id = p_product and cp.channel_id = p_channel),
    (select case
       when c.id is null or c.markup_percent <= 0 or pr.price = 0 then pr.price
       else (select case when c.round_to <= 1 or raised % c.round_to = 0 then raised
                         else raised + (c.round_to - raised % c.round_to) end
             from (select pr.price + round(pr.price * c.markup_percent / 100.0)::bigint as raised) x)
     end
     from public.products pr left join public.channels c on c.id = p_channel
     where pr.id = p_product))
$$;

-- Validasi baris & ringkasan angka dari klien. p_paid = cek diskon/pajak/pembayaran juga.
create or replace function app.validate_order(p jsonb, p_paid boolean) returns void
language plpgsql immutable set search_path = '' as $$
declare
  it jsonb;
  n int := 0;
  gross bigint;
  sum_gross bigint := 0;
  sum_line_disc bigint := 0;
  promo bigint; voucher bigint; svc bigint; tx bigint; total bigint;
  sum_promo bigint := 0; sum_voucher bigint := 0;
  tendered bigint := 0;
  d jsonb; pay jsonb;
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Keranjang masih kosong' using errcode = '22023';
  end if;
  if jsonb_array_length(p->'items') > 200 then
    raise exception 'Terlalu banyak item dalam satu pesanan' using errcode = '22023';
  end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    n := n + 1;
    if (it->>'qty')::int not between 1 and 999 then raise exception 'Jumlah item tidak valid' using errcode = '22023'; end if;
    if (it->>'unit_price')::bigint < 0 or coalesce((it->>'modifiers_total')::bigint, 0) < 0 then
      raise exception 'Harga item tidak valid' using errcode = '22023';
    end if;
    gross := ((it->>'unit_price')::bigint + coalesce((it->>'modifiers_total')::bigint, 0)) * (it->>'qty')::int;
    sum_gross := sum_gross + gross;
    if p_paid then
      if coalesce((it->>'discount')::bigint, 0) not between 0 and gross then
        raise exception 'Diskon item tidak valid' using errcode = '22023';
      end if;
      if (it->>'line_total')::bigint <> gross - coalesce((it->>'discount')::bigint, 0) then
        raise exception 'Total baris tidak sesuai' using errcode = '22023';
      end if;
      sum_line_disc := sum_line_disc + coalesce((it->>'discount')::bigint, 0);
    end if;
  end loop;

  if not p_paid then return; end if;

  if (p->>'subtotal')::bigint <> sum_gross then raise exception 'Subtotal tidak sesuai' using errcode = '22023'; end if;
  promo := coalesce((p->>'promo_discount')::bigint, 0);
  voucher := coalesce((p->>'voucher_discount')::bigint, 0);
  svc := coalesce((p->>'service_charge')::bigint, 0);
  tx := coalesce((p->>'tax')::bigint, 0);
  total := (p->>'total')::bigint;
  if promo < 0 or voucher < 0 or svc < 0 or tx < 0 then raise exception 'Nilai tidak boleh negatif' using errcode = '22023'; end if;
  if sum_line_disc > promo then raise exception 'Diskon promo tidak sesuai' using errcode = '22023'; end if;
  for d in select * from jsonb_array_elements(coalesce(p->'discounts', '[]'::jsonb)) loop
    if d->>'source' = 'PROMO' then sum_promo := sum_promo + (d->>'amount')::bigint;
    elsif d->>'source' = 'VOUCHER' then sum_voucher := sum_voucher + (d->>'amount')::bigint;
    else raise exception 'Sumber diskon tidak valid' using errcode = '22023'; end if;
  end loop;
  if sum_promo <> promo or sum_voucher <> voucher then raise exception 'Rincian diskon tidak sesuai' using errcode = '22023'; end if;
  if total <> sum_gross - least(sum_gross, promo + voucher) + svc + tx then
    raise exception 'Total tagihan tidak sesuai' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'payments') <> 'array' or jsonb_array_length(p->'payments') not between 1 and 10 then
    raise exception 'Pembayaran belum diisi' using errcode = '22023';
  end if;
  for pay in select * from jsonb_array_elements(p->'payments') loop
    if pay->>'method' not in ('CASH','QRIS','TRANSFER','EWALLET') then raise exception 'Metode bayar tidak valid' using errcode = '22023'; end if;
    if (pay->>'amount')::bigint <= 0 then raise exception 'Nominal bayar tidak valid' using errcode = '22023'; end if;
    if pay->>'method' in ('TRANSFER','EWALLET') and btrim(coalesce(pay->>'reference', '')) = '' then
      raise exception 'Isi referensi pembayaran %', case pay->>'method' when 'TRANSFER' then 'Transfer Bank' else 'E-Wallet' end using errcode = '22023';
    end if;
    if length(coalesce(pay->>'reference', '')) > 60 then raise exception 'Referensi terlalu panjang' using errcode = '22001'; end if;
    tendered := tendered + (pay->>'amount')::bigint;
  end loop;
  if tendered < total then raise exception 'Pembayaran kurang' using errcode = '22023'; end if;
end $$;

-- Nomor unik per toko; bila bentrok (mis. data perangkat terhapus) diberi akhiran & dicatat.
create or replace function app.unique_number(p_store uuid, p_number text, p_order uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := btrim(coalesce(p_number, ''));
begin
  if v !~ '^[A-Za-z0-9-]{3,40}$' then raise exception 'Nomor pesanan tidak valid' using errcode = '22023'; end if;
  if exists (select 1 from public.orders o where o.store_id = p_store and o.number = v and o.id <> p_order) then
    v := v || '-' || upper(substr(replace(p_order::text, '-', ''), 1, 4));
    perform app.add_review(p_store, 'NUMBER_COLLISION', null,
      'Nomor pesanan ' || p_number || ' sudah dipakai, diganti menjadi ' || v, jsonb_build_object('order_id', p_order));
  end if;
  return v;
end $$;

create or replace function app.valid_device(p_store uuid, p_device text) returns uuid
language sql stable security definer set search_path = '' as $$
  select d.id from public.devices d where d.id = nullif(p_device, '')::uuid and d.store_id = p_store and d.revoked_at is null
$$;

create or replace function app.write_items(p_order uuid, p_store uuid, p_items jsonb, p_with_discount boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.order_items where order_id = p_order;
  insert into public.order_items(order_id, store_id, product_id, product_name, category_id, category_name,
    unit_price, qty, modifiers_total, modifiers, discount, promo_name, line_total, note, sent_qty, sort_order)
  select p_order, p_store,
    nullif(x->>'product_id', '')::uuid,
    left(coalesce(x->>'product_name', '-'), 80),
    nullif(x->>'category_id', '')::uuid,
    left(coalesce(x->>'category_name', ''), 60),
    (x->>'unit_price')::bigint,
    (x->>'qty')::int,
    coalesce((x->>'modifiers_total')::bigint, 0),
    case when jsonb_typeof(x->'modifiers') = 'array' then x->'modifiers' else '[]'::jsonb end,
    case when p_with_discount then coalesce((x->>'discount')::bigint, 0) else 0 end,
    case when p_with_discount then nullif(x->>'promo_name', '') else null end,
    ((x->>'unit_price')::bigint + coalesce((x->>'modifiers_total')::bigint, 0)) * (x->>'qty')::int
      - case when p_with_discount then coalesce((x->>'discount')::bigint, 0) else 0 end,
    left(coalesce(x->>'note', ''), 120),
    least(greatest(coalesce((x->>'sent_qty')::int, 0), 0), (x->>'qty')::int),
    (ord - 1)::int
  from jsonb_array_elements(p_items) with ordinality as t(x, ord);
end $$;

-- Tiket dapur dari pesanan (id tiket dari klien -> idempoten).
create or replace function app.insert_ticket(p_order public.orders, p_ticket jsonb, p_cashier text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ticket is null or jsonb_typeof(p_ticket) <> 'object' then return; end if;
  if jsonb_typeof(p_ticket->'items') <> 'array' or jsonb_array_length(p_ticket->'items') = 0 then return; end if;
  insert into public.kitchen_tickets(id, store_id, order_id, order_number, table_no, customer_name, channel_name,
    cashier_name, note, items, is_addition, status, created_at, updated_at)
  values (coalesce(nullif(p_ticket->>'id', '')::uuid, gen_random_uuid()), p_order.store_id, p_order.id, p_order.number,
    p_order.table_no, p_order.customer_name, p_order.channel_name, p_cashier, p_order.note,
    (select jsonb_agg(jsonb_build_object(
        'name', left(coalesce(i->>'name', '-'), 80),
        'qty', greatest(1, coalesce((i->>'qty')::int, 1)),
        'modifiers', case when jsonb_typeof(i->'modifiers') = 'array' then i->'modifiers' else '[]'::jsonb end,
        'note', left(coalesce(i->>'note', ''), 120),
        'done', false))
     from jsonb_array_elements(p_ticket->'items') i),
    coalesce((p_ticket->>'is_addition')::boolean, false), 'NEW',
    app.client_time(p_ticket->>'created_at'), now())
  on conflict (id) do nothing;
end $$;

-- ---------------------------------------------------------------- simpan open bill
create or replace function public.save_open_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  v_id uuid := (p->>'id')::uuid;
  o public.orders;
  v_sub bigint;
  v_channel uuid;
begin
  perform app.validate_order(p, false);
  select coalesce(sum(((x->>'unit_price')::bigint + coalesce((x->>'modifiers_total')::bigint, 0)) * (x->>'qty')::int), 0)
    into v_sub from jsonb_array_elements(p->'items') x;
  select c.id into v_channel from public.channels c where c.id = nullif(p->>'channel_id', '')::uuid and c.store_id = me.store_id;

  select * into o from public.orders where id = v_id for update;
  if found then
    if o.store_id <> me.store_id then raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002'; end if;
    if o.status <> 'OPEN' then
      raise exception 'Pesanan % sudah %', o.number, case o.status when 'PAID' then 'lunas' else 'dibatalkan' end using errcode = '55000';
    end if;
    update public.orders set
      channel_id = v_channel, channel_name = app.text_in(p, 'channel_name', 40),
      customer_name = app.text_in(p, 'customer_name', 40), table_no = app.text_in(p, 'table_no', 10),
      note = app.text_in(p, 'note', 300), subtotal = v_sub, total = v_sub, updated_at = now(),
      shift_id = coalesce((select s.id from public.shifts s where s.id = nullif(p->>'shift_id', '')::uuid and s.store_id = me.store_id), o.shift_id)
    where id = v_id returning * into o;
  else
    insert into public.orders(id, store_id, device_id, number, status, channel_id, channel_name, customer_name, table_no, note,
      subtotal, total, created_at, cashier_id, cashier_name, shift_id, offline)
    values (v_id, me.store_id, app.valid_device(me.store_id, p->>'device_id'), app.unique_number(me.store_id, p->>'number', v_id),
      'OPEN', v_channel, app.text_in(p, 'channel_name', 40), app.text_in(p, 'customer_name', 40), app.text_in(p, 'table_no', 10),
      app.text_in(p, 'note', 300), v_sub, v_sub, app.client_time(p->>'created_at'), me.id, me.name,
      (select s.id from public.shifts s where s.id = nullif(p->>'shift_id', '')::uuid and s.store_id = me.store_id),
      coalesce((p->>'offline')::boolean, false))
    returning * into o;
  end if;
  perform app.write_items(o.id, me.store_id, p->'items', false);
  perform app.insert_ticket(o, p->'kitchen', me.name);
  return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status);
end $$;

-- ---------------------------------------------------------------- bayar
create or replace function public.pay_order(p jsonb) returns jsonb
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
      -- Sudah dibayar (mis. dikirim ulang saat sinkron): kembalikan apa adanya.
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

  -- Uang voucher yang ditolak (tidak ada di toko) -> total tetap dari kasir, catat untuk ditinjau.
  if nullif(p->>'voucher_id', '') is not null and v_voucher.id is null and coalesce((p->>'voucher_discount')::bigint, 0) > 0 then
    perform app.add_review(me.store_id, 'VOUCHER_INACTIVE', o.id, 'Voucher pada pesanan ' || o.number || ' tidak ditemukan');
  end if;

  perform app.write_items(o.id, me.store_id, p->'items', true);

  delete from public.order_discounts where order_id = o.id;
  insert into public.order_discounts(order_id, store_id, source, ref_id, name, amount)
  select o.id, me.store_id, d->>'source', nullif(d->>'ref_id', '')::uuid, left(coalesce(d->>'name', '-'), 80), (d->>'amount')::bigint
  from jsonb_array_elements(coalesce(p->'discounts', '[]'::jsonb)) d where (d->>'amount')::bigint > 0;

  -- Kembalian selalu diambil dari tunai lebih dulu -> catat nominal bersih per metode.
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

  -- Stok: transaksi tetap diterima walau stok minus (mis. dari mode offline), lalu dicatat untuk ditinjau.
  for r in
    select (x->>'product_id')::uuid as product_id, sum((x->>'qty')::int)::int as qty
    from jsonb_array_elements(p->'items') x where nullif(x->>'product_id', '') is not null group by 1
  loop
    update public.products set stock = stock - r.qty, updated_at = now()
      where id = r.product_id and store_id = me.store_id and track_stock
      returning stock, name into v_stock, v_name;
    if found then
      insert into public.stock_movements(store_id, product_id, product_name, delta, stock_after, reason, note, order_id, staff_name, created_at)
      values (me.store_id, r.product_id, v_name, -r.qty, v_stock, 'SALE', o.number, o.id, me.name, v_now);
      if v_stock < 0 then
        perform app.add_review(me.store_id, 'STOCK_NEGATIVE', o.id,
          'Stok ' || v_name || ' menjadi ' || v_stock || ' setelah pesanan ' || o.number,
          jsonb_build_object('product_id', r.product_id, 'stock', v_stock));
      end if;
    end if;
  end loop;

  -- Voucher: kuota tetap dipakai walau terlewati, lalu dicatat.
  if v_voucher.id is not null then
    update public.vouchers set used_count = used_count + 1 where id = v_voucher.id returning * into v_voucher;
    if v_voucher.quota is not null and v_voucher.used_count > v_voucher.quota then
      perform app.add_review(me.store_id, 'VOUCHER_QUOTA', o.id,
        'Voucher ' || v_voucher.code || ' melewati kuota (' || v_voucher.used_count || '/' || v_voucher.quota || ')');
    elsif not v_voucher.is_active then
      perform app.add_review(me.store_id, 'VOUCHER_INACTIVE', o.id, 'Voucher ' || v_voucher.code || ' dipakai saat tidak aktif');
    end if;
  end if;

  -- Harga berbeda dari katalog (mis. harga diubah saat kasir offline).
  select coalesce(jsonb_agg(jsonb_build_object('name', x->>'product_name', 'price', (x->>'unit_price')::bigint, 'catalog', cp)), '[]'::jsonb)
    into mismatch
  from jsonb_array_elements(p->'items') x
  cross join lateral (select app.catalog_price((x->>'product_id')::uuid, v_channel) as cp) c
  where nullif(x->>'product_id', '') is not null and c.cp is not null and c.cp <> (x->>'unit_price')::bigint;
  if jsonb_array_length(mismatch) > 0 then
    perform app.add_review(me.store_id, 'PRICE_MISMATCH', o.id, 'Harga di pesanan ' || o.number || ' berbeda dari katalog', jsonb_build_object('items', mismatch));
  end if;

  perform app.insert_ticket(o, p->'kitchen', me.name);
  return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'receipt_token', o.receipt_token, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------- batal (Admin/Owner)
create or replace function public.void_order(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  o public.orders;
  r record;
  v_stock int;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Isi alasan pembatalan' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_order and store_id = me.store_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002'; end if;
  if o.status = 'VOID' then return jsonb_build_object('id', o.id, 'status', o.status); end if;
  if o.status = 'PAID' then
    for r in select i.product_id, sum(i.qty)::int as qty from public.order_items i where i.order_id = o.id and i.product_id is not null group by 1 loop
      update public.products set stock = stock + r.qty, updated_at = now()
        where id = r.product_id and store_id = me.store_id and track_stock returning stock into v_stock;
      if found then
        insert into public.stock_movements(store_id, product_id, product_name, delta, stock_after, reason, note, order_id, staff_name)
        select me.store_id, r.product_id, pr.name, r.qty, v_stock, 'VOID', o.number, o.id, me.name from public.products pr where pr.id = r.product_id;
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

-- ---------------------------------------------------------------- shift (per perangkat)
create or replace function public.open_shift(p jsonb) returns public.shifts
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  v_device uuid := app.valid_device(me.store_id, p->>'device_id');
  s public.shifts;
begin
  if v_device is null then raise exception 'Perangkat belum terdaftar' using errcode = '28000'; end if;
  if coalesce((p->>'opening_cash')::bigint, -1) < 0 then raise exception 'Modal awal tidak valid' using errcode = '22023'; end if;
  select * into s from public.shifts where id = (p->>'id')::uuid;
  if found then
    if s.store_id <> me.store_id then raise exception 'Shift tidak ditemukan' using errcode = 'P0002'; end if;
    return s;
  end if;
  select * into s from public.shifts where device_id = v_device and closed_at is null;
  if found then return s; end if;
  insert into public.shifts(id, store_id, device_id, staff_id, staff_name, opened_at, opening_cash)
  values ((p->>'id')::uuid, me.store_id, v_device, me.id, me.name, app.client_time(p->>'opened_at'), (p->>'opening_cash')::bigint)
  returning * into s;
  return s;
end $$;

create or replace function public.shift_summary(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  s public.shifts;
  v jsonb;
begin
  select * into s from public.shifts where id = p_shift and store_id = me.store_id;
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
  select * into s from public.shifts where id = (p->>'id')::uuid and store_id = me.store_id for update;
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

-- ---------------------------------------------------------------- dapur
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
  where k.id = p_ticket and k.store_id = me.store_id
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
  select * into t from public.kitchen_tickets where id = p_ticket and store_id = me.store_id for update;
  if not found then raise exception 'Tiket tidak ditemukan' using errcode = 'P0002'; end if;
  if p_index < 0 or p_index >= jsonb_array_length(t.items) then return t; end if;
  update public.kitchen_tickets set
    items = jsonb_set(items, array[p_index::text, 'done'], to_jsonb(not coalesce((items->p_index->>'done')::boolean, false))),
    updated_at = now()
  where id = t.id returning * into t;
  return t;
end $$;

create or replace function public.set_sold_out(p_product uuid, p_sold_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.staff := app.require_staff('KITCHEN');
begin
  update public.products set sold_out = p_sold_out, updated_at = now() where id = p_product and store_id = me.store_id;
  if not found then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
end $$;

-- Nomor urut terakhir untuk awalan nomor perangkat (mis. INV261215-K1-).
create or replace function public.last_order_seq(p_prefix text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(max(nullif(regexp_replace(substr(o.number, length(p_prefix) + 1), '[^0-9].*$', ''), '')::int), 0)
  from public.orders o
  where o.store_id = (app.require_staff('CASHIER')).store_id and o.number like p_prefix || '%'
$$;

-- ---------------------------------------------------------------- profil sesi
create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.staff := app.current_staff();
begin
  if me.id is null then return null; end if;
  return jsonb_build_object(
    'staff', jsonb_build_object('id', me.id, 'name', me.name, 'role', me.role, 'isDefaultPin', me.is_default_pin),
    'store', (select jsonb_build_object('id', st.id, 'name', st.name, 'address', st.address, 'phone', st.phone,
                'timezone', st.timezone, 'settings', st.settings) from public.stores st where st.id = me.store_id));
end $$;

-- ---------------------------------------------------------------- server-only: perlindungan tebak PIN
create or replace function public.login_locked_until(p_device uuid, p_staff uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select la.locked_until from public.login_attempts la
  where la.device_id = p_device and la.staff_id = p_staff and la.locked_until > now()
$$;

-- Catat hasil percobaan PIN. 5 kali salah -> dikunci 30 dtk, berlipat tiap salah lagi, maks 15 menit.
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
  end if;
  return jsonb_build_object('failures', la.failures, 'attempts_left', greatest(0, 5 - la.failures), 'locked_until', la.locked_until);
end $$;

-- ---------------------------------------------------------------- hak eksekusi
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public','app') and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon', f.sig);
  end loop;
end $$;

grant execute on function public.save_open_order(jsonb), public.pay_order(jsonb), public.void_order(uuid, text),
  public.open_shift(jsonb), public.shift_summary(uuid), public.close_shift(jsonb),
  public.set_ticket_status(uuid, text), public.toggle_ticket_item(uuid, int), public.set_sold_out(uuid, boolean),
  public.last_order_seq(text), public.me()
  to authenticated;
revoke execute on function public.login_locked_until(uuid, uuid), public.login_record(uuid, uuid, boolean) from authenticated;
grant execute on function public.login_locked_until(uuid, uuid), public.login_record(uuid, uuid, boolean) to service_role;
-- Fungsi app.* lain hanya dipanggil dari dalam RPC (pemilik: postgres).
