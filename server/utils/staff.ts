/** Akun auth Supabase untuk staf. Staf masuk dengan PIN; server lalu menerbitkan sesi Supabase-nya. */

export interface StaffRow {
  id: string
  store_id: string
  name: string
  role: 'OWNER' | 'ADMIN' | 'CASHIER' | 'KITCHEN'
  pin_hash: string
  is_default_pin: boolean
  is_active: boolean
  auth_user_id: string | null
  all_branches: boolean
}

/** Email sintetis (tidak pernah dipakai untuk mengirim surat). */
export const staffEmail = (staffId: string) => `staf-${staffId}@superkasir.invalid`

export async function createStaffAuthUser(staffId: string): Promise<string> {
  const db = supabaseAdmin()
  const { data, error } = await db.auth.admin.createUser({
    email: staffEmail(staffId),
    email_confirm: true,
    password: newDeviceToken(), // 43 karakter acak & tidak disimpan: login hanya lewat PIN
    app_metadata: { kind: 'staff' },
  })
  if (error || !data.user) dbError(error, 'Gagal membuat akun staf')
  return data.user.id
}

/** Terbitkan sesi Supabase (access + refresh token) untuk akun auth tertentu. */
export async function issueSession(authUserId: string) {
  const db = supabaseAdmin()
  const { data: u, error } = await db.auth.admin.getUserById(authUserId)
  if (error || !u.user?.email) dbError(error, 'Akun staf tidak ditemukan')
  const { data: link, error: e2 } = await db.auth.admin.generateLink({ type: 'magiclink', email: u.user.email })
  if (e2 || !link.properties?.hashed_token) dbError(e2, 'Gagal membuat sesi')
  const { data: verified, error: e3 } = await supabasePublic().auth.verifyOtp({
    token_hash: link.properties.hashed_token, type: 'email',
  })
  if (e3 || !verified.session) dbError(e3, 'Gagal membuat sesi')
  const s = verified.session
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at }
}

export const publicStaff = (s: Pick<StaffRow, 'id' | 'name' | 'role' | 'is_default_pin'>) =>
  ({ id: s.id, name: s.name, role: s.role, isDefaultPin: s.is_default_pin })
