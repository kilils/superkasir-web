export default defineEventHandler(async () => {
  const db = supabaseAdmin()
  const { count, error, status } = await db.from('staff').select('id', { count: 'exact', head: true }).eq('role', 'OWNER')
  if (error) {
    // Kunci ditolak Supabase: penyebab paling umum saat deploy (key salah / dari project lain / tertukar).
    if (status === 401 || status === 403) {
      console.error('[setup] Supabase menolak NUXT_SUPABASE_SECRET_KEY (HTTP %d)', status)
      throw createError({ statusCode: 500, statusMessage: 'Secret key Supabase ditolak (periksa NUXT_SUPABASE_SECRET_KEY)' })
    }
    dbError(error)
  }
  return { needsSetup: !count, needsCode: !!useRuntimeConfig().setupCode }
})
