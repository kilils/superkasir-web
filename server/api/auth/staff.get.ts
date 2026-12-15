/** Daftar staf untuk layar masuk: hanya staf yang boleh bekerja di cabang perangkat ini. */
export default defineEventHandler(async (event) => {
  const device = await requireDevice(event)
  const db = supabaseAdmin()
  const [{ data: store, error: e1 }, { data: staff, error: e2 }, { data: branch, error: e3 }, { data: assigned, error: e4 }, { count }] = await Promise.all([
    db.from('stores').select('id, name, address, phone').eq('id', device.store_id).single(),
    db.from('staff').select('id, name, role, is_default_pin, sort_order, all_branches')
      .eq('store_id', device.store_id).eq('is_active', true).order('sort_order').order('name'),
    db.from('branches').select('id, name, address, phone, is_active').eq('id', device.branch_id).single(),
    db.from('staff_branches').select('staff_id').eq('branch_id', device.branch_id),
    db.from('branches').select('id', { count: 'exact', head: true }).eq('store_id', device.store_id).eq('is_active', true),
  ])
  if (e1 || e2 || e3 || e4) dbError(e1 ?? e2 ?? e3 ?? e4)
  const here = new Set((assigned ?? []).map((a) => a.staff_id))
  return {
    store,
    branch: { ...branch, multi: (count ?? 1) > 1 },
    device: { id: device.id, name: device.name, code: device.code, kind: device.kind, branchId: device.branch_id },
    staff: (staff ?? []).filter((s) => s.role === 'OWNER' || s.all_branches || here.has(s.id)).map(publicStaff),
  }
})
