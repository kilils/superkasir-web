/** Aturan kelola pengguna (khusus Owner). */
export const ASSIGNABLE_ROLES = ['ADMIN', 'CASHIER', 'KITCHEN'] as const
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]

export function parseRole(v: unknown): AssignableRole {
  if (typeof v === 'string' && (ASSIGNABLE_ROLES as readonly string[]).includes(v)) return v as AssignableRole
  throw createError({ statusCode: 400, statusMessage: 'Peran tidak valid' })
}

/** Nama staf unik (tanpa beda huruf besar/kecil) di antara staf aktif — dipakai di layar masuk. */
export async function assertUniqueName(storeId: string, name: string, exceptId?: string) {
  const db = supabaseAdmin()
  let q = db.from('staff').select('id').eq('store_id', storeId).eq('is_active', true).ilike('name', name.replace(/[%_\\]/g, '\\$&'))
  if (exceptId) q = q.neq('id', exceptId)
  const { data, error } = await q
  if (error) dbError(error)
  if (data?.length) throw createError({ statusCode: 409, statusMessage: `Nama "${name}" sudah dipakai pengguna lain` })
}

/** Cabut semua sesi staf: akun auth sintetisnya dihapus (dibuat lagi saat masuk dengan PIN). */
export async function revokeStaffSessions(staffId: string, authUserId: string | null) {
  if (!authUserId) return
  const db = supabaseAdmin()
  await db.from('staff').update({ auth_user_id: null }).eq('id', staffId)
  const { error } = await db.auth.admin.deleteUser(authUserId)
  if (error) console.error('[staff] gagal mencabut sesi', error.message)
}
