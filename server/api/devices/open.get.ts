/** Status sakelar "Perangkat baru langsung bisa login" (khusus Owner). */
export default defineEventHandler(async (event) => {
  const { staff, db } = await requireStaffSession(event, 'OWNER')
  const { data, error } = await db.from('stores').select('open_devices').eq('id', staff.store_id).single()
  if (error) dbError(error)
  return { open: !!data.open_devices }
})
