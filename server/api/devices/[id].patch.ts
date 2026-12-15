/** Owner mengganti nama perangkat atau mencabutnya (perangkat harus didaftarkan ulang). */
export default defineEventHandler(async (event) => {
  const { staff, db } = await requireStaffSession(event, 'OWNER')
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Perangkat tidak valid' })
  const body = await readBody<Record<string, unknown>>(event)
  const patch: Record<string, unknown> = {}
  if (body?.name !== undefined) patch.name = cleanName(body.name, 40, 'Nama perangkat')
  if (body?.revoke === true) patch.revoked_at = new Date().toISOString()
  if (!Object.keys(patch).length) return { ok: true }
  const { data, error } = await db.from('devices').update(patch).eq('id', id).eq('store_id', staff.store_id)
    .is('revoked_at', null).select('id, name, code, kind, created_at, last_seen_at, revoked_at').maybeSingle()
  if (error) dbError(error)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Perangkat tidak ditemukan atau sudah dicabut' })
  return data
})
