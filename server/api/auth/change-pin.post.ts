/** Staf mengganti PIN-nya sendiri. Perlu sesi staf + PIN lama; salah PIN ikut dihitung ke batas login. */
export default defineEventHandler(async (event) => {
  const device = await requireDevice(event)
  const auth = getHeader(event, 'authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Sesi tidak valid. Silakan masuk lagi.' })

  const db = supabaseAdmin()
  const { data: u, error: eu } = await db.auth.getUser(token)
  if (eu || !u.user) throw createError({ statusCode: 401, statusMessage: 'Sesi tidak valid. Silakan masuk lagi.' })
  const { data: staff, error } = await db.from('staff')
    .select('id, store_id, name, role, pin_hash, is_default_pin, is_active, auth_user_id')
    .eq('auth_user_id', u.user.id).eq('store_id', device.store_id).eq('is_active', true).maybeSingle<StaffRow>()
  if (error) dbError(error)
  if (!staff) throw createError({ statusCode: 403, statusMessage: 'Akses ditolak' })

  const body = await readBody<Record<string, unknown>>(event)
  const oldPin = body?.oldPin
  const newPin = body?.newPin
  if (!isValidPin(newPin)) throw createError({ statusCode: 400, statusMessage: 'PIN baru harus 4–6 angka' })
  if (/^(\d)\1+$/.test(newPin) || '0123456789'.includes(newPin) || '9876543210'.includes(newPin)) {
    throw createError({ statusCode: 400, statusMessage: 'PIN baru terlalu mudah ditebak' })
  }

  const { data: lockedUntil } = await db.rpc('login_locked_until', { p_device: device.id, p_staff: staff.id })
  if (lockedUntil) throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak PIN salah', data: { lockedUntil } })
  const ok = isValidPin(oldPin) && (await verifyPin(oldPin, staff.pin_hash))
  const { data: rec, error: e2 } = await db.rpc('login_record', { p_device: device.id, p_staff: staff.id, p_ok: ok })
  if (e2) dbError(e2)
  if (!ok) {
    if (rec?.locked_until) throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak PIN salah', data: { lockedUntil: rec.locked_until } })
    throw createError({ statusCode: 401, statusMessage: 'PIN lama salah', data: { attemptsLeft: rec?.attempts_left ?? null } })
  }
  if (oldPin === newPin) throw createError({ statusCode: 400, statusMessage: 'PIN baru harus berbeda dari PIN lama' })

  const { error: e3 } = await db.from('staff')
    .update({ pin_hash: await hashPin(newPin), is_default_pin: false }).eq('id', staff.id)
  if (e3) dbError(e3)
  return { ok: true }
})
