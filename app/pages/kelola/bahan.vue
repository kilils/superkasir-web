<script setup lang="ts">
import { Plus, Wheat, History, Search } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { UNITS, fmtQty, fmtStock, fmtUnitCost, type IngredientStock, type Unit } from '#shared/ingredients'
import { fmtDateTime } from '~/utils/dates'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Bahan Baku — SuperKasir' })

const session = useSession()
const toast = useToast()
const ing = useIngredients()
const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
await ing.load(branchId.value)

const tab = ref<'stok' | 'riwayat'>('stok')
const query = ref('')
const lowOnly = ref(false)
const isLow = (i: IngredientStock) => i.stock <= i.low_stock
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return ing.list.value.filter((i) => (i.is_active || !q) && (!q || i.name.toLowerCase().includes(q)) && (!lowOnly.value || (i.is_active && isLow(i))))
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || Number(isLow(b)) - Number(isLow(a)) || a.name.localeCompare(b.name))
})
const totalValue = computed(() => ing.list.value.reduce((a, i) => a + Math.max(i.stock, 0) * i.avg_cost, 0))
const lowCount = computed(() => ing.list.value.filter((i) => i.is_active && isLow(i)).length)

// ---- Ubah stok (terbuang / hitung ulang)
const MODES = [
  { key: 'WASTE', label: 'Terbuang', hint: 'Rusak, basi, tumpah' },
  { key: 'ADJUST', label: 'Hitung ulang', hint: 'Isi jumlah sebenarnya. Untuk banyak bahan sekaligus pakai Stock Opname.' },
] as const
const adjusting = ref<IngredientStock | null>(null)
const mode = ref<(typeof MODES)[number]['key']>('WASTE')
const qty = ref<number | null>(null)
const note = ref('')
const busy = ref(false)
const cur = computed(() => (adjusting.value ? ing.byId.value.get(adjusting.value.id)?.stock ?? 0 : 0))
function openAdjust(i: IngredientStock) { adjusting.value = i; mode.value = 'WASTE'; qty.value = null; note.value = '' }
async function saveAdjust() {
  const i = adjusting.value
  if (!i || qty.value == null || qty.value < 0) { toast.error('Isi jumlah'); return }
  busy.value = true
  try {
    await rpc('adjust_ingredient', { p_ingredient: i.id, p_mode: mode.value, p_qty: qty.value, p_note: note.value.trim(), p_branch: branchId.value })
    toast.success('Stok bahan diperbarui')
    adjusting.value = null
    await refresh()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

// ---- Daftar bahan (kantor pusat)
interface Form { id?: string; name: string; unit: Unit; pack_name: string; pack_size: number | null; low_stock: number; is_active: boolean }
const editing = ref<Form | null>(null)
function openEdit(i?: IngredientStock) {
  editing.value = i ? { id: i.id, name: i.name, unit: i.unit, pack_name: i.pack_name, pack_size: i.pack_size, low_stock: i.low_stock, is_active: i.is_active }
    : { name: '', unit: 'g', pack_name: '', pack_size: null, low_stock: 0, is_active: true }
}
async function saveIngredient() {
  const f = editing.value!
  if (!f.name.trim()) { toast.error('Isi nama bahan'); return }
  if (f.pack_name.trim() && !(Number(f.pack_size) > 0)) { toast.error('Isi isi per kemasan'); return }
  busy.value = true
  const row = { name: f.name.trim(), unit: f.unit, pack_name: f.pack_name.trim(), pack_size: f.pack_name.trim() ? Number(f.pack_size) : null,
    low_stock: Math.max(0, Number(f.low_stock) || 0), is_active: f.is_active }
  try {
    const sb = useSupabase()
    if (f.id) await sbQuery(sb.from('ingredients').update(row).eq('id', f.id))
    else await sbQuery(sb.from('ingredients').insert({ ...row, store_id: session.store!.id }))
    toast.success(f.id ? 'Bahan disimpan' : `Bahan ${row.name} ditambahkan`)
    editing.value = null
    await ing.load(branchId.value)
  } catch (e) { toast.error(dbMessage(e, `Bahan ${row.name} sudah ada`)) } finally { busy.value = false }
}

// ---- Riwayat mutasi
interface Move { id: number; ingredient_id: string; ingredient_name: string; delta: number; stock_after: number; unit_cost: number; reason: string; note: string; staff_name: string; created_at: string }
const REASON: Record<string, string> = {
  PURCHASE: 'Pembelian', PURCHASE_VOID: 'Pembelian dibatalkan', SALE: 'Terjual', VOID: 'Transaksi batal',
  WASTE: 'Terbuang', ADJUST: 'Hitung ulang', OPNAME: 'Stock opname',
}
const moves = ref<Move[]>([])
async function loadMoves() {
  if (!branchId.value) return
  try {
    moves.value = await sbQuery<Move[]>(useSupabase().from('ingredient_movements')
      .select('id, ingredient_id, ingredient_name, delta, stock_after, unit_cost, reason, note, staff_name, created_at')
      .eq('branch_id', branchId.value).order('id', { ascending: false }).limit(300))
  } catch (e) { toast.error(errorMessage(e)) }
}
const unitOf = (id: string) => ing.byId.value.get(id)?.unit ?? ''
async function refresh() { await Promise.all([ing.load(branchId.value), tab.value === 'riwayat' ? loadMoves() : Promise.resolve()]) }
watch(branchId, refresh)
watch(tab, (t) => { if (t === 'riwayat') void loadMoves() })
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8">
      <PageHeader title="Bahan Baku" :subtitle="session.multiBranch ? `Stok bahan cabang ${branchName}` : 'Stok & harga rata-rata bahan'">
        <NuxtLink to="/kelola/pembelian" class="btn-outline">Pembelian</NuxtLink>
        <button v-if="session.hq" class="btn-primary" @click="openEdit()"><Plus class="h-5 w-5" /> Bahan Baru</button>
      </PageHeader>
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />

      <div class="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <div class="card p-4"><div class="text-sm text-ink-2">Nilai stok bahan</div><div class="text-xl font-bold" data-testid="stock-value">{{ formatRp(Math.round(totalValue)) }}</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Bahan menipis</div><div class="text-xl font-bold" :class="lowCount > 0 && 'text-warning'">{{ lowCount }}</div></div>
      </div>

      <div class="flex flex-wrap gap-2 mb-4" role="tablist">
        <button role="tab" :aria-selected="tab === 'stok'" class="chip" :class="tab === 'stok' && 'chip-on'" @click="tab = 'stok'"><Wheat class="h-4 w-4" /> Stok Bahan</button>
        <button role="tab" :aria-selected="tab === 'riwayat'" class="chip" :class="tab === 'riwayat' && 'chip-on'" @click="tab = 'riwayat'"><History class="h-4 w-4" /> Riwayat</button>
      </div>

      <template v-if="tab === 'stok'">
        <div class="flex flex-col sm:flex-row gap-2 mb-3">
          <div class="relative sm:w-72">
            <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input v-model="query" type="search" class="input pl-9" placeholder="Cari bahan" aria-label="Cari bahan">
          </div>
          <div class="flex gap-2">
            <button class="chip" :class="!lowOnly && 'chip-on'" @click="lowOnly = false">Semua</button>
            <button class="chip" :class="lowOnly && 'chip-on'" @click="lowOnly = true">Menipis ({{ lowCount }})</button>
          </div>
        </div>
        <EmptyState v-if="!shown.length" :icon="Wheat" :title="ing.list.value.length ? 'Bahan tidak ditemukan' : 'Belum ada bahan baku'"
          :text="session.hq ? 'Tambah bahan, lalu catat stok awal lewat Pembelian' : 'Kantor pusat belum menambahkan bahan'" />
        <div v-else class="card overflow-x-auto">
          <table class="w-full text-sm" data-testid="ingredient-table">
            <thead class="text-left text-ink-2 border-b border-line/60">
              <tr>
                <th class="px-4 py-2 font-medium">Bahan</th>
                <th class="px-2 py-2 font-medium text-right">Stok</th>
                <th class="px-2 py-2 font-medium text-right">Harga rata-rata</th>
                <th class="px-2 py-2 font-medium text-right">Nilai</th>
                <th class="px-4 py-2" />
              </tr>
            </thead>
            <tbody class="divide-y divide-line/50">
              <tr v-for="i in shown" :key="i.id" :class="!i.is_active && 'opacity-50'">
                <td class="px-4 py-2">
                  <button v-if="session.hq" class="font-semibold text-left hover:underline" :aria-label="`Edit bahan ${i.name}`" @click="openEdit(i)">{{ i.name }}</button>
                  <span v-else class="font-semibold">{{ i.name }}</span>
                  <div class="text-xs text-ink-2">
                    <template v-if="i.pack_name && i.pack_size">1 {{ i.pack_name }} = {{ fmtQty(i.pack_size, i.unit) }} · </template>menipis ≤ {{ fmtQty(i.low_stock, i.unit) }}<template v-if="!i.is_active"> · nonaktif</template>
                  </div>
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  <div class="font-semibold" :class="i.stock < 0 ? 'text-danger' : isLow(i) ? 'text-warning' : ''">{{ fmtStock(i.stock, i) }}</div>
                  <div v-if="i.is_active && isLow(i)" class="text-[11px] font-semibold" :class="i.stock <= 0 ? 'text-danger' : 'text-warning'">{{ i.stock <= 0 ? 'Habis' : 'Menipis' }}</div>
                </td>
                <td class="px-2 py-2 text-right tabular-nums text-ink-2">{{ fmtUnitCost(i.avg_cost, i.unit) }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ formatRp(Math.round(Math.max(i.stock, 0) * i.avg_cost)) }}</td>
                <td class="px-4 py-2 text-right"><button class="btn-ghost h-9" :aria-label="`Ubah stok ${i.name}`" @click="openAdjust(i)">Ubah</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else>
        <EmptyState v-if="!moves.length" :icon="History" title="Belum ada riwayat bahan" />
        <ul class="card divide-y divide-line/50">
          <li v-for="m in moves" :key="m.id" class="flex items-center gap-3 px-4 py-3">
            <div class="flex-1 min-w-0">
              <div class="font-semibold truncate">{{ m.ingredient_name }}</div>
              <div class="text-sm text-ink-2">{{ REASON[m.reason] ?? m.reason }} · {{ fmtDateTime(m.created_at, session.timezone) }} · {{ m.staff_name }}<template v-if="m.note"> · {{ m.note }}</template></div>
            </div>
            <div class="text-right tabular-nums">
              <div class="font-bold" :class="Number(m.delta) < 0 ? 'text-danger' : 'text-success'">{{ Number(m.delta) > 0 ? '+' : '' }}{{ fmtQty(Number(m.delta), unitOf(m.ingredient_id)) }}</div>
              <div class="text-xs text-ink-3">sisa {{ fmtQty(Number(m.stock_after), unitOf(m.ingredient_id)) }}</div>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <UiModal v-if="adjusting" :title="adjusting.name" @close="adjusting = null">
      <div class="space-y-4 pb-2">
        <p>Stok saat ini<template v-if="session.multiBranch"> di {{ branchName }}</template>: <b>{{ fmtStock(cur, adjusting) }}</b></p>
        <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis perubahan">
          <button v-for="m in MODES" :key="m.key" type="button" role="radio" :aria-checked="mode === m.key" class="chip justify-center h-10" :class="mode === m.key && 'chip-on'" @click="mode = m.key">{{ m.label }}</button>
        </div>
        <p class="text-sm text-ink-2">{{ MODES.find((m) => m.key === mode)?.hint }}</p>
        <div>
          <label class="label" for="ia-qty">{{ mode === 'ADJUST' ? `Jumlah sebenarnya (${adjusting.unit})` : `Jumlah terbuang (${adjusting.unit})` }}</label>
          <input id="ia-qty" v-model.number="qty" type="number" min="0" step="any" inputmode="decimal" class="input text-lg font-semibold" autofocus>
          <p v-if="qty != null && qty >= 0" class="text-sm text-ink-2 mt-1">Stok menjadi <b>{{ fmtStock(mode === 'WASTE' ? cur - qty : qty, adjusting) }}</b></p>
        </div>
        <div><label class="label" for="ia-note">Catatan</label><input id="ia-note" v-model="note" class="input" maxlength="200"></div>
        <p class="text-xs text-ink-2">Bahan masuk dicatat lewat <NuxtLink to="/kelola/pembelian" class="text-maroon underline">Pembelian</NuxtLink> agar harga rata-rata ikut terhitung.</p>
      </div>
      <template #footer>
        <button class="btn-outline" @click="adjusting = null">Batal</button>
        <button class="btn-primary" :disabled="busy || qty == null" @click="saveAdjust">Simpan</button>
      </template>
    </UiModal>

    <UiModal v-if="editing" :title="editing.id ? `Edit ${editing.name}` : 'Bahan Baru'" @close="editing = null">
      <form class="space-y-4 pb-2" @submit.prevent="saveIngredient">
        <div><label class="label" for="ig-name">Nama bahan</label><input id="ig-name" v-model="editing.name" class="input" maxlength="60" placeholder="mis. Ayam fillet" autofocus></div>
        <div>
          <div class="label">Satuan dasar (dipakai di resep)</div>
          <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Satuan dasar">
            <button v-for="u in UNITS" :key="u.v" type="button" role="radio" :aria-checked="editing.unit === u.v"
              class="rounded-xl border p-2 text-left" :class="editing.unit === u.v ? 'border-maroon border-2 bg-maroon-50' : 'border-line'" @click="editing.unit = u.v">
              <div class="font-semibold">{{ u.label }}</div><div class="text-xs text-ink-2">{{ u.hint }}</div>
            </button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label" for="ig-pack">Kemasan beli (opsional)</label><input id="ig-pack" v-model="editing.pack_name" class="input" maxlength="20" placeholder="kg, karung, dus"></div>
          <div><label class="label" for="ig-size">Isi per kemasan ({{ editing.unit }})</label>
            <input id="ig-size" v-model.number="editing.pack_size" type="number" min="0" step="any" class="input" :disabled="!editing.pack_name.trim()" placeholder="mis. 1000"></div>
        </div>
        <div><label class="label" for="ig-low">Peringatan menipis di ≤ ({{ editing.unit }})</label><input id="ig-low" v-model.number="editing.low_stock" type="number" min="0" step="any" class="input"></div>
        <ToggleSwitch v-if="editing.id" v-model="editing.is_active" label="Aktif" subtitle="Bahan nonaktif tidak muncul di pembelian & opname" />
        <button type="submit" class="hidden" />
      </form>
      <template #footer>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="saveIngredient">Simpan</button>
      </template>
    </UiModal>
  </div>
</template>
