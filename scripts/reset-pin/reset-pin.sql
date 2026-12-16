-- SuperKasir: kembalikan PIN SEMUA pengguna ke PIN bawaan (darurat, mis. PIN Owner diganti orang lain).
-- Jalankan lewat scripts/reset-pin/reset-pin.sh (Linux/Mac) atau reset-pin.ps1 (Windows). Butuh Docker.
--
-- PIN bawaan: Owner 1234 · Admin 2222 · Kasir 1111 · Dapur 3333
-- Hash di bawah = scrypt dari PIN bawaan tersebut (format sama dengan server/utils/crypto.ts).
-- PIN bawaan bukan rahasia, jadi hash-nya aman ditulis di sini. Diperiksa tes tests/unit/resetPin.test.ts.
--
-- Yang dilakukan (satu transaksi; gagal = tidak ada yang berubah):
--   1. PIN semua pengguna -> PIN bawaan, ditandai "PIN belum diganti"
--   2. Hitungan salah PIN & kuncian dihapus
--   3. Semua yang sedang masuk dikeluarkan (sesi dicabut; akun email Owner TIDAK dihapus)
--   4. Dicatat di Log Aktivitas
-- Variabel psql opsional: -v store=<uuid toko> untuk satu toko saja (bawaan: semua toko).

\set ON_ERROR_STOP on
\if :{?store}
\else
  \set store ''
\endif

begin;

create temp table _reset on commit drop as
select s.id, s.store_id, s.name, s.role, s.auth_user_id,
       case s.role when 'OWNER' then '1234' when 'ADMIN' then '2222' when 'CASHIER' then '1111' when 'KITCHEN' then '3333' end as pin_bawaan
from public.staff s
where nullif(:'store', '') is null or s.store_id = nullif(:'store', '')::uuid;

select count(*) = 0 as kosong from _reset \gset
\if :kosong
  \echo 'Tidak ada pengguna yang cocok. Tidak ada yang diubah.'
  rollback;
  \quit
\endif

update public.staff s set
  pin_hash = case s.role
    when 'OWNER'   then 'scrypt$16384$8$1$-iLRXCWP0mkxHoHBS37ZLA$-vocf2wxfK0KdlOTzAOR7kBh7grUR7Loiqx2ExshViI'
    when 'ADMIN'   then 'scrypt$16384$8$1$u1ZpXBx9Hmj0cezw9j1wQw$eNx6MvVfRHIjqqJueecenTk6iuDn_Jkq6K2CUkwJmlI'
    when 'CASHIER' then 'scrypt$16384$8$1$EaBEIa3yxOyxGvODTHzQqQ$XDFkgxUo7Fqzg20oNNHsI75zByahAbwn7O68zpJgqFg'
    when 'KITCHEN' then 'scrypt$16384$8$1$fBq9dvzNoxxUDxXbW6wFnQ$9bI29fi8fCIo8K7iqCQ64syKBRUVwN6i05NZvJoQOfs'
  end,
  is_default_pin = true
where s.id in (select id from _reset);

delete from public.login_attempts where staff_id in (select id from _reset);
delete from public.staff_sessions where staff_id in (select id from _reset);

-- Keluarkan semua sesi (refresh token ikut terhapus). Akun sesi staf (staf-…@superkasir.invalid)
-- dilepas & dihapus; dibuat lagi otomatis saat staf masuk dengan PIN. Akun Owner (email asli) tetap.
delete from auth.sessions where user_id in (select auth_user_id from _reset where auth_user_id is not null);
update public.staff set auth_user_id = null where id in (select id from _reset where role <> 'OWNER');
delete from auth.users
where id in (select auth_user_id from _reset where role <> 'OWNER' and auth_user_id is not null)
  and email like 'staf-%@superkasir.invalid';

insert into public.audit_log(store_id, staff_name, action, summary, details)
select store_id, 'Skrip database', 'PIN_RECOVERY',
       'Semua PIN dikembalikan ke PIN bawaan lewat skrip database (' || count(*) || ' pengguna)',
       jsonb_build_object('via', 'reset-pin.sql', 'staff', jsonb_agg(name order by name))
from _reset group by store_id;

\echo ''
\echo 'PIN berhasil dikembalikan ke PIN bawaan:'
select st.name as toko, r.name as nama,
       case r.role when 'OWNER' then 'Owner' when 'ADMIN' then 'Admin' when 'CASHIER' then 'Kasir' else 'Dapur' end as peran,
       r.pin_bawaan
from _reset r join public.stores st on st.id = r.store_id
order by st.name, case r.role when 'OWNER' then 0 when 'ADMIN' then 1 when 'CASHIER' then 2 else 3 end, r.name;

commit;
\echo 'Selesai. Semua pengguna sudah dikeluarkan. Segera ganti PIN Owner (Lainnya > Ganti PIN) dan PIN staf (Pengguna).'
