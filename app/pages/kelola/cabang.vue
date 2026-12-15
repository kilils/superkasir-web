<script setup lang="ts">
import { Plus, MapPin } from 'lucide-vue-next'

definePageMeta({ minRole: 'OWNER' })
useHead({ title: 'Cabang — SuperKasir' })

interface Branch { id: string; name: string; address: string; phone: string; is_active: boolean; sort_order: number }
interface Counts { devices: number; staff: number }
const session = useSession()
const toast = useToast()
const list = ref<Branch[]>([])
const counts = ref(new Map<string, Counts>())

async function load() {
  const sb = useSupabase()
  try {
    const [b, d, s] = await Promise.all([
      sbQuery<Branch[]>(sb.from('branches').select('id, name, address, phone, is_active, sort_order').order('sort_order').order('created_at')),
      staffFetch<{ branch_id: string; revoked_at: string | null }[]>('/api/devices').then((l) => l.filter((x) => !x.revoked_at)),
      sbQuery<{ branch_id: string }[]>(sb.from('staff_branches').select('branch_id')),
    ])
    list.value = b
    const m = new Map<string, Counts>()
    for (const x of b) m.set(x.id, { devices: 0, staff: 0 })
    for (const x of d) { const c = m.get(x.branch_id); if (c) c.devices++ }
    for (const x of s) { const c = m.get(x.branch_id); if (c) c.staff++ }
    counts.value = m
  } catch (e) { toast.error(errorMessage(e)) }
}
await load()

const editing = ref<Branch | null>(null)
const isNew = ref(false)
const busy = ref(false)
function add() {
  isNew.value = true
  editing.value = { id: '', name: '', address: '', phone: '', is_active: true, sort_order: (list.value.at(-1)?.sort_order ?? 0) + 1 }
}
function edit(b: Branch) { isNew.value = false; editing.value = { ...b } }
const activeCount = computed(() => list.value.filter((b) => b.is_active).length)

async function save() {
  const b = editing.value
  if (!b) return
  const name = b.name.trim()
  if (!name) { toast.error('Isi nama cabang'); return }
  if (!b.is_active && !isNew.value && activeCount.value <= 1 && list.value.find((x) => x.id === b.id)?.is_active) {
    toast.error('Minimal satu cabang harus aktif'); return
  }
  busy.value = true
  const row = { name, address: b.address.trim(), phone: b.phone.trim(), is_active: b.is_active, sort_order: b.sort_order }
  try {
    const sb = useSupabase()
    if (isNew.value) await sbQuery(sb.from('branches').insert({ ...row, store_id: session.store!.id }))
    else await sbQuery(sb.from('branches').update(row).eq('id', b.id))
    toast.success(isNew.value ? `Cabang ${name} ditambahkan` : `Cabang ${name} disimpan`)
    editing.value = null
    await Promise.all([load(), session.loadProfile().catch(() => {})])
  } catch (e) {
    const msg = errorMessage(e)
    toast.error(/duplicate|unique/i.test(msg) ? 'Nama cabang sudah dipakai' : msg)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Cabang" :subtitle="`${activeCount} cabang aktif`">
        <button class="btn-primary" @click="add"><Plus class="h-5 w-5" /> Cabang Baru</button>
      </PageHeader>
      <p class="text-sm text-ink-2 mb-4">
        Menu dikelola pusat; tiap cabang punya harga khusus, stok, perangkat, dan staf sendiri.
        Setelah menambah cabang: daftarkan perangkat di cabang itu (Perangkat), tugaskan staf (Pengguna), lalu atur harga di Menu Cabang.
      </p>
      <ul class="grid gap-3 sm:grid-cols-2">
        <li v-for="b in list" :key="b.id">
          <button class="card w-full text-left p-4 hover:shadow-md transition" :class="!b.is_active && 'opacity-60'" :aria-label="`Ubah cabang ${b.name}`" @click="edit(b)">
            <div class="flex items-center gap-2">
              <MapPin class="h-5 w-5 text-maroon shrink-0" />
              <span class="font-semibold flex-1 truncate">{{ b.name }}</span>
              <span v-if="b.id === session.branch?.id" class="text-[11px] font-semibold rounded px-1.5 bg-gold-100 text-gold-ink">Cabang ini</span>
              <span v-if="!b.is_active" class="text-[11px] font-semibold rounded px-1.5 bg-line/60">Nonaktif</span>
            </div>
            <div class="text-sm text-ink-2 mt-1 truncate">{{ b.address || 'Alamat belum diisi' }}<template v-if="b.phone"> · {{ b.phone }}</template></div>
            <div class="text-xs text-ink-3 mt-1">{{ counts.get(b.id)?.devices ?? 0 }} perangkat · {{ counts.get(b.id)?.staff ?? 0 }} staf ditugaskan</div>
          </button>
        </li>
      </ul>
    </div>

    <UiModal v-if="editing" :title="isNew ? 'Cabang Baru' : `Ubah ${editing.name}`" @close="editing = null">
      <form class="space-y-3 pb-2" @submit.prevent="save">
        <div><label class="label" for="br-name">Nama cabang</label><input id="br-name" v-model="editing.name" class="input" maxlength="40" placeholder="mis. Bogor Kota" autofocus></div>
        <div><label class="label" for="br-addr">Alamat (dicetak di struk)</label><input id="br-addr" v-model="editing.address" class="input" maxlength="200"></div>
        <div><label class="label" for="br-phone">Telepon / WA</label><input id="br-phone" v-model="editing.phone" class="input" maxlength="60"></div>
        <ToggleSwitch v-if="!isNew" v-model="editing.is_active" label="Cabang aktif" subtitle="Cabang nonaktif tidak muncul di laporan & pilihan cabang" />
      </form>
      <template #footer>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan</button>
      </template>
    </UiModal>
  </div>
</template>
