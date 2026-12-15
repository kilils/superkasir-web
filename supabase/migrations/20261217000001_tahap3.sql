-- Tahap 3: kelola menu & stok, add-on, tinjauan Owner, laporan & dasbor, struk digital, foto menu.

-- ---------------------------------------------------------------- batas ukuran pengaturan toko
-- Logo & gambar QRIS disimpan kecil (data URL) di pengaturan agar tetap tampil saat offline.
alter table public.stores add constraint stores_settings_size check (pg_column_size(settings) <= 600000);

-- ---------------------------------------------------------------- stok hanya lewat RPC
-- Kolom stok tidak bisa diubah langsung dari klien: setiap perubahan tercatat di stock_movements.
revoke insert, update on public.products from authenticated;
grant insert (id, store_id, category_id, name, description, price, sku, badge, image_url, is_active, track_stock,
              low_stock_threshold, sort_order, sold_out) on public.products to authenticated;
grant update (category_id, name, description, price, sku, badge, image_url, is_active, track_stock,
              low_stock_threshold, sort_order, sold_out, updated_at) on public.products to authenticated;

alter table public.products add constraint products_image_url_check
  check (image_url is null or (length(image_url) <= 500 and image_url ~ '^https?://'));
alter table public.products add constraint products_text_len_check
  check (length(description) <= 300 and length(sku) <= 40 and length(badge) <= 20);

-- ---------------------------------------------------------------- simpan menu (atomik)
-- p: {id?, category_id, name, description, price, sku, badge, image_url, is_active, track_stock,
--     low_stock_threshold, sold_out, initial_stock?, channel_prices:[{channel_id, price}], group_ids:[uuid]}
create or replace function public.save_product(p jsonb) returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_new boolean := not exists (select 1 from public.products where id = v_id);
  v_cat uuid := nullif(p->>'category_id', '')::uuid;
  v_price bigint := coalesce((p->>'price')::bigint, -1);
  v_init int := greatest(0, coalesce((p->>'initial_stock')::int, 0));
  pr public.products;
begin
  if btrim(coalesce(p->>'name', '')) = '' then raise exception 'Nama menu wajib diisi' using errcode = '22023'; end if;
  if v_price < 0 then raise exception 'Harga tidak valid' using errcode = '22023'; end if;
  if v_cat is not null and not exists (select 1 from public.categories where id = v_cat and store_id = me.store_id) then
    raise exception 'Kategori tidak ditemukan' using errcode = 'P0002';
  end if;
  if not v_new and not exists (select 1 from public.products where id = v_id and store_id = me.store_id) then
    raise exception 'Menu tidak ditemukan' using errcode = 'P0002';
  end if;

  insert into public.products as x (id, store_id, category_id, name, description, price, sku, badge, image_url, is_active,
    track_stock, stock, low_stock_threshold, sort_order, sold_out, updated_at)
  values (v_id, me.store_id, v_cat, app.text_in(p, 'name', 80), app.text_in(p, 'description', 300), v_price,
    app.text_in(p, 'sku', 40), app.text_in(p, 'badge', 20), nullif(btrim(coalesce(p->>'image_url', '')), ''),
    coalesce((p->>'is_active')::boolean, true), coalesce((p->>'track_stock')::boolean, false),
    case when coalesce((p->>'track_stock')::boolean, false) then v_init else 0 end,
    greatest(0, coalesce((p->>'low_stock_threshold')::int, 5)),
    coalesce((select max(sort_order) + 1 from public.products where store_id = me.store_id), 0),
    coalesce((p->>'sold_out')::boolean, false), now())
  on conflict (id) do update set
    category_id = excluded.category_id, name = excluded.name, description = excluded.description, price = excluded.price,
    sku = excluded.sku, badge = excluded.badge, image_url = excluded.image_url, is_active = excluded.is_active,
    track_stock = excluded.track_stock, low_stock_threshold = excluded.low_stock_threshold, sold_out = excluded.sold_out,
    updated_at = now()
  where x.store_id = me.store_id
  returning * into pr;

  if v_new and pr.track_stock and v_init > 0 then
    insert into public.stock_movements(store_id, product_id, product_name, delta, stock_after, reason, note, staff_name)
    values (me.store_id, pr.id, pr.name, v_init, v_init, 'ADJUST', 'Stok awal', me.name);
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

-- ---------------------------------------------------------------- simpan grup add-on (atomik)
-- p: {id?, name, min_select, max_select, is_active, options:[{id?, name, price, is_active}], product_ids?:[uuid]}
create or replace function public.save_modifier_group(p jsonb) returns public.modifier_groups
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_min int := greatest(0, coalesce((p->>'min_select')::int, 0));
  v_max int := greatest(0, coalesce((p->>'max_select')::int, 0));
  g public.modifier_groups;
  e jsonb;
  i int := 0;
  keep uuid[] := '{}';
  v_opt uuid;
begin
  if btrim(coalesce(p->>'name', '')) = '' then raise exception 'Nama grup wajib diisi' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p->'options', '[]'::jsonb)) = 0 then
    raise exception 'Tambahkan minimal 1 pilihan' using errcode = '22023';
  end if;
  if v_max > 0 and v_min > v_max then raise exception 'Minimal pilih melebihi maksimal' using errcode = '22023'; end if;
  if exists (select 1 from public.modifier_groups where id = v_id and store_id <> me.store_id) then
    raise exception 'Grup tidak ditemukan' using errcode = 'P0002';
  end if;

  insert into public.modifier_groups as x (id, store_id, name, min_select, max_select, sort_order, is_active)
  values (v_id, me.store_id, app.text_in(p, 'name', 40), v_min, v_max,
    coalesce((select max(sort_order) + 1 from public.modifier_groups where store_id = me.store_id), 0),
    coalesce((p->>'is_active')::boolean, true))
  on conflict (id) do update set name = excluded.name, min_select = excluded.min_select, max_select = excluded.max_select,
    is_active = excluded.is_active
  where x.store_id = me.store_id
  returning * into g;

  for e in select * from jsonb_array_elements(p->'options') loop
    if btrim(coalesce(e->>'name', '')) = '' then continue; end if;
    if coalesce((e->>'price')::bigint, 0) < 0 then raise exception 'Harga pilihan tidak valid' using errcode = '22023'; end if;
    v_opt := coalesce(nullif(e->>'id', '')::uuid, gen_random_uuid());
    insert into public.modifier_options as o (id, store_id, group_id, name, price, sort_order, is_active)
    values (v_opt, me.store_id, g.id, app.text_in(e, 'name', 40), coalesce((e->>'price')::bigint, 0), i,
      coalesce((e->>'is_active')::boolean, true))
    on conflict (id) do update set name = excluded.name, price = excluded.price, sort_order = excluded.sort_order,
      is_active = excluded.is_active
    where o.group_id = g.id;
    keep := keep || v_opt;
    i := i + 1;
  end loop;
  if i = 0 then raise exception 'Tambahkan minimal 1 pilihan' using errcode = '22023'; end if;
  delete from public.modifier_options where group_id = g.id and not (id = any(keep));

  if p ? 'product_ids' then
    delete from public.product_modifier_groups pmg where pmg.group_id = g.id
      and not (pmg.product_id = any(array(select jsonb_array_elements_text(p->'product_ids')::uuid)));
    insert into public.product_modifier_groups(product_id, group_id, store_id, sort_order)
    select pr.id, g.id, me.store_id, 99
    from jsonb_array_elements_text(p->'product_ids') t(pid)
    join public.products pr on pr.id = t.pid::uuid and pr.store_id = me.store_id
    on conflict do nothing;
  end if;
  return g;
end $$;

-- ---------------------------------------------------------------- penyesuaian stok
-- p_mode: RESTOCK (tambah), WASTE (kurangi: rusak/terbuang), ADJUST (set ke jumlah hasil hitung).
create or replace function public.adjust_stock(p_product uuid, p_mode text, p_qty int, p_note text default '')
returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  pr public.products;
  v_delta int;
begin
  if p_mode not in ('RESTOCK','WASTE','ADJUST') then raise exception 'Jenis perubahan stok tidak valid' using errcode = '22023'; end if;
  if p_qty is null or p_qty < 0 or p_qty > 1000000 then raise exception 'Jumlah tidak valid' using errcode = '22023'; end if;
  if p_mode <> 'ADJUST' and p_qty = 0 then raise exception 'Jumlah harus lebih dari 0' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Catatan terlalu panjang' using errcode = '22001'; end if;
  select * into pr from public.products where id = p_product and store_id = me.store_id for update;
  if not found then raise exception 'Menu tidak ditemukan' using errcode = 'P0002'; end if;
  if not pr.track_stock then raise exception 'Stok menu ini tidak dilacak' using errcode = '22023'; end if;
  v_delta := case p_mode when 'RESTOCK' then p_qty when 'WASTE' then -p_qty else p_qty - pr.stock end;
  if v_delta = 0 then return pr; end if;
  update public.products set stock = stock + v_delta, updated_at = now() where id = pr.id returning * into pr;
  insert into public.stock_movements(store_id, product_id, product_name, delta, stock_after, reason, note, staff_name)
  values (me.store_id, pr.id, pr.name, v_delta, pr.stock, p_mode, btrim(coalesce(p_note, '')), me.name);
  return pr;
end $$;

-- ---------------------------------------------------------------- tinjauan Owner
create or replace function public.resolve_review(p_id uuid, p_note text default '') returns public.review_items
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  r public.review_items;
begin
  update public.review_items set resolved_at = coalesce(resolved_at, now()), resolved_by = coalesce(resolved_by, me.name),
    details = details || jsonb_build_object('resolution_note', left(btrim(coalesce(p_note, '')), 200))
  where id = p_id and store_id = me.store_id
  returning * into r;
  if not found then raise exception 'Data tinjauan tidak ditemukan' using errcode = 'P0002'; end if;
  return r;
end $$;

-- ---------------------------------------------------------------- laporan penjualan
-- Tanggal mengikuti zona waktu toko. Transaksi dihitung saat lunas (paid_at).
create or replace function app.sales_report(p_store uuid, p_from date, p_to date) returns jsonb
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
    select * from public.orders where store_id = p_store and status = 'PAID' and paid_at >= t0 and paid_at < t1
  ), it as (
    select i.* from public.order_items i join o on o.id = i.order_id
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
    'void_count', (select count(*) from public.orders x where x.store_id = p_store and x.status = 'VOID'
                     and x.voided_at >= t0 and x.voided_at < t1),
    'void_total', coalesce((select sum(total) from public.orders x where x.store_id = p_store and x.status = 'VOID'
                     and x.paid_at is not null and x.voided_at >= t0 and x.voided_at < t1), 0),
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
    'products', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'total', total) order by total desc, qty desc)
              from (select product_name as name, sum(qty) as qty, sum(line_total) as total from it
                    group by 1 order by sum(line_total) desc, sum(qty) desc limit 100) q), '[]'::jsonb)
  ) into v;
  return v;
end $$;

create or replace function public.sales_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.staff := app.require_staff('ADMIN');
begin
  return app.sales_report(me.store_id, p_from, p_to);
end $$;

-- ---------------------------------------------------------------- dasbor Owner (pantau dari jauh)
create or replace function public.dashboard_live() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('ADMIN');
  tz text := coalesce((select timezone from public.stores where id = me.store_id), 'Asia/Jakarta');
  today date := (now() at time zone tz)::date;
begin
  return jsonb_build_object(
    'today', app.sales_report(me.store_id, today, today),
    'yesterday', (select jsonb_build_object('net_sales', coalesce(sum(total), 0), 'order_count', count(*))
                  from public.orders where store_id = me.store_id and status = 'PAID'
                    and paid_at >= (today - 1)::timestamp at time zone tz
                    and paid_at < (now() - interval '1 day')),
    'open_orders', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0))
                    from public.orders where store_id = me.store_id and status = 'OPEN'),
    'kitchen', (select jsonb_build_object(
                  'new', count(*) filter (where status = 'NEW'),
                  'cooking', count(*) filter (where status = 'COOKING'),
                  'ready', count(*) filter (where status = 'READY'))
                from public.kitchen_tickets where store_id = me.store_id and status in ('NEW','COOKING','READY')),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', s.id, 'staff_name', s.staff_name, 'opened_at', s.opened_at, 'opening_cash', s.opening_cash,
                  'device_name', d.name, 'device_code', d.code,
                  'sales', coalesce((select sum(o.total) from public.orders o where o.shift_id = s.id and o.status = 'PAID'), 0),
                  'cash', s.opening_cash + coalesce((select sum(pm.amount) from public.payments pm join public.orders o on o.id = pm.order_id
                             where o.shift_id = s.id and o.status = 'PAID' and pm.method = 'CASH'), 0),
                  'order_count', (select count(*) from public.orders o where o.shift_id = s.id and o.status = 'PAID'))
                order by s.opened_at)
               from public.shifts s left join public.devices d on d.id = s.device_id
               where s.store_id = me.store_id and s.closed_at is null), '[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', stock, 'threshold', low_stock_threshold)
                  order by stock, name)
               from public.products where store_id = me.store_id and is_active and track_stock and stock <= low_stock_threshold), '[]'::jsonb),
    'reviews_pending', (select count(*) from public.review_items where store_id = me.store_id and resolved_at is null),
    'generated_at', now()
  );
end $$;

-- ---------------------------------------------------------------- struk digital (dibaca server, bukan klien)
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
    'store', (select jsonb_build_object('name', st.name, 'address', st.address, 'phone', st.phone, 'timezone', st.timezone,
        'receiptHeader', coalesce(st.settings->>'receiptHeader', ''), 'receiptFooter', coalesce(st.settings->>'receiptFooter', ''),
        'logoUrl', st.settings->>'logoUrl', 'servicePercent', coalesce((st.settings->>'servicePercent')::numeric, 0),
        'taxName', coalesce(st.settings->>'taxName', 'Pajak'), 'taxPercent', coalesce((st.settings->>'taxPercent')::numeric, 0))
      from public.stores st where st.id = o.store_id)
  );
end $$;

-- ---------------------------------------------------------------- hak eksekusi
revoke all on function public.save_product(jsonb), public.save_modifier_group(jsonb), public.adjust_stock(uuid, text, int, text),
  public.resolve_review(uuid, text), public.sales_report(date, date), public.dashboard_live(), public.receipt_by_token(text),
  app.sales_report(uuid, date, date) from public, anon;
grant execute on function public.save_product(jsonb), public.save_modifier_group(jsonb), public.adjust_stock(uuid, text, int, text),
  public.resolve_review(uuid, text), public.sales_report(date, date), public.dashboard_live() to authenticated;
revoke execute on function public.receipt_by_token(text) from authenticated;
grant execute on function public.receipt_by_token(text) to service_role;

create index if not exists orders_store_voided_idx on public.orders(store_id, voided_at) where status = 'VOID';
create index if not exists review_items_pending_idx on public.review_items(store_id) where resolved_at is null;

-- ---------------------------------------------------------------- foto menu (Supabase Storage)
-- Bucket publik "media"; tiap toko hanya menulis di foldernya sendiri: <store_id>/<file>. Admin+.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media', 'media', true, 1048576, array['image/webp','image/jpeg','image/png'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

    execute $p$create policy media_select on storage.objects for select to authenticated
      using (bucket_id = 'media' and (storage.foldername(name))[1] = (select app.current_store_id())::text)$p$;
    execute $p$create policy media_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select app.current_store_id())::text
                  and (select app.has_role('ADMIN')))$p$;
    execute $p$create policy media_update on storage.objects for update to authenticated
      using (bucket_id = 'media' and (storage.foldername(name))[1] = (select app.current_store_id())::text
             and (select app.has_role('ADMIN')))$p$;
    execute $p$create policy media_delete on storage.objects for delete to authenticated
      using (bucket_id = 'media' and (storage.foldername(name))[1] = (select app.current_store_id())::text
             and (select app.has_role('ADMIN')))$p$;
  end if;
end $$;
