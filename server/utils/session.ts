import type { H3Event } from 'h3'

const LEVEL = { OWNER: 3, ADMIN: 2, CASHIER: 1, KITCHEN: 0 } as const

/** Perangkat terdaftar + staf aktif dari sesi Supabase (header Authorization) dengan peran minimal. */
export async function requireStaffSession(event: H3Event, minRole: StaffRow['role'] = 'KITCHEN') {
  const device = await requireDevice(event)
  const auth = getHeader(event, 'authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Sesi tidak valid. Silakan masuk lagi.' })
  const db = supabaseAdmin()
  const { data: u, error: eu } = await db.auth.getUser(token)
  if (eu || !u.user) throw createError({ statusCode: 401, statusMessage: 'Sesi tidak valid. Silakan masuk lagi.' })
  const { data: staff, error } = await db.from('staff')
    .select('id, store_id, name, role, pin_hash, is_default_pin, is_active, auth_user_id, all_branches')
    .eq('auth_user_id', u.user.id).eq('store_id', device.store_id).eq('is_active', true).maybeSingle<StaffRow>()
  if (error) dbError(error)
  if (!staff || LEVEL[staff.role] < LEVEL[minRole]) throw createError({ statusCode: 403, statusMessage: 'Akses ditolak' })
  return { device, staff, db }
}

/** PIN 4–6 angka yang tidak terlalu mudah ditebak. */
export function assertStrongPin(pin: unknown, field = 'PIN'): asserts pin is string {
  if (!isValidPin(pin)) throw createError({ statusCode: 400, statusMessage: `${field} harus 4–6 angka` })
  if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
    throw createError({ statusCode: 400, statusMessage: `${field} terlalu mudah ditebak` })
  }
}
