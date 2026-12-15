import type { SupabaseClient } from '@supabase/supabase-js'

export interface BranchRow { id: string; store_id: string; name: string; address: string; phone: string; is_active: boolean }

const UUID = /^[0-9a-f-]{36}$/i

/** Cabang milik toko (aktif bila diminta), atau 400. */
export async function requireBranch(db: SupabaseClient, storeId: string, branchId: unknown, activeOnly = true): Promise<BranchRow> {
  if (typeof branchId !== 'string' || !UUID.test(branchId)) throw createError({ statusCode: 400, statusMessage: 'Pilih cabang' })
  const { data, error } = await db.from('branches').select('id, store_id, name, address, phone, is_active')
    .eq('id', branchId).eq('store_id', storeId).maybeSingle<BranchRow>()
  if (error) dbError(error)
  if (!data || (activeOnly && !data.is_active)) throw createError({ statusCode: 400, statusMessage: 'Cabang tidak ditemukan atau nonaktif' })
  return data
}

/** Cabang utama toko (dipakai bila klien tidak memilih). */
export async function mainBranchId(db: SupabaseClient, storeId: string): Promise<string> {
  const { data, error } = await db.from('branches').select('id').eq('store_id', storeId)
    .order('is_active', { ascending: false }).order('sort_order').order('created_at').limit(1).maybeSingle()
  if (error) dbError(error)
  if (!data) throw createError({ statusCode: 500, statusMessage: 'Toko belum punya cabang' })
  return data.id
}

/** Staf boleh bekerja di cabang ini? Owner & staf "semua cabang" selalu boleh. */
export async function staffCanBranch(db: SupabaseClient, staff: { id: string; role: string; all_branches?: boolean }, branchId: string) {
  if (staff.role === 'OWNER' || staff.all_branches) return true
  const { data, error } = await db.from('staff_branches').select('branch_id').eq('staff_id', staff.id).eq('branch_id', branchId).maybeSingle()
  if (error) dbError(error)
  return !!data
}

/** Daftar id cabang yang valid untuk toko dari isian klien (tanpa duplikat). */
export async function parseBranchIds(db: SupabaseClient, storeId: string, v: unknown): Promise<string[]> {
  if (!Array.isArray(v)) throw createError({ statusCode: 400, statusMessage: 'Pilih cabang' })
  const ids = [...new Set(v.filter((x): x is string => typeof x === 'string' && UUID.test(x)))]
  if (!ids.length) return []
  const { data, error } = await db.from('branches').select('id').eq('store_id', storeId).in('id', ids)
  if (error) dbError(error)
  if ((data ?? []).length !== ids.length) throw createError({ statusCode: 400, statusMessage: 'Cabang tidak ditemukan' })
  return ids
}

/** Ganti penugasan cabang staf. */
export async function setStaffBranches(db: SupabaseClient, storeId: string, staffId: string, branchIds: string[]) {
  const { error } = await db.from('staff_branches').delete().eq('staff_id', staffId)
  if (error) dbError(error)
  if (!branchIds.length) return
  const { error: e2 } = await db.from('staff_branches').insert(branchIds.map((b) => ({ staff_id: staffId, branch_id: b, store_id: storeId })))
  if (e2) dbError(e2)
}

/** session_id dari access token Supabase (tanpa verifikasi: token baru saja diterbitkan server). */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8'))
    return typeof payload.session_id === 'string' && UUID.test(payload.session_id) ? payload.session_id : null
  } catch { return null }
}
