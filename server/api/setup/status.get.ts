function keyRejected(why: string, status: number): never {
  console.error('[setup] Supabase menolak NUXT_SUPABASE_SECRET_KEY (HTTP %d): %s', status, why)
  throw createError({ statusCode: 500, statusMessage: 'Secret key Supabase ditolak', data: { why } })
}

export default defineEventHandler(async () => {
  const db = supabaseAdmin()
  const cfg = useRuntimeConfig()
  // Bentuk key jelas salah: jawab langsung (tanpa menunggu supabase-js mencoba ulang).
  const formatProblem = secretKeyFormatProblem(cfg.public.supabaseUrl, cfg.supabaseSecretKey)
  if (formatProblem) keyRejected(formatProblem, 0)
  const { count, error, status } = await db.from('staff').select('id', { count: 'exact', head: true }).eq('role', 'OWNER')
  if (error) {
    // 401 = key ditolak Supabase (salah / dari project lain / tertukar).
    // Karakter non-ASCII (mis. • dari key tersamar) membuat header gagal dibuat sebelum terkirim.
    if (status === 401 || /ByteString|header/i.test(error.message)) {
      keyRejected(describeSecretKeyProblem(cfg.public.supabaseUrl, cfg.supabaseSecretKey), status)
    }
    // 403 = key diterima tetapi role tidak punya hak tabel (migrasi hak akses belum dijalankan).
    if (status === 403) {
      console.error('[setup] service_role tidak punya hak akses tabel (HTTP 403): %s', error.message)
      throw createError({ statusCode: 500, statusMessage: 'Database menolak akses server', data: {
        why: 'Key Supabase valid, tetapi role service_role belum diberi hak akses tabel. Jalankan migrasi database terbaru (npm run db:migrate:remote).',
      } })
    }
    dbError(error)
  }
  let openDevices = false
  if (count) {
    const { data: store } = await db.from('stores').select('open_devices').order('created_at').limit(1).maybeSingle()
    openDevices = !!store?.open_devices
  }
  return { needsSetup: !count, needsCode: !!cfg.setupCode, openDevices }
})
