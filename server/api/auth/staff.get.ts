/** Daftar staf untuk layar masuk (hanya dari perangkat terdaftar). */
export default defineEventHandler(async (event) => {
  const device = await requireDevice(event)
  const db = supabaseAdmin()
  const [{ data: store, error: e1 }, { data: staff, error: e2 }] = await Promise.all([
    db.from('stores').select('id, name, address, phone').eq('id', device.store_id).single(),
    db.from('staff').select('id, name, role, is_default_pin, sort_order')
      .eq('store_id', device.store_id).eq('is_active', true).order('sort_order').order('name'),
  ])
  if (e1 || e2) dbError(e1 ?? e2)
  return {
    store,
    device: { id: device.id, name: device.name, code: device.code, kind: device.kind },
    staff: (staff ?? []).map(publicStaff),
  }
})
