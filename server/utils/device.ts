import type { H3Event } from 'h3'

export interface DeviceRow {
  id: string
  store_id: string
  name: string
  code: string
  kind: 'POS' | 'KITCHEN' | 'TV'
  branch_id: string
  /** Terdaftar otomatis lewat sakelar Owner (perangkat tamu). */
  auto_registered?: boolean
}

/** Perangkat terdaftar dari header x-device-token, atau 401. */
export async function requireDevice(event: H3Event): Promise<DeviceRow> {
  const token = getHeader(event, 'x-device-token')
  if (!token || token.length < 20 || token.length > 100) {
    throw createError({ statusCode: 401, statusMessage: 'Perangkat belum terdaftar' })
  }
  const db = supabaseAdmin()
  const { data, error } = await db.from('devices').select('id, store_id, name, code, kind, branch_id, auto_registered')
    .eq('token_hash', sha256(token)).is('revoked_at', null).maybeSingle()
  if (error) dbError(error)
  if (!data) throw createError({ statusCode: 401, statusMessage: 'Perangkat belum terdaftar atau sudah dicabut' })
  await db.from('devices').update({ last_seen_at: new Date().toISOString() }).eq('id', data.id)
  return data as DeviceRow
}

const PREFIX: Record<DeviceRow['kind'], string> = { POS: 'K', KITCHEN: 'D', TV: 'T' }

/** Daftarkan perangkat baru; kode K1, K2… (kasir), D1… (dapur), T1… (TV). */
export async function registerDevice(storeId: string, name: string, kind: DeviceRow['kind'], createdBy: string | null, branchId?: string) {
  const db = supabaseAdmin()
  const { data: existing, error } = await db.from('devices').select('code').eq('store_id', storeId)
  if (error) dbError(error)
  const prefix = PREFIX[kind]
  const used = new Set((existing ?? []).map((d) => d.code))
  let n = 1
  while (used.has(`${prefix}${n}`)) n++
  const token = newDeviceToken()
  const { data, error: e2 } = await db.from('devices')
    .insert({ store_id: storeId, branch_id: branchId ?? await mainBranchId(db, storeId), name, code: `${prefix}${n}`, kind, token_hash: sha256(token), created_by: createdBy })
    .select('id, store_id, name, code, kind, branch_id').single()
  if (e2) dbError(e2, 'Gagal mendaftarkan perangkat')
  return { token, device: data as DeviceRow }
}

export function cleanName(v: unknown, max: number, field: string): string {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
  if (!s) throw createError({ statusCode: 400, statusMessage: `${field} wajib diisi` })
  if (s.length > max) throw createError({ statusCode: 400, statusMessage: `${field} maksimal ${max} karakter` })
  return s
}

export function parseKind(v: unknown): DeviceRow['kind'] {
  return v === 'KITCHEN' || v === 'TV' ? v : 'POS'
}
