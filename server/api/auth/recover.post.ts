import { DEFAULT_PINS, RECOVERY_MAX_FAILS, RECOVERY_WINDOW_MIN, revokeOwnerSessions } from '../../utils/recovery'

/**
 * Darurat: kembalikan PIN SEMUA pengguna toko ke PIN bawaan dengan kode pemulihan.
 * Kode hanya ada di server sebagai hash scrypt (NUXT_RECOVERY_CODE_HASH), bukan di kode/DB.
 * Hanya dari perangkat terdaftar; maks 5 percobaan salah per 15 menit per toko; semua tercatat di log.
 */
export default defineEventHandler(async (event) => {
  const device = await requireDevice(event)
  const stored = useRuntimeConfig().recoveryCodeHash
  if (!stored) throw createError({ statusCode: 404, statusMessage: 'Kode pemulihan belum diatur di server' })

  const body = await readBody<Record<string, unknown>>(event)
  const code = typeof body?.code === 'string' ? body.code.trim() : ''
  const db = supabaseAdmin()
  const where = `${device.name} (${device.code})`

  const since = new Date(Date.now() - RECOVERY_WINDOW_MIN * 60_000).toISOString()
  const { count, error: e0 } = await db.from('audit_log').select('id', { count: 'exact', head: true })
    .eq('store_id', device.store_id).eq('action', 'PIN_RECOVERY_FAILED').gte('at', since)
  if (e0) dbError(e0)
  if ((count ?? 0) >= RECOVERY_MAX_FAILS) {
    throw createError({ statusCode: 429, statusMessage: `Terlalu banyak percobaan. Coba lagi ${RECOVERY_WINDOW_MIN} menit lagi.` })
  }

  const ok = code.length >= 16 && code.length <= 200 && (await verifyPin(code, stored))
  if (!ok) {
    await audit(db, { storeId: device.store_id, actor: null, deviceId: device.id, action: 'PIN_RECOVERY_FAILED',
      summary: `Percobaan reset PIN dengan kode pemulihan gagal dari ${where}` })
    throw createError({ statusCode: 401, statusMessage: 'Kode pemulihan salah',
      data: { attemptsLeft: Math.max(0, RECOVERY_MAX_FAILS - (count ?? 0) - 1) } })
  }

  const { data: staff, error: e1 } = await db.from('staff').select('id, name, role, auth_user_id').eq('store_id', device.store_id)
  if (e1) dbError(e1)
  const rows = (staff ?? []) as Pick<StaffRow, 'id' | 'name' | 'role' | 'auth_user_id'>[]
  for (const s of rows) {
    const { error } = await db.from('staff').update({ pin_hash: await hashPin(DEFAULT_PINS[s.role]), is_default_pin: true }).eq('id', s.id)
    if (error) dbError(error, 'Gagal mereset PIN')
  }
  const ids = rows.map((s) => s.id)
  if (ids.length) {
    await db.from('login_attempts').delete().in('staff_id', ids)
    await db.from('staff_sessions').delete().in('staff_id', ids)
  }
  // Keluarkan semua yang sedang masuk, termasuk yang mengganti PIN.
  for (const s of rows) {
    if (s.role === 'OWNER') { if (s.auth_user_id) await revokeOwnerSessions(s.auth_user_id) }
    else await revokeStaffSessions(s.id, s.auth_user_id)
  }

  await audit(db, { storeId: device.store_id, actor: null, deviceId: device.id, action: 'PIN_RECOVERY',
    summary: `Semua PIN dikembalikan ke PIN bawaan lewat kode pemulihan (${rows.length} pengguna) dari ${where}`,
    details: { staff: rows.map((s) => s.name) } })
  return { count: rows.length, pins: DEFAULT_PINS }
})
