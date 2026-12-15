-- Data awal toko (menu sama dengan aplikasi Android) & setup pertama.

create or replace function app.seed_catalog(p_store uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g_paket uuid; g_pedas uuid; g_extra uuid; g_sambal uuid; g_saji uuid;
  c_minum uuid;
  ayam uuid; komplit uuid; teh uuid;

begin
  if exists (select 1 from public.categories where store_id = p_store) then return; end if;

  insert into public.channels(store_id, name, markup_percent, round_to, sort_order, is_active) values
    (p_store, 'Dine In', 0, 0, 0, true),
    (p_store, 'Take Away', 0, 0, 1, true),
    (p_store, 'GrabFood', 20, 500, 2, true),
    (p_store, 'GoFood', 20, 500, 3, true),
    (p_store, 'ShopeeFood', 20, 500, 4, false);

  insert into public.modifier_groups(store_id, name, min_select, max_select, sort_order) values (p_store, 'Minuman Paket', 1, 1, 0) returning id into g_paket;
  insert into public.modifier_groups(store_id, name, min_select, max_select, sort_order) values (p_store, 'Level Pedas', 0, 1, 1) returning id into g_pedas;
  insert into public.modifier_groups(store_id, name, min_select, max_select, sort_order) values (p_store, 'Extra', 0, 0, 2) returning id into g_extra;
  insert into public.modifier_groups(store_id, name, min_select, max_select, sort_order) values (p_store, 'Ekstra Sambal', 0, 0, 3) returning id into g_sambal;
  insert into public.modifier_groups(store_id, name, min_select, max_select, sort_order) values (p_store, 'Penyajian', 1, 1, 4) returning id into g_saji;

  insert into public.modifier_options(store_id, group_id, name, price, sort_order)
  select p_store, g, n, pr, o from (values
    (g_paket, 'Es Teh', 0, 0), (g_paket, 'Teh Hangat', 0, 1),
    (g_pedas, 'Tidak Pedas', 0, 0), (g_pedas, 'Level 1', 0, 1), (g_pedas, 'Level 2', 0, 2),
    (g_pedas, 'Level 3', 0, 3), (g_pedas, 'Level 4', 0, 4), (g_pedas, 'Level 5', 0, 5),
    (g_extra, 'Keju Mozzarella', 6000, 0), (g_extra, 'Keju Cheddar', 4000, 1), (g_extra, 'Telur Dadar', 5000, 2),
    (g_extra, 'Telur Ceplok', 5000, 3), (g_extra, 'Terong Crispy', 5000, 4), (g_extra, 'Kol Goreng Mentega', 5000, 5),
    (g_sambal, 'Sambal Geprek Ori', 4000, 0), (g_sambal, 'Sambal Balado Gurih', 4000, 1),
    (g_saji, 'Es', 0, 0), (g_saji, 'Hangat', 0, 1)
  ) as v(g, n, pr, o);

  -- Kategori & menu: (kategori, warna, [nama, harga, badge, grup...])
  drop table if exists pg_temp._seed;
  create temporary table _seed(cat text, color text, cat_order int, name text, price bigint, badge text, groups uuid[], ord int) on commit drop;
  insert into _seed values
    ('Paket Geprek Hemat', '#B3261E', 0, 'Paket Hemat Ayam Biasa', 17000, '', array[g_paket,g_pedas,g_extra,g_sambal], 0),
    ('Paket Geprek Hemat', '#B3261E', 0, 'Paket Hemat Ayam Cheddar', 19000, '', array[g_paket,g_pedas,g_extra,g_sambal], 1),
    ('Paket Geprek Hemat', '#B3261E', 0, 'Paket Hemat Ayam Mozzarella', 21000, '', array[g_paket,g_pedas,g_extra,g_sambal], 2),
    ('Paket Geprek Indomie', '#D84315', 1, 'Paket Indomie Biasa', 20000, '', array[g_paket,g_pedas,g_extra,g_sambal], 0),
    ('Paket Geprek Indomie', '#D84315', 1, 'Paket Indomie Cheddar', 22000, '', array[g_paket,g_pedas,g_extra,g_sambal], 1),
    ('Paket Geprek Indomie', '#D84315', 1, 'Paket Indomie Mozzarella', 25000, '', array[g_paket,g_pedas,g_extra,g_sambal], 2),
    ('Paket Indomie Pedas BBQ', '#8E2C0E', 2, 'Paket Indomie Pedas BBQ', 22000, '', array[g_paket,g_pedas,g_extra,g_sambal], 0),
    ('Paket Indomie Pedas BBQ', '#8E2C0E', 2, 'Paket Indomie Pedas BBQ Cheddar', 24000, '', array[g_paket,g_pedas,g_extra,g_sambal], 1),
    ('Paket Indomie Pedas BBQ', '#8E2C0E', 2, 'Paket Indomie Pedas BBQ Mozzarella', 26000, '', array[g_paket,g_pedas,g_extra,g_sambal], 2),
    ('Paket Komplit', '#6D1B1B', 3, 'Paket Komplit', 22000, 'Best Seller', array[g_paket,g_pedas,g_extra,g_sambal], 0),
    ('Paket Komplit', '#6D1B1B', 3, 'Paket Komplit Mozzarella', 25000, '', array[g_paket,g_pedas,g_extra,g_sambal], 1),
    ('Paket Komplit', '#6D1B1B', 3, 'Paket Komplit Pedas BBQ', 24000, '', array[g_paket,g_pedas,g_extra,g_sambal], 2),
    ('Paket Komplit', '#6D1B1B', 3, 'Paket Komplit Pedas BBQ Mozzarella', 28000, '', array[g_paket,g_pedas,g_extra,g_sambal], 3),
    ('A La Carte', '#C77700', 4, 'Nasi Putih', 3000, '', array[]::uuid[], 0),
    ('A La Carte', '#C77700', 4, 'Indomie Goreng', 6000, '', array[g_pedas,g_extra,g_sambal], 1),
    ('A La Carte', '#C77700', 4, 'Indomie Goreng Keju Cheddar', 8000, '', array[g_pedas,g_extra,g_sambal], 2),
    ('A La Carte', '#C77700', 4, 'Indomie Goreng Pedas BBQ', 8000, '', array[g_pedas,g_extra,g_sambal], 3),
    ('A La Carte', '#C77700', 4, 'Ayam Geprek', 10000, '', array[g_pedas,g_extra,g_sambal], 4),
    ('A La Carte', '#C77700', 4, 'Ayam Geprek Keju Cheddar', 13000, '', array[g_pedas,g_extra,g_sambal], 5),
    ('A La Carte', '#C77700', 4, 'Ayam Geprek Mozzarella', 15000, '', array[g_pedas,g_extra,g_sambal], 6),
    ('Extra', '#E0A100', 5, 'Keju Mozzarella', 6000, '', array[]::uuid[], 0),
    ('Extra', '#E0A100', 5, 'Keju Cheddar', 4000, '', array[]::uuid[], 1),
    ('Extra', '#E0A100', 5, 'Telur Dadar', 5000, '', array[]::uuid[], 2),
    ('Extra', '#E0A100', 5, 'Telur Ceplok', 5000, '', array[]::uuid[], 3),
    ('Extra', '#E0A100', 5, 'Terong Crispy', 5000, '', array[]::uuid[], 4),
    ('Extra', '#E0A100', 5, 'Kol Goreng Mentega', 5000, '', array[]::uuid[], 5),
    ('Mimik-nya', '#00796B', 6, 'Teh', 2000, '', array[g_saji], 0),
    ('Mimik-nya', '#00796B', 6, 'Jeruk', 3000, '', array[g_saji], 1),
    ('Mimik-nya', '#00796B', 6, 'Aneka Kopi', 3000, '', array[]::uuid[], 2),
    ('Mimik-nya', '#00796B', 6, 'Drink Beng-Beng', 5000, '', array[]::uuid[], 3),
    ('Mimik-nya', '#00796B', 6, 'Nutrisari', 3000, '', array[]::uuid[], 4),
    ('Mimik-nya', '#00796B', 6, 'Chocolatos', 3000, '', array[g_saji], 5),
    ('Ekstra Sambal', '#C62828', 7, 'Sambal Geprek Ori', 4000, '', array[]::uuid[], 0),
    ('Ekstra Sambal', '#C62828', 7, 'Sambal Balado Gurih', 4000, '', array[]::uuid[], 1);

  insert into public.categories(store_id, name, color, sort_order)
  select distinct p_store, cat, color, cat_order from _seed;

  insert into public.products(store_id, category_id, name, price, badge, sort_order)
  select p_store, ca.id, s.name, s.price, s.badge, s.ord
  from _seed s join public.categories ca on ca.store_id = p_store and ca.name = s.cat;

  insert into public.product_modifier_groups(product_id, group_id, store_id, sort_order)
  select pr.id, g.gid, p_store, (g.ord - 1)::int
  from _seed s
  join public.categories ca on ca.store_id = p_store and ca.name = s.cat
  join public.products pr on pr.store_id = p_store and pr.category_id = ca.id and pr.name = s.name
  cross join lateral unnest(s.groups) with ordinality as g(gid, ord);

  -- Contoh promo & voucher (nonaktif, tinggal diaktifkan).
  select pr.id into ayam from public.products pr where pr.store_id = p_store and pr.name = 'Ayam Geprek';
  select pr.id into komplit from public.products pr where pr.store_id = p_store and pr.name = 'Paket Komplit';
  select pr.id into teh from public.products pr where pr.store_id = p_store and pr.name = 'Teh';
  select ca.id into c_minum from public.categories ca where ca.store_id = p_store and ca.name = 'Mimik-nya';

  insert into public.promos(store_id, name, description, type, scope, value, special_price, min_purchase, max_discount,
      days_mask, start_minute, end_minute, target_ids, buy_product_id, buy_qty, get_product_id, get_qty, is_active) values
    (p_store, 'Jumat Berkah', 'Ayam Geprek cuma 8 ribu setiap Jumat', 'SPECIAL_PRICE', 'PRODUCT', 0, 8000, 0, null,
      16, null, null, array[ayam], null, 1, null, 1, false),
    (p_store, 'Happy Hour Mimik', 'Diskon 50% semua minuman jam 14.00-16.00', 'PERCENT', 'CATEGORY', 50, null, 0, null,
      127, 840, 960, array[c_minum], null, 1, null, 1, false),
    (p_store, 'Beli 2 Komplit Gratis Teh', 'Setiap beli 2 Paket Komplit gratis 1 Teh', 'BUY_X_GET_Y', 'PRODUCT', 0, null, 0, null,
      127, null, null, '{}', komplit, 2, teh, 1, false),
    (p_store, 'Diskon Weekend 10%', 'Diskon 10% min. belanja 50 ribu (maks 15 ribu) Sabtu-Minggu', 'PERCENT', 'ORDER', 10, null, 50000, 15000,
      96, null, null, '{}', null, 1, null, 1, false);

  insert into public.vouchers(store_id, code, name, type, value, min_purchase, max_discount, quota, stackable, is_active) values
    (p_store, 'HEMAT10', 'Hemat 10%', 'PERCENT', 10, 30000, 10000, 100, false, false),
    (p_store, 'SOFIAH5K', 'Potongan 5 ribu', 'AMOUNT', 5000, 40000, null, null, true, false);
  drop table pg_temp._seed;
end $$;

-- Setup pertama (hanya server/service_role). Toko tunggal untuk saat ini:
-- bila toko sudah ada tapi belum punya Owner (setup sebelumnya gagal di tengah), toko itu dipakai lagi.
create or replace function public.setup_store(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  lock table public.stores in exclusive mode;
  select st.id into v_store from public.stores st order by st.created_at limit 1;
  if v_store is not null then
    if exists (select 1 from public.staff s where s.store_id = v_store and s.role = 'OWNER') then
      raise exception 'Toko sudah disiapkan' using errcode = '55000';
    end if;
  else
    insert into public.stores(name, address, phone, settings)
    values (coalesce(nullif(btrim(p->>'name'), ''), 'Ayam Warkop Sofiah'),
            coalesce(p->>'address', 'Cibinong, Bogor'),
            coalesce(p->>'phone', 'WA 0878-2175-8085'),
            jsonb_build_object('receiptFooter', E'Terima kasih, selamat menikmati!\nIG @ayamwarkopsofiah'))
    returning id into v_store;
  end if;
  perform app.seed_catalog(v_store);
  return v_store;
end $$;

revoke all on function app.seed_catalog(uuid), public.setup_store(jsonb) from public, anon, authenticated;
grant execute on function public.setup_store(jsonb) to service_role;
grant execute on function app.seed_catalog(uuid) to service_role;
