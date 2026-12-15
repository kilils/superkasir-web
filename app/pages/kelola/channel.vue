<script setup lang="ts">
import { Plus, ChevronUp, ChevronDown, Store, Star } from 'lucide-vue-next'
import { formatNumber, formatPercent, formatRp } from '#shared/money'
import { applyMarkup, type Channel } from '#shared/catalog'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Channel & Harga — SuperKasir' })

const { catalog, toast, reload, swapOrder } = useCatalogAdmin()
const session = useSession()
await reload()
const list = computed(() => [...catalog.data.channels].sort((a, b) => a.sort_order - b.sort_order))
const defaultId = computed(() => session.settings.defaultChannelId || list.value.find((c) => c.is_active)?.id)
const ROUND = [0, 100, 500, 1000]

const editing = ref<(Partial<Channel> & { makeDefault: boolean }) | null>(null)
const confirmDelete = ref(false)
const busy = ref(false)
function open(c?: Channel) {
  editing.value = c ? { ...c, makeDefault: c.id === defaultId.value } : { name: '', markup_percent: 0, round_to: 0, is_active: true, makeDefault: false }
}
async function setDefault(id: string) {
  const s = session.store!
  const settings = { ...s.settings, defaultChannelId: id }
  await sbQuery(useSupabase().from('stores').update({ settings }).eq('id', s.id))
  s.settings = settings
}
async function save() {
  const e = editing.value
  if (!e?.name?.trim()) { toast.error('Nama channel wajib diisi'); return }
  const markup = Number(e.markup_percent) || 0
  if (markup < 0 || markup > 500) { toast.error('Markup tidak valid'); return }
  busy.value = true
  const sb = useSupabase()
  try {
    const row = { name: e.name.trim(), markup_percent: markup, round_to: e.round_to ?? 0, is_active: e.is_active }
    let id = e.id
    if (id) await sbQuery(sb.from('channels').update(row).eq('id', id))
    else {
      const next = Math.max(-1, ...catalog.data.channels.map((c) => c.sort_order)) + 1
      id = (await sbQuery<{ id: string }>(sb.from('channels').insert({ ...row, store_id: session.store!.id, sort_order: next }).select('id').single())).id
    }
    if (e.makeDefault && id !== defaultId.value) await setDefault(id!)
    toast.success('Channel disimpan')
    editing.value = null
    await reload()
  } catch (err) { toast.error(dbMessage(err)) } finally { busy.value = false }
}
async function remove() {
  const e = editing.value
  if (!e?.id) return
  if (e.id === defaultId.value) { toast.error('Channel utama tidak bisa dihapus. Jadikan channel lain sebagai utama dulu.'); confirmDelete.value = false; return }
  busy.value = true
  try {
    await sbQuery(useSupabase().from('channels').delete().eq('id', e.id))
    toast.success('Channel dihapus')
    editing.value = null
    await reload()
  } catch (err) { toast.error(errorMessage(err)) } finally { busy.value = false; confirmDelete.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-3xl mx-auto p-4 lg:p-8">
      <PageHeader title="Channel & Harga" subtitle="Harga bisa berbeda tiap channel (dine in, take away, ojol)">
        <button class="btn-primary" @click="open()"><Plus class="h-5 w-5" /> Channel Baru</button>
      </PageHeader>
      <p class="text-sm text-ink-2 mb-4">Atur markup otomatis (mis. +20% untuk GrabFood/GoFood karena komisi). Harga khusus per menu diatur di halaman edit menu.</p>
      <EmptyState v-if="!list.length" :icon="Store" title="Belum ada channel" />
      <ul class="card divide-y divide-line/50">
        <li v-for="(c, i) in list" :key="c.id" class="flex items-center gap-2 p-2 pl-4" :class="!c.is_active && 'opacity-60'">
          <button class="flex-1 min-w-0 text-left py-1" :aria-label="`Edit channel ${c.name}`" @click="open(c)">
            <span class="flex items-center gap-2 font-semibold">{{ c.name }}
              <span v-if="c.id === defaultId" class="inline-flex items-center gap-1 text-[11px] rounded-full bg-gold-100 text-gold-ink px-2"><Star class="h-3 w-3" /> Utama</span>
              <span v-if="!c.is_active" class="text-[11px] rounded-full bg-line/60 px-2">Nonaktif</span>
            </span>
            <span class="block text-sm text-ink-2">
              {{ c.markup_percent > 0 ? `Markup ${formatPercent(c.markup_percent)}` : 'Harga normal' }}<template v-if="c.markup_percent > 0 && c.round_to > 1"> · dibulatkan {{ formatNumber(c.round_to) }}</template>
            </span>
          </button>
          <button class="btn-ghost h-9 w-9 px-0" :disabled="i === 0" :aria-label="`Naikkan ${c.name}`" @click="swapOrder('channels', c, list[i - 1]!)"><ChevronUp class="h-5 w-5" /></button>
          <button class="btn-ghost h-9 w-9 px-0" :disabled="i === list.length - 1" :aria-label="`Turunkan ${c.name}`" @click="swapOrder('channels', c, list[i + 1]!)"><ChevronDown class="h-5 w-5" /></button>
        </li>
      </ul>
    </div>
    <UiModal v-if="editing" :title="editing.id ? 'Edit Channel' : 'Channel Baru'" @close="editing = null">
      <div class="space-y-4 pb-2">
        <div><label class="label" for="ch-name">Nama channel</label><input id="ch-name" v-model="editing.name" class="input" maxlength="40" autofocus></div>
        <div>
          <label class="label" for="ch-markup">Markup harga (%)</label>
          <input id="ch-markup" v-model.number="editing.markup_percent" type="number" min="0" max="500" step="0.5" class="input">
        </div>
        <div>
          <div class="label">Bulatkan ke atas</div>
          <div class="flex flex-wrap gap-2">
            <button v-for="r in ROUND" :key="r" type="button" class="chip" :class="editing.round_to === r && 'chip-on'" @click="editing.round_to = r">{{ r ? formatNumber(r) : 'Tidak' }}</button>
          </div>
        </div>
        <p v-if="(editing.markup_percent ?? 0) > 0" class="text-sm text-ink-2">Contoh: Rp17.000 → {{ formatRp(applyMarkup(17000, { markup_percent: Number(editing.markup_percent), round_to: editing.round_to ?? 0 })) }}</p>
        <ToggleSwitch v-model="editing.is_active!" label="Aktif" subtitle="Bisa dipilih di kasir" />
        <ToggleSwitch v-model="editing.makeDefault" label="Jadikan channel utama" subtitle="Terpilih otomatis di setiap transaksi baru" />
      </div>
      <template #footer>
        <button v-if="editing.id" class="btn-ghost text-danger mr-auto" @click="confirmDelete = true">Hapus</button>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="confirmDelete && editing" :title="`Hapus channel ${editing.name}?`" danger confirm-text="Hapus" :busy="busy"
      message="Harga khusus menu untuk channel ini ikut terhapus. Riwayat transaksi tetap tersimpan." @confirm="remove" @close="confirmDelete = false" />
  </div>
</template>
