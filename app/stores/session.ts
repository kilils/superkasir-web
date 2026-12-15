import { defineStore } from 'pinia'
import type { Role, StoreSettings } from '~/utils/settings'
import { DEFAULT_SETTINGS } from '~/utils/settings'
import { kvDel, kvGet, kvSet } from '~/utils/idb'

export interface StaffInfo { id: string; name: string; role: Role; isDefaultPin: boolean }
export interface StoreInfo { id: string; name: string; address: string; phone: string; timezone: string; settings: Partial<StoreSettings> }

export const useSession = defineStore('session', {
  state: () => ({
    staff: null as StaffInfo | null,
    store: null as StoreInfo | null,
    ready: false,
    /** Profil diambil dari salinan lokal karena offline. */
    offlineProfile: false,
  }),
  getters: {
    settings: (s): StoreSettings => ({ ...DEFAULT_SETTINGS, ...(s.store?.settings ?? {}) }),
    timezone: (s) => s.store?.timezone ?? 'Asia/Jakarta',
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
      let me: { staff: StaffInfo; store: StoreInfo } | null
      try {
        me = await rpc<{ staff: StaffInfo; store: StoreInfo } | null>('me', {})
        this.offlineProfile = false
      } catch (e) {
        // Offline: lanjutkan dengan profil terakhir milik akun yang sama.
        const cached = isNetworkError(e) ? await kvGet<{ uid: string; me: { staff: StaffInfo; store: StoreInfo } }>('profile') : undefined
        if (!cached || cached.uid !== uid) throw e
        me = cached.me
        this.offlineProfile = true
      }
      this.staff = me?.staff ?? null
      this.store = me?.store ?? null
      if (me && uid && !this.offlineProfile) await kvSet('profile', { uid, me })
      if (!me) await sb.auth.signOut()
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
      const { headers } = useDevice()
      const { data } = await useSupabase().auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error('Sesi tidak valid. Silakan masuk lagi.')
      await $fetch('/api/auth/change-pin', {
        method: 'POST', body: { oldPin, newPin }, headers: { ...headers(), Authorization: `Bearer ${token}` },
      })
      if (this.staff) this.staff.isDefaultPin = false
    },
    async logout() {
      const sync = useSync()
      await sync.reload()
      if (sync.count) throw new Error(`Masih ada ${sync.count} transaksi yang belum terkirim. Sambungkan internet dan tunggu sinkron selesai sebelum keluar.`)
      if (!navigator.onLine) throw new Error('Tidak ada koneksi internet. Masuk lagi butuh internet, jadi keluar hanya bisa saat tersambung.')
      await kvDel('profile')
      await useSupabase().auth.signOut().catch(() => {})
      this.staff = null
      this.store = null
    },
    can(min: Role) {
      return roleAtLeast(this.staff?.role, min)
    },
  },
})
