# Kembalikan PIN semua pengguna SuperKasir ke PIN bawaan (Owner 1234, Admin 2222, Kasir 1111, Dapur 3333).
# Butuh: Docker Desktop. Jalankan di PowerShell:
#   .\scripts\reset-pin\reset-pin.ps1
#   .\scripts\reset-pin\reset-pin.ps1 -Store <uuid-toko> -Yes
# Bila diblokir: powershell -ExecutionPolicy Bypass -File .\scripts\reset-pin\reset-pin.ps1
# Alamat database: Supabase > tombol "Connect" > Session pooler (port 5432), ganti [YOUR-PASSWORD].
param([string]$Store = "", [switch]$Yes)
$ErrorActionPreference = "Stop"
$Image = if ($env:PG_IMAGE) { $env:PG_IMAGE } else { "postgres:17-alpine" }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Error "Docker belum terpasang."; exit 1 }
docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Error "Docker belum berjalan. Nyalakan Docker Desktop dulu."; exit 1 }

$Url = $env:DATABASE_URL
if (-not $Url) {
  $sec = Read-Host "Alamat database (Supabase > Connect > Session pooler)" -AsSecureString
  $Url = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}
if ($Url -notmatch '^postgres(ql)?://') { Write-Error "Alamat database harus diawali postgresql://"; exit 2 }

Write-Host ""
Write-Host "PIN SEMUA pengguna akan dikembalikan ke PIN bawaan dan semua yang sedang masuk dikeluarkan."
if (-not $Yes) {
  $ok = Read-Host "Ketik RESET untuk melanjutkan"
  if ($ok -ne "RESET") { Write-Host "Dibatalkan."; exit 1 }
}

$sql = Join-Path $PSScriptRoot "reset-pin.sql"
$prev = $env:DATABASE_URL
$env:DATABASE_URL = $Url
try {
  Get-Content -Raw $sql | docker run --rm -i -e DATABASE_URL -e PGCONNECT_TIMEOUT=15 $Image `
    sh -c 'exec psql "$DATABASE_URL" -X -q -v store="$1" -f -' sh "$Store"
  $code = $LASTEXITCODE
} finally { $env:DATABASE_URL = $prev }
exit $code
