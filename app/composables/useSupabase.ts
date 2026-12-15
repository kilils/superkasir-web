import type { SupabaseClient } from '@supabase/supabase-js'

export const useSupabase = () => useNuxtApp().$supabase as SupabaseClient

/** Gagal karena jaringan/server sementara (aman diulang nanti), bukan karena data ditolak. */
export class NetworkError extends Error {
  constructor(message = 'Tidak ada koneksi internet') { super(message); this.name = 'NetworkError' }
}

const NET_RE = /Failed to fetch|NetworkError|fetch failed|Load failed|network|ERR_INTERNET|ECONNREFUSED|timeout/i

export function isNetworkError(e: unknown): boolean {
  if (e instanceof NetworkError) return true
  const msg = (e as { message?: string })?.message ?? ''
  return NET_RE.test(msg)
}

/** Pesan error yang ramah dari Supabase/fetch. */
export function errorMessage(e: unknown): string {
  const any = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  const msg = any?.data?.statusMessage ?? any?.statusMessage ?? any?.message ?? 'Terjadi kesalahan'
  if (NET_RE.test(msg)) return 'Tidak ada koneksi internet'
  return msg
}

/** Ubah error Supabase menjadi Error biasa (data ditolak) atau NetworkError (coba lagi nanti). */
export function toError(error: { message: string; code?: string }): Error {
  if (!error.code || NET_RE.test(error.message) || /^(PGRST30|5\d\d)/.test(error.code) || /JWT expired/i.test(error.message)) {
    return new NetworkError(NET_RE.test(error.message) || !error.code ? 'Tidak ada koneksi internet' : error.message)
  }
  return new Error(error.message)
}

/** Panggil RPC; lempar Error berisi pesan dari database, atau NetworkError bila tidak tersambung. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  let res
  try {
    res = await useSupabase().rpc(fn, args)
  } catch (e) {
    throw new NetworkError(errorMessage(e))
  }
  if (res.error) throw toError(res.error)
  return res.data as T
}

/** Jalankan query Supabase; error dibedakan seperti rpc(). */
export async function sbQuery<T>(p: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>): Promise<T> {
  let r
  try { r = await p } catch (e) { throw new NetworkError(errorMessage(e)) }
  if (r.error) throw toError(r.error)
  return r.data as T
}
