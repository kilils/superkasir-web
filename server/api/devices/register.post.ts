/** Daftarkan browser ini sebagai perangkat. Perlu sesi Owner (login email + kata sandi). */
export default defineEventHandler(async (event) => {
  const auth = getHeader(event, 'authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Masuk sebagai Owner terlebih dahulu' })
  const db = supabaseAdmin()
  const { data: u, error } = await db.auth.getUser(token)
  if (error || !u.user) throw createError({ statusCode: 401, statusMessage: 'Sesi Owner tidak valid' })
  const { data: owner } = await db.from('staff').select('id, store_id, name, role')
    .eq('auth_user_id', u.user.id).eq('is_active', true).maybeSingle()
  if (!owner || owner.role !== 'OWNER') throw createError({ statusCode: 403, statusMessage: 'Hanya Owner yang bisa mendaftarkan perangkat' })

  const body = await readBody<Record<string, unknown>>(event)
  const name = cleanName(body?.name, 40, 'Nama perangkat')
  const branchId = body?.branchId ? (await requireBranch(db, owner.store_id, body.branchId)).id : undefined
  const { token: deviceToken, device } = await registerDevice(owner.store_id, name, parseKind(body?.kind), owner.id, branchId)
  await audit(db, { storeId: owner.store_id, actor: owner, deviceId: device.id, action: 'DEVICE_REGISTER',
    summary: `Perangkat baru didaftarkan: ${device.name} (${device.code})`, details: { device_id: device.id, kind: device.kind } })
  return { deviceToken, device }
})
