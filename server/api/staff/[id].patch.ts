/** Owner mengubah pengguna: nama, peran, aktif/nonaktif, atau atur ulang PIN. */
export default defineEventHandler(async (event) => {
  const { staff: me, db, device } = await requireStaffSession(event, 'OWNER')
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Pengguna tidak valid' })
  const { data: target, error } = await db.from('staff')
    .select('id, store_id, name, role, pin_hash, is_default_pin, is_active, auth_user_id, all_branches')
    .eq('id', id).eq('store_id', me.store_id).maybeSingle<StaffRow>()
  if (error) dbError(error)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Pengguna tidak ditemukan' })

  const body = await readBody<Record<string, unknown>>(event)
  const self = target.id === me.id
  const patch: Record<string, unknown> = {}
  if (body?.name !== undefined) {
    const name = cleanName(body.name, 40, 'Nama')
    if (name !== target.name) await assertUniqueName(me.store_id, name, target.id)
    patch.name = name
  }
  if (body?.role !== undefined && body.role !== target.role) {
    if (self || target.role === 'OWNER') throw createError({ statusCode: 400, statusMessage: 'Peran Owner tidak bisa diubah' })
    patch.role = parseRole(body.role)
  }
  if (body?.isActive !== undefined && Boolean(body.isActive) !== target.is_active) {
    if (self || target.role === 'OWNER') throw createError({ statusCode: 400, statusMessage: 'Owner tidak bisa dinonaktifkan' })
    if (body.isActive) await assertUniqueName(me.store_id, (patch.name as string) ?? target.name, target.id)
    patch.is_active = Boolean(body.isActive)
  }
  if (body?.pin !== undefined) {
    if (self) throw createError({ statusCode: 400, statusMessage: 'Ganti PIN Anda sendiri lewat menu Ganti PIN' })
    assertStrongPin(body.pin, 'PIN baru')
    patch.pin_hash = await hashPin(body.pin)
    patch.is_default_pin = true
  }
  // Penugasan cabang (bukan untuk Owner: selalu semua cabang).
  let branchChange: string | null = null
  if ((body?.allBranches !== undefined || body?.branchIds !== undefined) && target.role !== 'OWNER') {
    const all = body?.allBranches === undefined ? target.all_branches : body.allBranches === true
    const { data: cur } = await db.from('staff_branches').select('branch_id').eq('staff_id', target.id)
    const before = (cur ?? []).map((r) => r.branch_id as string).sort()
    const ids = all ? before : body?.branchIds === undefined ? before : (await parseBranchIds(db, me.store_id, body.branchIds)).sort()
    if (!all && !ids.length) throw createError({ statusCode: 400, statusMessage: 'Pilih minimal 1 cabang' })
    if (all !== target.all_branches || ids.join() !== before.join()) {
      if (all !== target.all_branches) patch.all_branches = all
      if (ids.join() !== before.join()) await setStaffBranches(db, me.store_id, target.id, ids)
      const { data: names } = await db.from('branches').select('name').in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).order('sort_order')
      branchChange = all ? 'cabang: semua cabang' : `cabang: ${(names ?? []).map((n) => n.name).join(', ')}`
    }
  }
  if (!Object.keys(patch).length && !branchChange) return { ok: true }

  const { data, error: e2 } = await db.from('staff').update(Object.keys(patch).length ? patch : { name: target.name }).eq('id', target.id)
    .select('id, name, role, is_active, is_default_pin, sort_order, all_branches').single()
  if (e2) dbError(e2, 'Gagal menyimpan pengguna')
  // Peran/cabang berubah, dinonaktifkan, atau PIN diatur ulang: sesi lama di semua perangkat dicabut.
  if (patch.role || patch.is_active === false || patch.pin_hash || branchChange) await revokeStaffSessions(target.id, target.auth_user_id)
  if (patch.pin_hash) await db.from('login_attempts').delete().eq('staff_id', target.id)
  const changes: string[] = []
  if (patch.name && patch.name !== target.name) changes.push(`nama ${target.name} → ${patch.name}`)
  if (patch.role) changes.push(`peran ${ROLE_ID[target.role]} → ${ROLE_ID[patch.role as string]}`)
  if (patch.is_active !== undefined) changes.push(patch.is_active ? 'diaktifkan' : 'dinonaktifkan')
  if (branchChange) changes.push(branchChange)
  const who = (patch.name as string) ?? target.name
  if (changes.length) {
    await audit(db, { storeId: me.store_id, actor: me, deviceId: device.id, action: 'STAFF_UPDATE',
      summary: `Pengguna ${who}: ${changes.join(', ')}`, details: { staff_id: target.id, changes } })
  }
  if (patch.pin_hash) {
    await audit(db, { storeId: me.store_id, actor: me, deviceId: device.id, action: 'PIN_RESET',
      summary: `PIN ${who} diatur ulang oleh Owner`, details: { staff_id: target.id } })
  }
  return data
})
