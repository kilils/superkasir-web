-- Hak akses: RLS per toko + peran staf. Klien (role "authenticated") hanya bisa
-- membaca data tokonya sendiri; semua penulisan transaksi lewat fungsi RPC.

-- ---------------------------------------------------------------- fungsi bantu
create or replace function app.role_level(r text) returns int
language sql immutable set search_path = '' as $$
  select case r when 'OWNER' then 3 when 'ADMIN' then 2 when 'CASHIER' then 1 when 'KITCHEN' then 0 else -1 end
$$;

-- Staf yang sedang login (berdasarkan auth.uid()). Null bila bukan staf aktif.
create or replace function app.current_staff() returns public.staff
language sql stable security definer set search_path = '' as $$
  select s.* from public.staff s
  join public.stores st on st.id = s.store_id
  where s.auth_user_id = auth.uid() and s.is_active
  limit 1
$$;

create or replace function app.current_store_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.store_id from public.staff s where s.auth_user_id = auth.uid() and s.is_active limit 1
$$;

create or replace function app.has_role(min_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.role_level((select s.role from public.staff s
     where s.auth_user_id = auth.uid() and s.is_active limit 1)) >= app.role_level(min_role), false)
$$;

-- Untuk dipakai di dalam RPC: staf aktif dengan peran minimal, atau error.
create or replace function app.require_staff(min_role text) returns public.staff
language plpgsql stable security definer set search_path = '' as $$
declare me public.staff;
begin
  me := app.current_staff();
  if me.id is null then
    raise exception 'Sesi tidak valid. Silakan masuk lagi.' using errcode = '28000';
  end if;
  if app.role_level(me.role) < app.role_level(min_role) then
    raise exception 'Akses ditolak untuk peran ini' using errcode = '42501';
  end if;
  return me;
end $$;

revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;
revoke all on all functions in schema app from public;
grant execute on function app.role_level(text), app.current_staff(), app.current_store_id(),
  app.has_role(text), app.require_staff(text) to authenticated, service_role;

-- ---------------------------------------------------------------- grants dasar
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, public;

-- Semua tabel: RLS aktif.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- toko
grant select, update (name, address, phone, settings) on public.stores to authenticated;
create policy stores_select on public.stores for select to authenticated
  using (id = (select app.current_store_id()));
create policy stores_update on public.stores for update to authenticated
  using (id = (select app.current_store_id()) and (select app.has_role('ADMIN')))
  with check (id = (select app.current_store_id()));

-- ---------------------------------------------------------------- staf (tanpa hash PIN)
grant select (id, store_id, name, role, is_active, is_default_pin, sort_order, created_at) on public.staff to authenticated;
create policy staff_select on public.staff for select to authenticated
  using (store_id = (select app.current_store_id()));

-- devices & login_attempts: hanya server (service_role). Tanpa policy = tertutup.

-- ---------------------------------------------------------------- katalog: baca semua staf, ubah Admin+
do $$
declare t text;
begin
  foreach t in array array['categories','products','channels','product_channel_prices','modifier_groups',
                           'modifier_options','product_modifier_groups','promos','vouchers'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (store_id = (select app.current_store_id()))$p$, t);
    execute format($p$create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$I for update to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')))
      with check (store_id = (select app.current_store_id()))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')))$p$, t);
  end loop;
end $$;

-- ---------------------------------------------------------------- transaksi: baca Kasir+, tulis via RPC
do $$
declare t text;
begin
  foreach t in array array['orders','order_items','order_discounts','payments','shifts'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (store_id = (select app.current_store_id()) and (select app.has_role('CASHIER')))$p$, t);
  end loop;
end $$;

grant select on public.stock_movements to authenticated;
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')));

grant select on public.kitchen_tickets to authenticated;
create policy kitchen_tickets_select on public.kitchen_tickets for select to authenticated
  using (store_id = (select app.current_store_id()));

grant select on public.review_items to authenticated;
create policy review_items_select on public.review_items for select to authenticated
  using (store_id = (select app.current_store_id()) and (select app.has_role('ADMIN')));

-- Realtime (dapur & status menu habis). RLS tetap berlaku.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.kitchen_tickets, public.products;
  end if;
end $$;
