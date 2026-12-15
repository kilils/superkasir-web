<script setup lang="ts">
import { Package, History } from 'lucide-vue-next'
import type { Product } from '#shared/catalog'
import { fmtDateTime } from '~/utils/dates'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Stok — SuperKasir' })

const { catalog, toast, reload } = useCatalogAdmin()
const session = useSession()
await reload()
/** Cabang yang stoknya dikelola (stok dicatat per cabang). */
const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
/** Stok cabang terpilih: product_id -> stok. */
const stockMap = ref(new Map<string, number>())
async function loadStock() {
  if (!branchId.value) return
  try {
    const rows = await sbQuery<{ product_id: string; stock: number }[]>(useSupabase().from('product_branches').select('product_id, stock').eq('branch_id', branchId.value))
    stockMap.value = new Map(rows.map((r) => [r.product_id, Number(r.stock)]))
  } catch (e) { toast.error(errorMessage(e)) }
}
await loadStock()
type Row = Product & { branchStock: number }
const rows = computed<Row[]>(() => catalog.data.products.map((p) => ({ ...p, branchStock: stockMap.value.get(p.id) ?? 0 })))
const tab = ref<'stok' | 'riwayat'>('stok')
const lowOnly = ref(false)
const tracked = computed(() => rows.value.filter((p) => p.track_stock))
const low = (p: Row) => p.branchStock <= p.low_stock_threshold
const shown = computed(() => (lowOnly.value ? tracked.value.filter(low) : tracked.value).slice().sort((a, b) => Number(low(b)) - Number(low(a)) || a.name.localeCompare(b.name)))
const untracked = computed(() => rows.value.filter((p) => !p.track_stock))

const MODES = [
  { key: 'RESTOCK', label: 'Tambah', hint: 'Barang masuk / belanja' },
  { key: 'WASTE', label: 'Kurangi', hint: 'Rusak, basi, terbuang' },
  { key: 'ADJUST', label: 'Hitung ulang', hint: 'Isi jumlah hasil hitung (stock opname)' },
] as const
const REASON: Record<string, string> = { SALE: 'Terjual', VOID: 'Transaksi batal', RESTOCK: 'Tambah stok', ADJUST: 'Hitung ulang', WASTE: 'Rusak/terbuang' }
const adjusting = ref<Row | null>(null)
const mode = ref<(typeof MODES)[number]['key']>('RESTOCK')
const qty = ref<number | null>(null)
const note = ref('')
const busy = ref(false)
/** Stok terkini menu yang sedang diubah (ikut berubah bila data cabang selesai dimuat). */
const curStock = computed(() => (adjusting.value ? stockMap.value.get(adjusting.value.id) ?? 0 : 0))
function open(p: Row) { adjusting.value = p; mode.value = 'RESTOCK'; qty.value = null; note.value = '' }
async function refresh() {
  await Promise.all([loadStock(), tab.value === 'riwayat' ? loadMoves() : Promise.resolve()])
  // Stok cabang kerja ikut tampil di kasir.
  if (branchId.value === session.branch?.id) await reload()
}
async function saveAdjust() {
  const p = adjusting.value
  if (!p || qty.value == null || qty.value < 0) { toast.error('Isi jumlah'); return }
  busy.value = true
  try {
    await rpc('adjust_stock', { p_product: p.id, p_mode: mode.value, p_qty: qty.value, p_note: note.value.trim(), p_branch: branchId.value })
    toast.success('Stok diperbarui')
    adjusting.value = null
    await refresh()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
async function track(p: Row) {
  try {
    await sbQuery(useSupabase().from('products').update({ track_stock: true }).eq('id', p.id))
    await reload()
    open({ ...p, track_stock: true })
    mode.value = 'ADJUST'
  } catch (e) { toast.error(errorMessage(e)) }
}

interface Move { id: string; product_name: string; delta: number; stock_after: number; reason: string; note: string; staff_name: string; created_at: string }
const moves = ref<Move[]>([])
async function loadMoves() {
  if (!branchId.value) return
  try {
    moves.value = await sbQuery<Move[]>(useSupabase().from('stock_movements').select('id, product_name, delta, stock_after, reason, note, staff_name, created_at')
      .eq('branch_id', branchId.value).order('created_at', { ascending: false }).limit(200))
  } catch (e) { toast.error(errorMessage(e)) }
}
watch(branchId, () => { void loadStock(); if (tab.value === 'riwayat') void loadMoves() })
watch(tab, (t) => { if (t === 'riwayat') void loadMoves() })
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Stok" :subtitle="session.multiBranch ? `Stok cabang ${branchName}` : 'Stok menu & riwayat perubahan'" />
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />
      <div class="flex gap-2 mb-4" role="tablist">
        <button role="tab" :aria-selected="tab === 'stok'" class="chip" :class="tab === 'stok' && 'chip-on'" @click="tab = 'stok'"><Package class="h-4 w-4" /> Stok Menu</button>
        <button role="tab" :aria-selected="tab === 'riwayat'" class="chip" :class="tab === 'riwayat' && 'chip-on'" @click="tab = 'riwayat'"><History class="h-4 w-4" /> Riwayat</button>
      </div>

      <template v-if="tab === 'stok'">
        <div class="flex gap-2 mb-3">
          <button class="chip" :class="!lowOnly && 'chip-on'" @click="lowOnly = false">Semua ({{ tracked.length }})</button>
          <button class="chip" :class="lowOnly && 'chip-on'" @click="lowOnly = true">Menipis/habis ({{ tracked.filter(low).length }})</button>
        </div>
        <EmptyState v-if="!shown.length" :icon="Package" :title="lowOnly ? 'Tidak ada stok menipis' : 'Belum ada menu yang dilacak stoknya'" :text="session.hq ? 'Aktifkan &quot;Lacak&quot; pada menu di bawah' : 'Minta kantor pusat mengaktifkan pelacakan stok'" />
        <ul class="card divide-y divide-line/50 mb-6">
          <li v-for="p in shown" :key="p.id" class="flex items-center gap-3 px-4 py-3">
            <div class="flex-1 min-w-0">
              <div class="font-semibold truncate">{{ p.name }}</div>
              <div class="text-sm text-ink-2">Peringatan di ≤ {{ p.low_stock_threshold }}</div>
            </div>
            <div class="text-right">
              <div class="text-xl font-bold" :class="p.branchStock <= 0 ? 'text-danger' : low(p) ? 'text-warning' : ''">{{ p.branchStock }}</div>
              <div v-if="low(p)" class="text-[11px] font-semibold" :class="p.branchStock <= 0 ? 'text-danger' : 'text-warning'">{{ p.branchStock <= 0 ? 'Habis' : 'Menipis' }}</div>
            </div>
            <button class="btn-outline h-9" :aria-label="`Ubah stok ${p.name}`" @click="open(p)">Ubah</button>
          </li>
        </ul>
        <template v-if="session.hq">
        <h2 v-if="untracked.length" class="text-sm font-semibold text-maroon mb-2">Tidak dilacak</h2>
        <ul class="card divide-y divide-line/50">
          <li v-for="p in untracked" :key="p.id" class="flex items-center gap-3 px-4 py-2">
            <span class="flex-1 min-w-0 truncate">{{ p.name }}</span>
            <button class="btn-ghost h-9" :aria-label="`Lacak stok ${p.name}`" @click="track(p)">Lacak</button>
          </li>
        </ul>
        </template>
      </template>

      <template v-else>
        <EmptyState v-if="!moves.length" :icon="History" title="Belum ada riwayat stok" />
        <ul class="card divide-y divide-line/50">
          <li v-for="m in moves" :key="m.id" class="flex items-center gap-3 px-4 py-3">
            <div class="flex-1 min-w-0">
              <div class="font-semibold truncate">{{ m.product_name }}</div>
              <div class="text-sm text-ink-2">{{ REASON[m.reason] ?? m.reason }} · {{ fmtDateTime(m.created_at, session.timezone) }} · {{ m.staff_name }}<template v-if="m.note"> · {{ m.note }}</template></div>
            </div>
            <div class="text-right">
              <div class="font-bold" :class="m.delta < 0 ? 'text-danger' : 'text-success'">{{ m.delta > 0 ? '+' : '' }}{{ m.delta }}</div>
              <div class="text-xs text-ink-3">sisa {{ m.stock_after }}</div>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <UiModal v-if="adjusting" :title="adjusting.name" @close="adjusting = null">
      <div class="space-y-4 pb-2">
        <p>Stok saat ini<template v-if="session.multiBranch"> di {{ branchName }}</template>: <b>{{ curStock }}</b></p>
        <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Jenis perubahan">
          <button v-for="m in MODES" :key="m.key" type="button" role="radio" :aria-checked="mode === m.key" class="chip justify-center h-10" :class="mode === m.key && 'chip-on'" @click="mode = m.key">{{ m.label }}</button>
        </div>
        <p class="text-sm text-ink-2">{{ MODES.find((m) => m.key === mode)?.hint }}</p>
        <div>
          <label class="label" for="adj-qty">{{ mode === 'ADJUST' ? 'Jumlah stok sebenarnya' : 'Jumlah' }}</label>
          <input id="adj-qty" v-model.number="qty" type="number" min="0" inputmode="numeric" class="input text-lg font-semibold" autofocus>
          <p v-if="qty != null && qty >= 0" class="text-sm text-ink-2 mt-1">
            Stok menjadi <b>{{ mode === 'RESTOCK' ? curStock + qty : mode === 'WASTE' ? curStock - qty : qty }}</b>
          </p>
        </div>
        <div><label class="label" for="adj-note">Catatan</label><input id="adj-note" v-model="note" class="input" maxlength="200"></div>
      </div>
      <template #footer>
        <button class="btn-outline" @click="adjusting = null">Batal</button>
        <button class="btn-primary" :disabled="busy || qty == null" @click="saveAdjust">Simpan</button>
      </template>
    </UiModal>
  </div>
</template>
