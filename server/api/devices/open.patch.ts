/** Owner menyalakan/mematikan "Perangkat baru langsung bisa login". Saat dimatikan, perangkat tamu dicabut. */
export default defineEventHandler(async (event) => {
  const { staff, db, device } = await requireStaffSession(event, 'OWNER')
  const body = await readBody<Record<string, unknown>>(event)
  if (typeof body?.open !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'Nilai tidak valid' })
  const open = body.open

  const { error } = await db.from('stores').update({ open_devices: open }).eq('id', staff.store_id)
  if (error) dbError(error)

  let revoked = 0
  if (!open) {
    // Perangkat yang sedang dipakai Owner tidak ikut dicabut.
    const { data, error: er } = await db.from('devices').update({ revoked_at: new Date().toISOString() })
      .eq('store_id', staff.store_id).eq('auto_registered', true).is('revoked_at', null).neq('id', device.id)
      .select('id')
    if (er) dbError(er)
    revoked = data?.length ?? 0
  }
  await audit(db, { storeId: staff.store_id, actor: staff, deviceId: device.id, action: open ? 'DEVICE_OPEN_ON' : 'DEVICE_OPEN_OFF',
    summary: open ? 'Perangkat baru langsung bisa login: DINYALAKAN'
      : `Perangkat baru langsung bisa login: DIMATIKAN${revoked ? ` (${revoked} perangkat tamu dicabut)` : ''}`,
    details: { revoked } })
  return { open, revoked }
})
