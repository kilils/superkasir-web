/** Masuk dengan PIN dari perangkat terdaftar. 5x salah -> dikunci (30 dtk, berlipat, maks 15 menit). */
export default defineEventHandler(async (event) => {
  const device = await requireDevice(event)
  const body = await readBody<Record<string, unknown>>(event)
  const staffId = String(body?.staffId ?? '')
  const pin = body?.pin
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) throw createError({ statusCode: 400, statusMessage: 'Pilih nama terlebih dahulu' })

  const db = supabaseAdmin()
  const { data: staff, error } = await db.from('staff')
    .select('id, store_id, name, role, pin_hash, is_default_pin, is_active, auth_user_id, all_branches')
    .eq('id', staffId).eq('store_id', device.store_id).eq('is_active', true).maybeSingle<StaffRow>()
  if (error) dbError(error)
  if (!staff) throw createError({ statusCode: 404, statusMessage: 'Pengguna tidak ditemukan' })
  if (!(await staffCanBranch(db, staff, device.branch_id))) {
    throw createError({ statusCode: 403, statusMessage: 'Pengguna ini tidak ditugaskan di cabang perangkat ini' })
  }

  // Perangkat tamu: batas tambahan per alamat IP (perangkat baru bisa dibuat siapa saja).
  const ip = device.auto_registered ? clientIpHash(event) : null
  if (ip) {
    const ipLocked = await ipLockedUntil(db, ip, 'PIN')
    if (ipLocked) throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak PIN salah', data: { lockedUntil: ipLocked } })
  }

  const { data: lockedUntil } = await db.rpc('login_locked_until', { p_device: device.id, p_staff: staff.id })
  if (lockedUntil) {
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak PIN salah', data: { lockedUntil } })
  }

  const ok = isValidPin(pin) && (await verifyPin(pin, staff.pin_hash))
  const { data: rec, error: e2 } = await db.rpc('login_record', { p_device: device.id, p_staff: staff.id, p_ok: ok })
  if (e2) dbError(e2)
  if (!ok && ip) await recordIpAttempt(db, ip, 'PIN', false)
  if (!ok) {
    if (rec?.locked_until) {
      throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak PIN salah', data: { lockedUntil: rec.locked_until } })
    }
    throw createError({ statusCode: 401, statusMessage: 'PIN salah', data: { attemptsLeft: rec?.attempts_left ?? null } })
  }

  let authUserId = staff.auth_user_id
  if (!authUserId) {
    authUserId = await createStaffAuthUser(staff.id)
    await db.from('staff').update({ auth_user_id: authUserId }).eq('id', staff.id)
  }
  const session = await issueSession(authUserId)
  // Ikat sesi ke perangkat: cabang kerja staf = cabang perangkat ini.
  const sid = sessionIdOf(session.access_token)
  if (!sid) throw createError({ statusCode: 500, statusMessage: 'Gagal membuat sesi' })
  const { error: e3 } = await db.rpc('bind_session', { p_session: sid, p_staff: staff.id, p_device: device.id })
  if (e3) dbError(e3, 'Gagal membuat sesi')
  return { session, staff: publicStaff(staff) }
})
