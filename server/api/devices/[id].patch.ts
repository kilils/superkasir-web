/** Owner mengganti nama/cabang perangkat atau mencabutnya (perangkat harus didaftarkan ulang). */
export default defineEventHandler(async (event) => {
  const { staff, db, device } = await requireStaffSession(event, 'OWNER')
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Perangkat tidak valid' })
  const body = await readBody<Record<string, unknown>>(event)
  const patch: Record<string, unknown> = {}
  if (body?.name !== undefined) patch.name = cleanName(body.name, 40, 'Nama perangkat')
  if (body?.revoke === true) patch.revoked_at = new Date().toISOString()
  let branchName = ''
  if (body?.branchId !== undefined) {
    const b = await requireBranch(db, staff.store_id, body.branchId)
    const { data: cur } = await db.from('devices').select('branch_id').eq('id', id).eq('store_id', staff.store_id).maybeSingle()
    if (cur && cur.branch_id !== b.id) {
      // Shift yang masih berjalan milik cabang lama: tutup dulu.
      const { count } = await db.from('shifts').select('id', { count: 'exact', head: true }).eq('device_id', id).is('closed_at', null)
      if (count) throw createError({ statusCode: 409, statusMessage: 'Tutup shift di perangkat ini dulu sebelum memindahkan cabang' })
      patch.branch_id = b.id
      branchName = b.name
    }
  }
  if (!Object.keys(patch).length) return { ok: true }
  const { data, error } = await db.from('devices').update(patch).eq('id', id).eq('store_id', staff.store_id)
    .is('revoked_at', null).select('id, name, code, kind, branch_id, created_at, last_seen_at, revoked_at').maybeSingle()
  if (error) dbError(error)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Perangkat tidak ditemukan atau sudah dicabut' })
  // Sesi di perangkat ini langsung ikut cabang baru; staf yang tidak ditugaskan di sana diminta masuk ulang oleh aplikasi.
  const summary = patch.revoked_at ? `Akses perangkat dicabut: ${data.name} (${data.code})`
    : patch.branch_id ? `Perangkat ${data.name} (${data.code}) dipindah ke cabang ${branchName}`
    : `Nama perangkat ${data.code} diubah: ${data.name}`
  await audit(db, { storeId: staff.store_id, actor: staff, deviceId: device.id, action: patch.revoked_at ? 'DEVICE_REVOKE' : 'DEVICE_UPDATE',
    summary, details: { device_id: data.id, branch_id: patch.branch_id ?? undefined } })
  return data
})
