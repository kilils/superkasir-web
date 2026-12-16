-- Sakelar Owner "Perangkat baru langsung bisa login" (mis. untuk demo di situs publik).
-- Saat aktif, browser baru terdaftar otomatis sebagai perangkat Kasir di cabang utama
-- (ditandai auto_registered) dan langsung ke layar PIN. Saat dimatikan, perangkat tamu dicabut.

alter table public.stores add column if not exists open_devices boolean not null default false;
alter table public.devices add column if not exists auto_registered boolean not null default false;

-- Catatan percobaan per alamat IP (di-hash): membatasi pendaftaran otomatis & tebakan PIN
-- dari perangkat tamu, karena batas per perangkat bisa diakali dengan membuat perangkat baru.
create table if not exists public.ip_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  kind text not null check (kind in ('PIN', 'AUTO_DEVICE')),
  ok boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists ip_attempts_lookup on public.ip_attempts (ip_hash, kind, at desc);

-- Hanya server (service_role). Tanpa policy = tertutup bagi klien.
alter table public.ip_attempts enable row level security;
revoke all on public.ip_attempts from anon, authenticated;
grant select, insert, delete on public.ip_attempts to service_role;
grant usage, select on sequence public.ip_attempts_id_seq to service_role;
