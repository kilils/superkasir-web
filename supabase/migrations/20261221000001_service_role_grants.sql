-- Hak akses eksplisit untuk service_role (server Nitro / secret key).
--
-- Project Supabase baru tidak lagi memberi service_role hak SELECT/INSERT/UPDATE/DELETE
-- secara otomatis pada tabel buatan migrasi (default privileges hanya TRUNCATE, REFERENCES,
-- TRIGGER, MAINTAIN). Supabase lokal (CLI) masih memberi semuanya, sehingga masalah ini tidak
-- terlihat di tes lokal. Akibatnya di produksi: "permission denied for table staff" (403).

grant usage on schema public to service_role;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'audit_log'
  loop
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Log audit tetap hanya-tambah (lihat tahap4a).
grant select, insert on public.audit_log to service_role;

grant usage, select, update on all sequences in schema public to service_role;

-- Tabel & sequence dari migrasi berikutnya ikut mendapat hak yang sama.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select, update on sequences to service_role;
