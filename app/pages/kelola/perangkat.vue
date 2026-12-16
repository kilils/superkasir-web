<script setup lang="ts">
import { MonitorSmartphone, ChefHat, Tv, Monitor } from 'lucide-vue-next'
import { fmtDateTime } from '~/utils/dates'

definePageMeta({ minRole: 'OWNER' })
useHead({ title: 'Perangkat — SuperKasir' })

interface Dev {
  id: string
  name: string
  code: string
  kind: 'POS' | 'KITCHEN' | 'TV'
  branch_id: string
  created_at: string
  last_seen_at: string | null
  revoked_at: string | null
  current: boolean
  auto_registered?: boolean
}
const session = useSession()
const toast = useToast()
const devices = ref<Dev[]>([])
const KIND = { POS: { label: 'Kasir', icon: Monitor }, KITCHEN: { label: 'Dapur', icon: ChefHat }, TV: { label: 'TV Dapur', icon: Tv } }
async function load() {
  try { devices.value = await staffFetch<Dev[]>('/api/devices') } catch (e) { toast.error(errorMessage(e)) }
}
await load()

/** Sakelar "Perangkat baru langsung bisa login". */
const openDevices = ref(false)
try { openDevices.value = (await staffFetch<{ open: boolean }>('/api/devices/open')).open } catch (e) { toast.error(errorMessage(e)) }
const guestCount = computed(() => devices.value.filter((d) => d.auto_registered && !d.revoked_at && !d.current).length)
const confirmOff = ref(false)
async function setOpen(open: boolean) {
  busy.value = true
  try {
    const r = await staffFetch<{ open: boolean; revoked: number }>('/api/devices/open', { method: 'PATCH', body: { open } })
    openDevices.value = r.open
    confirmOff.value = false
    toast.success(r.open ? 'Perangkat baru kini langsung bisa login' : `Pendaftaran otomatis dimatikan${r.revoked ? `, ${r.revoked} perangkat tamu dicabut` : ''}`)
    await load()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
function toggleOpen() {
  if (openDevices.value) confirmOff.value = true
  else setOpen(true)
}
const active = computed(() => devices.value.filter((d) => !d.revoked_at))
const revoked = computed(() => devices.value.filter((d) => d.revoked_at))

const renaming = ref<Dev | null>(null)
const newName = ref('')
const revoking = ref<Dev | null>(null)
const busy = ref(false)
async function rename() {
  busy.value = true
  try {
    await staffFetch(`/api/devices/${renaming.value!.id}`, { method: 'PATCH', body: { name: newName.value } })
    if (renaming.value!.current) {
      const d = useDevice()
      if (d.device.value) d.save(d.device.value.token, { ...d.device.value, name: newName.value.trim() })
    }
    toast.success('Nama perangkat disimpan')
    renaming.value = null
    await load()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
const showBranches = computed(() => session.branches.length > 1)
const branchName = (id: string) => session.branches.find((b) => b.id === id)?.name ?? '—'
const moving = ref<Dev | null>(null)
const moveTo = ref<string | null>(null)
async function move() {
  const d = moving.value!
  if (!moveTo.value || moveTo.value === d.branch_id) { moving.value = null; return }
  busy.value = true
  try {
    await staffFetch(`/api/devices/${d.id}`, { method: 'PATCH', body: { branchId: moveTo.value } })
    toast.success(`${d.name} dipindah ke ${branchName(moveTo.value)}`)
    moving.value = null
    if (d.current) {
      // Cabang kerja perangkat ini berubah: muat ulang profil & katalog cabang baru.
      try { await session.loadProfile() } catch (e) { toast.error(errorMessage(e)); await navigateTo('/login'); return }
      await useCatalog().load().catch(() => {})
    }
    await load()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
async function revoke() {
  busy.value = true
  try {
    await staffFetch(`/api/devices/${revoking.value!.id}`, { method: 'PATCH', body: { revoke: true } })
    toast.success(`${revoking.value!.name} dicabut`)
    revoking.value = null
    await load()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-3xl mx-auto p-4 lg:p-8">
      <PageHeader title="Perangkat" subtitle="Browser yang boleh dipakai untuk masuk dengan PIN" back="/kelola/pengguna" />
      <div class="card p-4 mb-4 flex items-start gap-4" :class="openDevices && 'border-2 border-warning/60'">
        <div class="flex-1">
          <div class="font-semibold">Perangkat baru langsung bisa login</div>
          <p class="text-sm text-ink-2 mt-1">Saat aktif, browser mana pun yang membuka alamat aplikasi otomatis terdaftar sebagai perangkat <b>Kasir</b> (cabang utama, bertanda <i>Tamu</i>) dan langsung ke layar PIN — cocok untuk demo.
            Siapa pun yang tahu alamatnya bisa mencoba PIN, jadi tebakan PIN dibatasi per jaringan. Matikan setelah selesai; semua perangkat tamu ikut dicabut.</p>
        </div>
        <button type="button" role="switch" :aria-checked="openDevices" aria-label="Perangkat baru langsung bisa login" :disabled="busy"
          class="relative mt-1 h-7 w-12 shrink-0 rounded-full transition" :class="openDevices ? 'bg-maroon' : 'bg-line'" @click="toggleOpen">
          <span class="absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all" :class="openDevices ? 'left-[22px]' : 'left-0.5'" />
        </button>
      </div>
      <p class="text-sm text-ink-2 mb-4">Untuk menambah perangkat<template v-if="openDevices"> selain perangkat tamu</template>: buka alamat aplikasi di perangkat baru, lalu Owner masuk dengan email & kata sandi. Cabut perangkat yang hilang atau tidak dipakai lagi.</p>
      <EmptyState v-if="!devices.length" :icon="MonitorSmartphone" title="Belum ada perangkat" />
      <ul class="card divide-y divide-line/50 mb-6">
        <li v-for="d in active" :key="d.id" class="flex items-center gap-3 px-4 py-3">
          <component :is="KIND[d.kind].icon" class="h-6 w-6 text-maroon shrink-0" />
          <div class="flex-1 min-w-0">
            <div class="font-semibold truncate">{{ d.name }} <span class="font-mono text-sm text-ink-2">{{ d.code }}</span>
              <span v-if="d.current" class="ml-1 text-[11px] rounded-full bg-success/10 text-success px-2">Perangkat ini</span>
              <span v-if="d.auto_registered" class="ml-1 text-[11px] rounded-full bg-warning/15 text-ink px-2">Tamu</span></div>
            <div class="text-sm text-ink-2">{{ KIND[d.kind].label }}<template v-if="showBranches"> · {{ branchName(d.branch_id) }}</template> · {{ d.last_seen_at ? `terakhir aktif ${fmtDateTime(d.last_seen_at, session.timezone)}` : 'belum pernah aktif' }}</div>
          </div>
          <button v-if="showBranches" class="btn-ghost h-9" :aria-label="`Pindah cabang ${d.name}`" @click="moving = d; moveTo = d.branch_id">Cabang</button>
          <button class="btn-ghost h-9" @click="renaming = d; newName = d.name">Ganti nama</button>
          <button class="btn-ghost h-9 text-danger" :aria-label="`Cabut ${d.name}`" @click="revoking = d">Cabut</button>
        </li>
      </ul>
      <template v-if="revoked.length">
        <h2 class="text-sm font-semibold text-ink-2 mb-2">Sudah dicabut</h2>
        <ul class="card divide-y divide-line/50 opacity-70">
          <li v-for="d in revoked" :key="d.id" class="px-4 py-3 text-sm">
            <span class="font-semibold">{{ d.name }}</span> <span class="font-mono text-ink-2">{{ d.code }}</span> · dicabut {{ fmtDateTime(d.revoked_at!, session.timezone) }}
          </li>
        </ul>
      </template>
    </div>
    <UiModal v-if="renaming" title="Ganti nama perangkat" @close="renaming = null">
      <label class="label" for="dev-name">Nama perangkat</label>
      <input id="dev-name" v-model="newName" class="input mb-2" maxlength="40" autofocus @keyup.enter="rename">
      <template #footer>
        <button class="btn-outline" @click="renaming = null">Batal</button>
        <button class="btn-primary" :disabled="busy || !newName.trim()" @click="rename">Simpan</button>
      </template>
    </UiModal>
    <UiModal v-if="moving" :title="`Cabang ${moving.name}`" @close="moving = null">
      <div class="flex flex-wrap gap-2 mb-3" role="radiogroup" aria-label="Pindah ke cabang">
        <button v-for="b in session.branches.filter((x) => x.is_active !== false)" :key="b.id" type="button" role="radio" class="chip"
          :class="moveTo === b.id && 'chip-on'" :aria-checked="moveTo === b.id" @click="moveTo = b.id">{{ b.name }}</button>
      </div>
      <p class="text-sm text-ink-2">Transaksi berikutnya dari perangkat ini tercatat di cabang baru. Staf yang tidak ditugaskan di cabang baru harus keluar.
        Tutup shift yang masih terbuka di perangkat ini terlebih dahulu.</p>
      <template #footer>
        <button class="btn-outline" @click="moving = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="move">Pindahkan</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="confirmOff" title="Matikan pendaftaran otomatis?" danger confirm-text="Matikan" :busy="busy"
      :message="guestCount ? `Browser baru harus didaftarkan Owner lagi, dan ${guestCount} perangkat tamu dicabut (staf di sana harus keluar).` : 'Browser baru harus didaftarkan Owner lagi.'"
      @confirm="setOpen(false)" @close="confirmOff = false" />
    <ConfirmDialog v-if="revoking" :title="`Cabut ${revoking.name}?`" danger confirm-text="Cabut" :busy="busy"
      :message="revoking.current ? 'Ini perangkat yang sedang Anda pakai. Setelah dicabut, perangkat ini harus didaftarkan ulang oleh Owner.' : 'Perangkat tidak bisa dipakai masuk lagi sampai didaftarkan ulang oleh Owner.'"
      @confirm="revoke" @close="revoking = null" />
  </div>
</template>
