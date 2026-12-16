#!/usr/bin/env bash
# Kembalikan PIN semua pengguna SuperKasir ke PIN bawaan (Owner 1234, Admin 2222, Kasir 1111, Dapur 3333).
# Butuh: Docker. Tidak perlu memasang psql/Node.
#
#   ./scripts/reset-pin/reset-pin.sh                      # ditanya alamat database
#   DATABASE_URL='postgresql://...' ./scripts/reset-pin/reset-pin.sh
#   ./scripts/reset-pin/reset-pin.sh --store <uuid-toko>  # satu toko saja
#   ./scripts/reset-pin/reset-pin.sh --yes                # tanpa konfirmasi
#
# Alamat database: Supabase > tombol "Connect" > Session pooler (port 5432), ganti [YOUR-PASSWORD].
set -euo pipefail
cd "$(dirname "$0")"

IMAGE="${PG_IMAGE:-postgres:17-alpine}"  # mis. PG_IMAGE=public.ecr.aws/docker/library/postgres:17-alpine
STORE=""
YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --store) STORE="${2:-}"; shift 2 ;;
    --yes|-y) YES=1; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Opsi tidak dikenal: $1" >&2; exit 2 ;;
  esac
done

command -v docker >/dev/null 2>&1 || { echo "Docker belum terpasang." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker belum berjalan. Nyalakan Docker (Docker Desktop) dulu." >&2; exit 1; }

if [ -z "${DATABASE_URL:-}" ]; then
  echo "Alamat database (Supabase > Connect > Session pooler), tidak tampil saat diketik:"
  read -rs DATABASE_URL; echo
fi
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) echo "Alamat database harus diawali postgresql://" >&2; exit 2 ;;
esac

# Database di komputer ini (mis. Supabase lokal): container perlu jaringan host.
NET=()
case "$DATABASE_URL" in *@localhost*|*@127.0.0.1*) NET=(--network host) ;; esac

echo
echo "PIN SEMUA pengguna${STORE:+ toko $STORE} akan dikembalikan ke PIN bawaan dan semua yang sedang masuk dikeluarkan."
if [ "$YES" -ne 1 ]; then
  read -rp "Ketik RESET untuk melanjutkan: " ok
  [ "$ok" = "RESET" ] || { echo "Dibatalkan."; exit 1; }
fi

# Alamat database lewat env (bukan argumen) agar tidak terlihat di daftar proses.
docker run --rm -i "${NET[@]}" -e DATABASE_URL="$DATABASE_URL" -e PGCONNECT_TIMEOUT=15 "$IMAGE" \
  sh -c 'exec psql "$DATABASE_URL" -X -q -v store="$1" -f -' sh "$STORE" < reset-pin.sql
