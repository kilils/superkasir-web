import { defineStore } from 'pinia'
import type { Role, StoreSettings } from '~/utils/settings'
import { DEFAULT_SETTINGS } from '~/utils/settings'
import { kvDel, kvGet, kvSet } from '~/utils/idb'

export interface StaffInfo { id: string; name: string; role: Role; isDefaultPin: boolean; allBranches?: boolean; hq?: boolean }
export interface StoreInfo { id: string; name: string; address: string; phone: string; timezone: string; settings: Partial<StoreSettings> }
export interface BranchInfo { id: string; name: string; address: string; phone: string; is_active?: boolean }
interface Me { staff: StaffInfo; store: StoreInfo; branch: BranchInfo | null; branches: BranchInfo[]; branchCount: number }

export const useSession = defineStore('session', {
  state: () => ({
    staff: null as StaffInfo | null,
    store: null as StoreInfo | null,
    /** Cabang kerja: cabang perangkat tempat staf masuk. */
    branch: null as BranchInfo | null,
    /** Cabang yang boleh diakses staf ini. */
    branches: [] as BranchInfo[],
    branchCount: 1,
    ready: false,
    /** Profil diambil dari salinan lokal karena offline. */
    offlineProfile: false,
  }),
  getters: {
    settings: (s): StoreSettings => ({ ...DEFAULT_SETTINGS, ...(s.store?.settings ?? {}) }),
    timezone: (s) => s.store?.timezone ?? 'Asia/Jakarta',
    /** Toko punya lebih dari satu cabang aktif: tampilkan pilihan & label cabang. */
    multiBranch: (s) => s.branchCount > 1,
    /** Kantor pusat (Owner / Admin semua cabang): boleh mengubah menu pusat, promo & pengaturan toko. */
    hq: (s) => s.staff?.role === 'OWNER' || !!s.staff?.hq,
    branchName: (s) => s.branch?.name ?? '',
    /** Identitas di struk: nama toko + alamat/telepon cabang (bila diisi). */
    receiptIdentity: (s) => (branchId?: string | null) => {
      const b = (branchId && s.branches.find((x) => x.id === branchId)) || s.branch
      return {
        name: s.store?.name ?? '',
        branchName: s.branchCount > 1 ? (b?.name ?? '') : '',
        // Satu cabang: alamat toko dari Pengaturan. Beberapa cabang: alamat cabang bila diisi.
        address: (s.branchCount > 1 && b?.address) || s.store?.address || '',
        phone: (s.branchCount > 1 && b?.phone) || s.store?.phone || '',
      }
    },
  },
  actions: {
    /** Muat profil dari sesi Supabase yang tersimpan (bila ada). */
    async restore() {
      const sb = useSupabase()
      const { data } = await sb.auth.getSession()
      if (data.session) await this.loadProfile().catch(() => {})
      this.ready = true
    },
    async loadProfile() {
      const sb = useSupabase()
      const uid = (await sb.auth.getSession()).data.session?.user.id
      let me: Me | null
      try {
        me = await rpc<Me | null>('me', {})
        this.offlineProfile = false
      } catch (e) {
        // Offline: lanjutkan dengan profil terakhir milik akun yang sama.
        const cached = isNetworkError(e) ? await kvGet<{ uid: string; me: Me }>('profile') : undefined
        if (!cached || cached.uid !== uid) throw e
        me = cached.me
        this.offlineProfile = true
      }
      if (me && !me.branch) {
        // Perangkat ada di cabang yang tidak ditugaskan ke staf ini (mis. perangkat baru dipindah cabang).
        await sb.auth.signOut({ scope: 'local' }).catch(() => {})
        await kvDel('profile')
        this.staff = null
        this.store = null
        throw new Error('Anda tidak ditugaskan di cabang perangkat ini. Minta Owner mengatur cabang Anda.')
      }
      this.staff = me?.staff ?? null
      this.store = me?.store ?? null
      this.branch = me?.branch ?? null
      this.branches = me?.branches ?? []
      this.branchCount = me?.branchCount ?? 1
      if (me && uid && !this.offlineProfile) await kvSet('profile', { uid, me })
      if (!me) await sb.auth.signOut({ scope: 'local' })
    },
    async loginWithPin(staffId: string, pin: string) {
      const { headers } = useDevice()
      const res = await $fetch<{ session: { access_token: string; refresh_token: string } }>('/api/auth/pin', {
        method: 'POST', body: { staffId, pin }, headers: headers(),
      })
      const { error } = await useSupabase().auth.setSession(res.session)
      if (error) throw new Error(error.message)
      await this.loadProfile()
    },
    async changePin(oldPin: string, newPin: string) {
      await staffFetch('/api/auth/change-pin', { method: 'POST', body: { oldPin, newPin } })
      if (this.staff) this.staff.isDefaultPin = false
    },
    async logout() {
      const sync = useSync()
      await sync.reload()
      if (sync.count) throw new Error(`Masih ada ${sync.count} transaksi yang belum terkirim. Sambungkan internet dan tunggu sinkron selesai sebelum keluar.`)
      if (!navigator.onLine) throw new Error('Tidak ada koneksi internet. Masuk lagi butuh internet, jadi keluar hanya bisa saat tersambung.')
      await kvDel('profile')
      await useSupabase().auth.signOut({ scope: 'local' }).catch(() => {})
      this.staff = null
      this.store = null
      this.branch = null
      this.branches = []
    },
    can(min: Role) {
      return roleAtLeast(this.staff?.role, min)
    },
  },
})
