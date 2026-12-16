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
    // Kunci ditolak Supabase: penyebab paling umum saat deploy (key salah / dari project lain / tertukar).
    // Karakter non-ASCII (mis. • dari key tersamar) membuat header gagal dibuat sebelum terkirim.
    if (status === 401 || status === 403 || /ByteString|header/i.test(error.message)) {
      keyRejected(describeSecretKeyProblem(cfg.public.supabaseUrl, cfg.supabaseSecretKey), status)
    }
    dbError(error)
  }
  return { needsSetup: !count, needsCode: !!cfg.setupCode }
})
