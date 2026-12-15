import type { SupabaseClient } from '@supabase/supabase-js'

export const useSupabase = () => useNuxtApp().$supabase as SupabaseClient

/** Pesan error yang ramah dari Supabase/fetch. */
export function errorMessage(e: unknown): string {
  const any = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  const msg = any?.data?.statusMessage ?? any?.statusMessage ?? any?.message ?? 'Terjadi kesalahan'
  if (/Failed to fetch|NetworkError|fetch failed/i.test(msg)) return 'Tidak ada koneksi internet'
  return msg
}

/** Panggil RPC; lempar Error berisi pesan dari database. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await useSupabase().rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
