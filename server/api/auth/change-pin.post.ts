/** Staf mengganti PIN-nya sendiri. Perlu sesi staf + PIN lama; salah PIN ikut dihitung ke batas login. */
export default defineEventHandler(async (event) => {
  const { device, staff, db } = await requireStaffSession(event)

  const body = await readBody<Record<string, unknown>>(event)
  const oldPin = body?.oldPin
  const newPin = body?.newPin
  assertStrongPin(newPin, 'PIN baru')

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
  await audit(db, { storeId: staff.store_id, actor: staff, deviceId: device.id, action: 'PIN_CHANGE', summary: `${staff.name} mengganti PIN sendiri` })
  return { ok: true }
})
