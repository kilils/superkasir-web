import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Batas percobaan per alamat IP (lihat migrasi open_devices). */
export const IP_LIMITS = {
  /** Tebakan PIN salah dari perangkat tamu per IP. */
  PIN: { max: 10, windowMin: 15 },
  /** Pendaftaran perangkat otomatis per IP. */
  AUTO_DEVICE: { max: 3, windowMin: 60 },
} as const
/** Batas pendaftaran otomatis untuk seluruh toko (melindungi dari banyak IP sekaligus). */
export const AUTO_DEVICE_GLOBAL = { max: 30, windowMin: 60 }

export type IpKind = keyof typeof IP_LIMITS

/** Hash alamat IP klien. Netlify mengisi x-nf-client-connection-ip; selain itu X-Forwarded-For / socket. */
export function clientIpHash(event: H3Event): string {
  const ip = getHeader(event, 'x-nf-client-connection-ip')?.trim()
    || getRequestIP(event, { xForwardedFor: true })
    || 'unknown'
  return sha256(`ip:${ip}`)
}

/** Kapan IP ini boleh mencoba lagi, atau null bila masih di bawah batas. */
export async function ipLockedUntil(db: SupabaseClient, ipHash: string, kind: IpKind): Promise<string | null> {
  const { max, windowMin } = IP_LIMITS[kind]
  const since = new Date(Date.now() - windowMin * 60_000).toISOString()
  let q = db.from('ip_attempts').select('at').eq('ip_hash', ipHash).eq('kind', kind).gte('at', since)
  if (kind === 'PIN') q = q.eq('ok', false)
  const { data, error } = await q.order('at', { ascending: true }).limit(max)
  if (error) dbError(error)
  if (!data || data.length < max) return null
  return new Date(new Date(data[0]!.at).getTime() + windowMin * 60_000).toISOString()
}

export async function recordIpAttempt(db: SupabaseClient, ipHash: string, kind: IpKind, ok: boolean) {
  const { error } = await db.from('ip_attempts').insert({ ip_hash: ipHash, kind, ok })
  if (error) console.error('[ip_attempts]', error.message)
  // Bersihkan catatan lama sesekali (lebih dari sehari).
  if (Math.random() < 0.05) {
    await db.from('ip_attempts').delete().lt('at', new Date(Date.now() - 86_400_000).toISOString())
  }
}
