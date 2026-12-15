-- Tahap 2: open bill dari kasir, konflik transaksi offline, realtime pesanan.

-- ---------------------------------------------------------------- jenis tinjauan baru
alter table public.review_items drop constraint review_items_kind_check;
alter table public.review_items add constraint review_items_kind_check check (kind in (
  'STOCK_NEGATIVE','VOUCHER_QUOTA','VOUCHER_INACTIVE','NUMBER_COLLISION','PAID_AFTER_VOID','PRICE_MISMATCH',
  'DOUBLE_PAYMENT','OPEN_ORDER_CONFLICT','OTHER'));

-- ---------------------------------------------------------------- bayar: deteksi bayar ganda
-- Fungsi lama menjadi inti; pembungkus baru mencatat bila pesanan yang sudah lunas
-- dibayar lagi dari perangkat/waktu lain (mis. dua kasir offline menagih open bill yang sama).
alter function public.pay_order(jsonb) rename to pay_order_core;
alter function public.pay_order_core(jsonb) set schema app;
revoke all on function app.pay_order_core(jsonb) from public, anon, authenticated;

create or replace function public.pay_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
  v_paid_at timestamptz;
  v_res jsonb;
  v_existed boolean;
begin
  select * into o from public.orders where id = nullif(p->>'id', '')::uuid and store_id = me.store_id;
  v_existed := found;
  v_res := app.pay_order_core(p);
  if v_existed and o.status = 'PAID' and (v_res->>'duplicate')::boolean then
    v_paid_at := app.client_time(p->>'paid_at');
    -- Kiriman ulang dari perangkat yang sama membawa paid_at yang sama -> bukan bayar ganda.
    if abs(extract(epoch from (v_paid_at - o.paid_at))) > 2 then
      perform app.add_review(me.store_id, 'DOUBLE_PAYMENT', o.id,
        'Pesanan ' || o.number || ' dibayar lagi oleh ' || me.name || ' padahal sudah lunas. Periksa apakah uang perlu dikembalikan.',
        jsonb_build_object('total', p->'total', 'payments', p->'payments', 'paid_at', p->'paid_at', 'cashier', me.name));
    end if;
  end if;
  return v_res;
end $$;

-- ---------------------------------------------------------------- simpan open bill: konflik offline
alter function public.save_open_order(jsonb) rename to save_open_order_core;
alter function public.save_open_order_core(jsonb) set schema app;
revoke all on function app.save_open_order_core(jsonb) from public, anon, authenticated;

create or replace function public.save_open_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
begin
  select * into o from public.orders where id = nullif(p->>'id', '')::uuid and store_id = me.store_id;
  -- Perubahan dari mode offline untuk pesanan yang sudah lunas/batal: jangan ditolak diam-diam, catat.
  if found and o.status <> 'OPEN' and coalesce((p->>'offline')::boolean, false) then
    perform app.add_review(me.store_id, 'OPEN_ORDER_CONFLICT', o.id,
      'Perubahan offline untuk pesanan ' || o.number || ' tidak diterapkan karena pesanan sudah '
        || case o.status when 'PAID' then 'lunas' else 'dibatalkan' end || '.',
      jsonb_build_object('items', p->'items', 'kitchen', p->'kitchen', 'cashier', me.name));
    return jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'conflict', true);
  end if;
  return app.save_open_order_core(p);
end $$;

-- ---------------------------------------------------------------- batalkan open bill (kasir)
-- Pesanan yang belum dibayar boleh dibatalkan kasir. Pesanan lunas tetap lewat void_order (Admin).
create or replace function public.cancel_open_order(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.require_staff('CASHIER');
  o public.orders;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Isi alasan pembatalan' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_order and store_id = me.store_id for update;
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

-- ---------------------------------------------------------------- hak eksekusi
revoke all on function public.pay_order(jsonb), public.save_open_order(jsonb), public.cancel_open_order(uuid, text)
  from public, anon;
grant execute on function public.pay_order(jsonb), public.save_open_order(jsonb), public.cancel_open_order(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------- realtime
-- Daftar pesanan terbuka di semua kasir ikut berubah seketika (RLS tetap berlaku per pengguna).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'orders') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

-- Layar dapur hanya memuat tiket aktif & yang baru selesai.
create index if not exists kitchen_tickets_active_idx on public.kitchen_tickets(store_id, status, created_at);
