import type { StaffRow } from './staff'

/** PIN bawaan per peran (sama dengan aplikasi Android). Setelah reset, staf diingatkan untuk mengganti. */
export const DEFAULT_PINS: Record<StaffRow['role'], string> = { OWNER: '1234', ADMIN: '2222', CASHIER: '1111', KITCHEN: '3333' }

/** Batas percobaan kode pemulihan per toko. */
export const RECOVERY_MAX_FAILS = 5
export const RECOVERY_WINDOW_MIN = 15

/**
 * Keluarkan semua sesi Owner. Akun Owner = akun email asli, jadi tidak dihapus seperti akun staf:
 * terbitkan satu sesi lalu signOut global (mencabut semua refresh token akun itu).
 */
export async function revokeOwnerSessions(authUserId: string) {
  const db = supabaseAdmin()
  try {
    const s = await issueSession(authUserId)
    const { error } = await db.auth.admin.signOut(s.access_token, 'global')
    if (error) console.error('[recovery] gagal mengeluarkan sesi Owner', error.message)
  } catch (e) {
    console.error('[recovery] gagal mengeluarkan sesi Owner', e)
  }
}
