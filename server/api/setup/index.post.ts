/** Setup pertama: buat toko + akun Owner + staf bawaan + daftarkan browser ini sebagai perangkat kasir. */
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event)
  const cfg = useRuntimeConfig()
  if (cfg.setupCode && !safeEqual(String(body?.setupCode ?? ''), cfg.setupCode)) {
    throw createError({ statusCode: 403, statusMessage: 'Kode setup salah' })
  }
  const storeName = cleanName(body?.storeName, 80, 'Nama toko')
  const address = typeof body?.address === 'string' ? body.address.trim().slice(0, 200) : ''
  const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 60) : ''
  const ownerName = cleanName(body?.ownerName, 40, 'Nama Owner')
  const deviceName = cleanName(body?.deviceName ?? 'Kasir 1', 40, 'Nama perangkat')
  const email = String(body?.email ?? '').trim().toLowerCase()
  const password = String(body?.password ?? '')
  const pin = body?.pin
  if (!EMAIL.test(email)) throw createError({ statusCode: 400, statusMessage: 'Email tidak valid' })
  if (password.length < 8 || password.length > 72) throw createError({ statusCode: 400, statusMessage: 'Kata sandi minimal 8 karakter' })
  if (!isValidPin(pin)) throw createError({ statusCode: 400, statusMessage: 'PIN harus 4–6 angka' })

  const db = supabaseAdmin()
  const { count } = await db.from('staff').select('id', { count: 'exact', head: true }).eq('role', 'OWNER')
  if (count) throw createError({ statusCode: 409, statusMessage: 'Toko sudah disiapkan. Silakan masuk.' })

  const { data: storeId, error: e1 } = await db.rpc('setup_store', { p: { name: storeName, address, phone } })
  if (e1 || !storeId) dbError(e1, 'Gagal menyiapkan toko')

  // Akun Owner (email asli).
  const { data: created, error: e2 } = await db.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { kind: 'owner' },
  })
  if (e2 || !created.user) {
    const msg = /already|registered|exists/i.test(e2?.message ?? '') ? 'Email sudah terdaftar' : 'Gagal membuat akun Owner'
    throw createError({ statusCode: 400, statusMessage: msg })
  }
  const { data: owner, error: e3 } = await db.from('staff').insert({
    store_id: storeId, name: ownerName, role: 'OWNER', pin_hash: await hashPin(pin),
    is_default_pin: false, auth_user_id: created.user.id, sort_order: 0,
  }).select('id').single()
  if (e3 || !owner) {
    await db.auth.admin.deleteUser(created.user.id)
    if (e3?.code === '23505') throw createError({ statusCode: 409, statusMessage: 'Toko sudah disiapkan. Silakan masuk.' })
    dbError(e3, 'Gagal membuat Owner')
  }

  // Staf bawaan seperti di aplikasi Android (PIN wajib diganti, ada peringatan di layar masuk).
  const defaults = [
    { name: 'Kasir', role: 'CASHIER', pin: '1111', sort_order: 1 },
    { name: 'Dapur', role: 'KITCHEN', pin: '3333', sort_order: 2 },
  ]
  // Akun auth staf dibuat otomatis saat staf pertama kali masuk dengan PIN.
  const { error: e4 } = await db.from('staff').insert(await Promise.all(defaults.map(async (d) => ({
    store_id: storeId, name: d.name, role: d.role, pin_hash: await hashPin(d.pin), is_default_pin: true, sort_order: d.sort_order,
  }))))
  if (e4) dbError(e4, 'Gagal membuat staf bawaan')

  const { token, device } = await registerDevice(storeId, deviceName, 'POS', owner.id)
  await audit(db, { storeId, actor: { id: owner.id, name: ownerName, role: 'OWNER' }, deviceId: device.id, action: 'STORE_SETUP',
    summary: `Toko dibuat: ${storeName}. Perangkat pertama ${device.name} (${device.code})` })
  return { deviceToken: token, device }
})
