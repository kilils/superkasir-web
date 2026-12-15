import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let admin: SupabaseClient | null = null

/** Klien service-role (melewati RLS). HANYA dipakai di server. */
export function supabaseAdmin(): SupabaseClient {
  if (admin) return admin
  const cfg = useRuntimeConfig()
  if (!cfg.public.supabaseUrl || !cfg.supabaseSecretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Server belum dikonfigurasi (Supabase)' })
  }
  admin = createClient(cfg.public.supabaseUrl, cfg.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return admin
}

/** Klien publik tanpa sesi tersimpan (untuk verifikasi token login). */
export function supabasePublic(): SupabaseClient {
  const cfg = useRuntimeConfig()
  return createClient(cfg.public.supabaseUrl, cfg.public.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export function dbError(e: { message?: string } | null, fallback = 'Terjadi kesalahan di server'): never {
  console.error('[db]', e?.message)
  throw createError({ statusCode: 500, statusMessage: fallback })
}
