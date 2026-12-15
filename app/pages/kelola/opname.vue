<script setup lang="ts">
import { ClipboardCheck, History, Search } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { fmtQty, fmtStock } from '#shared/ingredients'
import { fmtDateTime } from '~/utils/dates'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Stock Opname — SuperKasir' })

interface Opname { id: string; note: string; staff_name: string; item_count: number; diff_count: number; value_diff: number; created_at: string }
interface OItem { id: string; ingredient_name: string; unit: string; system_qty: number; counted_qty: number; diff: number; value_diff: number }

const session = useSession()
const toast = useToast()
const ing = useIngredients()
const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
const tab = ref<'hitung' | 'riwayat'>('hitung')
const query = ref('')
const counted = ref<Record<string, number | null>>({})
const note = ref('')
const busy = ref(false)

const active = computed(() => ing.list.value.filter((i) => i.is_active))
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return active.value.filter((i) => !q || i.name.toLowerCase().includes(q))
})
const filledVal = (id: string) => {
  const v = counted.value[id]
  return v === null || v === undefined || String(v).trim() === '' ? null : Number(v)
}
const diffOf = (id: string) => {
  const v = filledVal(id)
  return v === null ? null : Math.round((v - (ing.byId.value.get(id)?.stock ?? 0)) * 1000) / 1000
}
const filled = computed(() => active.value.filter((i) => filledVal(i.id) !== null))
const diffCount = computed(() => filled.value.filter((i) => diffOf(i.id) !== 0).length)
const valueDiff = computed(() => filled.value.reduce((a, i) => a + Math.round((diffOf(i.id) ?? 0) * i.avg_cost), 0))
const fmtDiff = (n: number, unit: string) => `${n > 0 ? '+' : ''}${fmtQty(n, unit)}`
const fmtSignedRp = (n: number) => `${n < 0 ? '-' : n > 0 ? '+' : ''}${formatRp(Math.abs(n))}`

async function save() {
  if (!filled.value.length) { toast.error('Isi hasil hitung minimal satu bahan'); return }
  if (filled.value.some((i) => (filledVal(i.id) ?? 0) < 0)) { toast.error('Hasil hitung tidak boleh minus'); return }
  busy.value = true
  try {
    const r = await rpc<{ items: number; diffs: number; value_diff: number }>('save_opname', { p: {
      branch_id: branchId.value, note: note.value.trim(),
      items: filled.value.map((i) => ({ ingredient_id: i.id, counted: filledVal(i.id) })),
    } })
    toast.success(`Stock opname disimpan: ${r.items} bahan, ${r.diffs} selisih`)
    counted.value = {}
    note.value = ''
    await Promise.all([ing.load(branchId.value), loadHistory()])
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

// ---- Riwayat
const history = ref<Opname[]>([])
async function loadHistory() {
  if (!branchId.value) return
  try {
    history.value = await sbQuery<Opname[]>(useSupabase().from('stock_opnames')
      .select('id, note, staff_name, item_count, diff_count, value_diff, created_at').eq('branch_id', branchId.value)
      .order('created_at', { ascending: false }).limit(100))
  } catch (e) { toast.error(errorMessage(e)) }
}
const detail = ref<Opname | null>(null)
const items = ref<OItem[]>([])
async function openDetail(o: Opname) {
  detail.value = o
  items.value = []
  try {
    items.value = (await sbQuery<OItem[]>(useSupabase().from('stock_opname_items')
      .select('id, ingredient_name, unit, system_qty, counted_qty, diff, value_diff').eq('opname_id', o.id).order('ingredient_name')))
      .map((i) => ({ ...i, system_qty: Number(i.system_qty), counted_qty: Number(i.counted_qty), diff: Number(i.diff) }))
  } catch (e) { toast.error(errorMessage(e)) }
}
watch(branchId, (b) => { counted.value = {}; void ing.load(b); void loadHistory() }, { immediate: true })
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Stock Opname" :subtitle="session.multiBranch ? `Hitung fisik bahan cabang ${branchName}` : 'Hitung fisik stok bahan'">
        <NuxtLink to="/kelola/bahan" class="btn-outline">Bahan Baku</NuxtLink>
      </PageHeader>
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />
      <div class="flex gap-2 mb-4" role="tablist">
        <button role="tab" :aria-selected="tab === 'hitung'" class="chip" :class="tab === 'hitung' && 'chip-on'" @click="tab = 'hitung'"><ClipboardCheck class="h-4 w-4" /> Hitung</button>
        <button role="tab" :aria-selected="tab === 'riwayat'" class="chip" :class="tab === 'riwayat' && 'chip-on'" @click="tab = 'riwayat'"><History class="h-4 w-4" /> Riwayat</button>
      </div>

      <template v-if="tab === 'hitung'">
        <EmptyState v-if="!ing.loading.value && !active.length" :icon="ClipboardCheck" title="Belum ada bahan baku" />
        <template v-else>
          <p class="text-sm text-ink-2 mb-3">Isi jumlah hasil hitung fisik. Bahan yang dikosongkan tidak diubah. Selisih dicatat ke riwayat stok dengan harga rata-rata.</p>
          <div class="relative mb-3">
            <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input v-model="query" class="input pl-9" placeholder="Cari bahan" aria-label="Cari bahan">
          </div>
          <div class="card overflow-x-auto mb-4">
            <table class="w-full text-sm" data-testid="opname-table">
              <thead class="text-left text-ink-2 border-b border-line/60">
                <tr><th class="px-4 py-2 font-medium">Bahan</th><th class="px-4 py-2 font-medium text-right">Stok sistem</th><th class="px-4 py-2 font-medium w-40">Hasil hitung</th><th class="px-4 py-2 font-medium text-right">Selisih</th></tr>
              </thead>
              <tbody class="divide-y divide-line/40">
                <tr v-for="i in shown" :key="i.id">
                  <td class="px-4 py-2 font-semibold">{{ i.name }}</td>
                  <td class="px-4 py-2 text-right tabular-nums" :class="i.stock < 0 && 'text-danger'">{{ fmtStock(i.stock, i) }}</td>
                  <td class="px-4 py-2">
                    <div class="flex items-center gap-1.5">
                      <input v-model.number="counted[i.id]" type="number" min="0" step="any" inputmode="decimal" class="input h-10" :aria-label="`Hasil hitung ${i.name}`">
                      <span class="text-ink-2">{{ i.unit }}</span>
                    </div>
                  </td>
                  <td class="px-4 py-2 text-right tabular-nums">
                    <template v-if="diffOf(i.id) !== null">
                      <span :class="diffOf(i.id)! < 0 ? 'text-danger' : diffOf(i.id)! > 0 ? 'text-success' : 'text-ink-3'">{{ diffOf(i.id) === 0 ? 'Cocok' : fmtDiff(diffOf(i.id)!, i.unit) }}</span>
                      <div v-if="diffOf(i.id) !== 0" class="text-xs text-ink-2">{{ fmtSignedRp(Math.round(diffOf(i.id)! * i.avg_cost)) }}</div>
                    </template>
                    <span v-else class="text-ink-3">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="card p-4 flex flex-wrap items-end gap-3">
            <div class="flex-1 min-w-48"><label class="label" for="op-note">Catatan</label><input id="op-note" v-model="note" class="input" maxlength="200" placeholder="mis. Opname akhir bulan"></div>
            <div class="text-sm" data-testid="opname-summary">
              <div>{{ filled.length }} dihitung · {{ diffCount }} selisih</div>
              <div class="font-bold" :class="valueDiff < 0 && 'text-danger'">Nilai selisih {{ fmtSignedRp(valueDiff) }}</div>
            </div>
            <button class="btn-primary" :disabled="busy || !filled.length" @click="save">Simpan Opname</button>
          </div>
        </template>
      </template>

      <template v-else>
        <EmptyState v-if="!history.length" :icon="History" title="Belum ada stock opname" />
        <ul v-else class="card divide-y divide-line/50">
          <li v-for="o in history" :key="o.id">
            <button class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-maroon-50" @click="openDetail(o)">
              <div class="flex-1 min-w-0">
                <div class="font-semibold">{{ o.item_count }} bahan · {{ o.diff_count }} selisih</div>
                <div class="text-sm text-ink-2">{{ fmtDateTime(o.created_at, session.timezone) }} · {{ o.staff_name }}<template v-if="o.note"> · {{ o.note }}</template></div>
              </div>
              <div class="font-bold tabular-nums" :class="o.value_diff < 0 && 'text-danger'">{{ fmtSignedRp(Number(o.value_diff)) }}</div>
            </button>
          </li>
        </ul>
      </template>
    </div>

    <UiModal v-if="detail" title="Detail Stock Opname" wide @close="detail = null">
      <p class="text-sm text-ink-2 mb-3">{{ fmtDateTime(detail.created_at, session.timezone) }} · {{ detail.staff_name }}<template v-if="detail.note"> · {{ detail.note }}</template></p>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-ink-2 border-b border-line/60">
            <tr><th class="py-2 pr-3 font-medium">Bahan</th><th class="py-2 px-3 font-medium text-right">Sistem</th><th class="py-2 px-3 font-medium text-right">Hitung</th><th class="py-2 px-3 font-medium text-right">Selisih</th><th class="py-2 pl-3 font-medium text-right">Nilai</th></tr>
          </thead>
          <tbody class="divide-y divide-line/40">
            <tr v-for="i in items" :key="i.id">
              <td class="py-2 pr-3 font-semibold">{{ i.ingredient_name }}</td>
              <td class="py-2 px-3 text-right tabular-nums">{{ fmtQty(i.system_qty, i.unit) }}</td>
              <td class="py-2 px-3 text-right tabular-nums">{{ fmtQty(i.counted_qty, i.unit) }}</td>
              <td class="py-2 px-3 text-right tabular-nums" :class="i.diff < 0 ? 'text-danger' : i.diff > 0 ? 'text-success' : 'text-ink-3'">{{ i.diff === 0 ? 'Cocok' : fmtDiff(i.diff, i.unit) }}</td>
              <td class="py-2 pl-3 text-right tabular-nums">{{ fmtSignedRp(Number(i.value_diff)) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <template #footer><button class="btn-outline" @click="detail = null">Tutup</button></template>
    </UiModal>
  </div>
</template>
