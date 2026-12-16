/** Daftar perangkat terdaftar (khusus Owner). Token tidak pernah dikirim. */
export default defineEventHandler(async (event) => {
  const { device, staff, db } = await requireStaffSession(event, 'OWNER')
  const { data, error } = await db.from('devices')
    .select('id, name, code, kind, branch_id, created_at, last_seen_at, revoked_at, auto_registered')
    .eq('store_id', staff.store_id).order('revoked_at', { nullsFirst: true }).order('code')
  if (error) dbError(error)
  return (data ?? []).map((d) => ({ ...d, current: d.id === device.id }))
})
