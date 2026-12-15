<script setup lang="ts">
import { Plus, Users, ShieldCheck } from 'lucide-vue-next'
import { ROLE_LABEL, type Role } from '~/utils/settings'

definePageMeta({ minRole: 'OWNER' })
useHead({ title: 'Pengguna — SuperKasir' })

interface StaffRow { id: string; name: string; role: Role; is_active: boolean; is_default_pin: boolean; sort_order: number }
const session = useSession()
const toast = useToast()
const staff = ref<StaffRow[]>([])
const ROLE_HINT: Record<Exclude<Role, 'OWNER'>, string> = {
  ADMIN: 'Kelola menu, promo, stok, laporan, batalkan transaksi',
  CASHIER: 'Transaksi, open bill, shift',
  KITCHEN: 'Layar dapur saja',
}
async function load() {
  try {
    staff.value = await sbQuery<StaffRow[]>(useSupabase().from('staff').select('id, name, role, is_active, is_default_pin, sort_order').order('sort_order').order('name'))
  } catch (e) { toast.error(errorMessage(e)) }
}
await load()
const active = computed(() => staff.value.filter((s) => s.is_active))
const inactive = computed(() => staff.value.filter((s) => !s.is_active))

const editing = ref<{ id?: string; name: string; role: Role; pin: string; pin2: string; self: boolean; isOwner: boolean } | null>(null)
const busy = ref(false)
const error = ref('')
const confirmOff = ref<StaffRow | null>(null)
function open(s?: StaffRow) {
  error.value = ''
  editing.value = s ? { id: s.id, name: s.name, role: s.role, pin: '', pin2: '', self: s.id === session.staff?.id, isOwner: s.role === 'OWNER' }
    : { name: '', role: 'CASHIER', pin: '', pin2: '', self: false, isOwner: false }
}
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6)
async function save() {
  const e = editing.value!
  error.value = ''
  if (!e.name.trim()) { error.value = 'Nama wajib diisi'; return }
  if (!e.id || e.pin) {
    if (!/^\d{4,6}$/.test(e.pin)) { error.value = 'PIN harus 4–6 angka'; return }
    if (e.pin !== e.pin2) { error.value = 'PIN dan ulangannya tidak sama'; return }
  }
  busy.value = true
  try {
    if (e.id) {
      const body: Record<string, unknown> = { name: e.name.trim() }
      if (!e.isOwner) body.role = e.role
      if (e.pin && !e.self) body.pin = e.pin
      await staffFetch(`/api/staff/${e.id}`, { method: 'PATCH', body })
      if (e.self && session.staff) session.staff.name = e.name.trim()
    } else {
      await staffFetch('/api/staff', { method: 'POST', body: { name: e.name.trim(), role: e.role, pin: e.pin } })
    }
    toast.success(e.pin && e.id ? 'Tersimpan. PIN baru berlaku; sesi lama pengguna ini dikeluarkan.' : 'Pengguna disimpan')
    editing.value = null
    await load()
  } catch (err) { error.value = errorMessage(err) } finally { busy.value = false }
}
async function setActive(s: StaffRow, on: boolean) {
  busy.value = true
  try {
    await staffFetch(`/api/staff/${s.id}`, { method: 'PATCH', body: { isActive: on } })
    toast.success(on ? `${s.name} aktif lagi` : `${s.name} dinonaktifkan dan dikeluarkan dari semua perangkat`)
    confirmOff.value = null
    editing.value = null
    await load()
  } catch (err) { toast.error(errorMessage(err)) } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-3xl mx-auto p-4 lg:p-8">
      <PageHeader title="Pengguna" subtitle="Akun Admin, Kasir & Dapur beserta PIN">
        <NuxtLink to="/kelola/perangkat" class="btn-outline">Perangkat</NuxtLink>
        <button class="btn-primary" @click="open()"><Plus class="h-5 w-5" /> Pengguna Baru</button>
      </PageHeader>
      <EmptyState v-if="!staff.length" :icon="Users" title="Belum ada pengguna" />
      <ul class="card divide-y divide-line/50 mb-6">
        <li v-for="s in active" :key="s.id">
          <button class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-maroon-50" :aria-label="`Edit ${s.name}`" @click="open(s)">
            <span class="h-10 w-10 rounded-full grid place-items-center font-bold text-white shrink-0" :class="s.role === 'OWNER' ? 'bg-gold text-ink' : 'bg-maroon'">{{ s.name.slice(0, 1).toUpperCase() }}</span>
            <span class="flex-1 min-w-0">
              <span class="block font-semibold truncate">{{ s.name }}<template v-if="s.id === session.staff?.id"> (Anda)</template></span>
              <span class="block text-sm text-ink-2">{{ ROLE_LABEL[s.role] }}</span>
            </span>
            <span v-if="s.is_default_pin" class="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-gold-100 text-gold-ink">PIN belum diganti</span>
            <ShieldCheck v-else class="h-5 w-5 text-success" aria-label="PIN sudah diganti" />
          </button>
        </li>
      </ul>
      <template v-if="inactive.length">
        <h2 class="text-sm font-semibold text-ink-2 mb-2">Nonaktif</h2>
        <ul class="card divide-y divide-line/50">
          <li v-for="s in inactive" :key="s.id" class="flex items-center gap-3 px-4 py-3 opacity-70">
            <span class="flex-1 min-w-0"><span class="block font-semibold truncate">{{ s.name }}</span><span class="text-sm text-ink-2">{{ ROLE_LABEL[s.role] }}</span></span>
            <button class="btn-outline h-9" :disabled="busy" @click="setActive(s, true)">Aktifkan lagi</button>
          </li>
        </ul>
      </template>
    </div>

    <UiModal v-if="editing" :title="editing.id ? (editing.self ? 'Profil Anda' : 'Edit Pengguna') : 'Pengguna Baru'" @close="editing = null">
      <form class="space-y-4 pb-2" @submit.prevent="save">
        <div><label class="label" for="u-name">Nama</label><input id="u-name" v-model="editing.name" class="input" maxlength="40" autocomplete="off"></div>
        <div v-if="!editing.isOwner">
          <div class="label">Peran</div>
          <div class="space-y-2" role="radiogroup" aria-label="Peran">
            <button v-for="(hint, r) in ROLE_HINT" :key="r" type="button" role="radio" :aria-checked="editing.role === r"
              class="w-full text-left rounded-xl border p-3" :class="editing.role === r ? 'border-maroon border-2 bg-maroon-50' : 'border-line'"
              @click="editing.role = r">
              <span class="font-semibold">{{ ROLE_LABEL[r] }}</span><span class="block text-sm text-ink-2">{{ hint }}</span>
            </button>
          </div>
        </div>
        <template v-if="!editing.self">
          <div>
            <label class="label" for="u-pin">{{ editing.id ? 'Atur ulang PIN (kosongkan jika tidak diubah)' : 'PIN (4–6 angka)' }}</label>
            <input id="u-pin" :value="editing.pin" type="password" inputmode="numeric" autocomplete="new-password" class="input tracking-[0.4em]"
              @input="editing.pin = digits(($event.target as HTMLInputElement).value)">
          </div>
          <div v-if="editing.pin || !editing.id">
            <label class="label" for="u-pin2">Ulangi PIN</label>
            <input id="u-pin2" :value="editing.pin2" type="password" inputmode="numeric" autocomplete="new-password" class="input tracking-[0.4em]"
              @input="editing.pin2 = digits(($event.target as HTMLInputElement).value)">
          </div>
          <p class="text-xs text-ink-2">Pengguna diminta mengganti PIN ini sendiri setelah masuk. Jangan pakai PIN mudah ditebak (1234, 0000).</p>
        </template>
        <p v-else class="text-sm text-ink-2">Ganti PIN Anda lewat menu Lainnya › Ganti PIN.</p>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <button type="submit" class="hidden" />
      </form>
      <template #footer>
        <button v-if="editing.id && !editing.isOwner" class="btn-ghost text-danger mr-auto" @click="confirmOff = staff.find((s) => s.id === editing!.id) ?? null">Nonaktifkan</button>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="confirmOff" :title="`Nonaktifkan ${confirmOff.name}?`" danger confirm-text="Nonaktifkan" :busy="busy"
      message="Pengguna tidak bisa masuk lagi dan langsung dikeluarkan dari semua perangkat. Riwayat transaksinya tetap tersimpan."
      @confirm="setActive(confirmOff!, false)" @close="confirmOff = null" />
  </div>
</template>
