/**
 * Pendaftaran perangkat otomatis (tanpa login Owner) — hanya bila Owner menyalakan
 * sakelar "Perangkat baru langsung bisa login". Selalu jadi perangkat Kasir di cabang utama.
 */
export default defineEventHandler(async (event) => {
  const db = supabaseAdmin()
  const { data: store, error } = await db.from('stores').select('id, open_devices').order('created_at').limit(1).maybeSingle()
  if (error) dbError(error)
  if (!store?.open_devices) {
    throw createError({ statusCode: 403, statusMessage: 'Perangkat baru harus didaftarkan oleh Owner' })
  }

  const ip = clientIpHash(event)
  const lockedUntil = await ipLockedUntil(db, ip, 'AUTO_DEVICE')
  if (lockedUntil) {
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak perangkat baru dari jaringan ini. Coba lagi nanti.', data: { lockedUntil } })
  }
  const since = new Date(Date.now() - AUTO_DEVICE_GLOBAL.windowMin * 60_000).toISOString()
  const { count, error: ec } = await db.from('devices').select('id', { count: 'exact', head: true })
    .eq('store_id', store.id).eq('auto_registered', true).gte('created_at', since)
  if (ec) dbError(ec)
  if ((count ?? 0) >= AUTO_DEVICE_GLOBAL.max) {
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak perangkat baru. Coba lagi nanti.' })
  }

  const { token, device } = await registerDevice(store.id, 'Kasir Tamu', 'POS', null)
  const name = `Tamu ${device.code}`
  const { error: eu } = await db.from('devices').update({ auto_registered: true, name }).eq('id', device.id)
  if (eu) dbError(eu, 'Gagal mendaftarkan perangkat')
  await recordIpAttempt(db, ip, 'AUTO_DEVICE', true)
  await audit(db, { storeId: store.id, actor: null, deviceId: device.id, action: 'DEVICE_AUTO_REGISTER',
    summary: `Perangkat tamu terdaftar otomatis: ${name}`, details: { device_id: device.id } })
  return { deviceToken: token, device: { ...device, name } }
})
