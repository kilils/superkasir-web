/** Owner menambah pengguna baru (Admin, Kasir, Dapur). PIN di-hash di server. */
export default defineEventHandler(async (event) => {
  const { staff: me, db, device } = await requireStaffSession(event, 'OWNER')
  const body = await readBody<Record<string, unknown>>(event)
  const name = cleanName(body?.name, 40, 'Nama')
  const role = parseRole(body?.role)
  assertStrongPin(body?.pin)
  await assertUniqueName(me.store_id, name)
  const allBranches = body?.allBranches === true
  const branchIds = allBranches || body?.branchIds === undefined ? null : await parseBranchIds(db, me.store_id, body.branchIds)
  if (branchIds && !branchIds.length) throw createError({ statusCode: 400, statusMessage: 'Pilih minimal 1 cabang' })

  const { data: last } = await db.from('staff').select('sort_order').eq('store_id', me.store_id)
    .order('sort_order', { ascending: false }).limit(1).maybeSingle()
  const { data, error } = await db.from('staff').insert({
    store_id: me.store_id, name, role, pin_hash: await hashPin(body!.pin as string),
    // PIN dibuat Owner: pengguna diminta menggantinya sendiri setelah masuk.
    is_default_pin: true, sort_order: (last?.sort_order ?? 0) + 1, all_branches: allBranches,
  }).select('id, name, role, is_active, is_default_pin, sort_order, all_branches').single()
  if (error) dbError(error, 'Gagal menambah pengguna')
  // Tanpa pilihan: cabang utama (diisi pemicu database).
  if (branchIds) await setStaffBranches(db, me.store_id, data.id, branchIds)
  await audit(db, { storeId: me.store_id, actor: me, deviceId: device.id, action: 'STAFF_CREATE',
    summary: `Pengguna baru: ${name} (${ROLE_ID[role]})`, details: { staff_id: data.id, role } })
  return data
})
