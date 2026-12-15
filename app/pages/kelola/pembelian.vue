<script setup lang="ts">
import { Plus, ShoppingBasket, Trash2 } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { fmtQty, fmtUnitCost, toBaseQty, weightedAvg } from '#shared/ingredients'
import { fmtDay, fmtDateTime } from '~/utils/dates'
import { localNow } from '#shared/schedule'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Pembelian — SuperKasir' })

interface Purchase { id: string; supplier: string; note: string; purchased_on: string; total: number; staff_name: string; status: 'POSTED' | 'VOID'; void_reason: string | null; voided_by: string | null; created_at: string }
interface PItem { id: string; ingredient_name: string; unit: string; qty: number; pack_qty: number | null; pack_name: string; cost: number }

const session = useSession()
const toast = useToast()
const ing = useIngredients()
const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
const range = ref<[string, string]>(['', ''])
const list = ref<Purchase[]>([])
const loading = ref(false)
async function load() {
  if (!range.value[0] || !branchId.value) return
  loading.value = true
  try {
    list.value = await sbQuery<Purchase[]>(useSupabase().from('purchases')
      .select('id, supplier, note, purchased_on, total, staff_name, status, void_reason, voided_by, created_at')
      .eq('branch_id', branchId.value).gte('purchased_on', range.value[0]).lte('purchased_on', range.value[1])
      .order('purchased_on', { ascending: false }).order('created_at', { ascending: false }))
  } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
watch([range, branchId], load)
watch(branchId, (b) => { void ing.load(b) }, { immediate: true })
const posted = computed(() => list.value.filter((p) => p.status === 'POSTED'))
const total = computed(() => posted.value.reduce((a, p) => a + Number(p.total), 0))

// ---- Pembelian baru
interface Row { ingredient_id: string; qty: number | null; usePack: boolean; cost: number }
const form = ref<{ supplier: string; note: string; purchased_on: string; rows: Row[] } | null>(null)
const busy = ref(false)
const active = computed(() => ing.list.value.filter((i) => i.is_active))
const newRow = (): Row => ({ ingredient_id: '', qty: null, usePack: false, cost: 0 })
function openNew() {
  form.value = { supplier: '', note: '', purchased_on: localNow(session.timezone).date, rows: [newRow()] }
}
function setIngredient(r: Row, id: string) {
  r.ingredient_id = id
  r.usePack = !!ing.byId.value.get(id)?.pack_size
}
const baseQty = (r: Row) => toBaseQty(r.qty ?? 0, r.usePack, ing.byId.value.get(r.ingredient_id)?.pack_size ?? null)
const filled = computed(() => (form.value?.rows ?? []).filter((r) => r.ingredient_id && baseQty(r) > 0))
const formTotal = computed(() => filled.value.reduce((a, r) => a + r.cost, 0))
async function save() {
  const f = form.value!
  const bad = f.rows.find((r) => r.ingredient_id && !(baseQty(r) > 0))
  if (bad) { toast.error(`Isi jumlah ${ing.byId.value.get(bad.ingredient_id)?.name}`); return }
  if (!filled.value.length) { toast.error('Isi minimal satu bahan'); return }
  busy.value = true
  try {
    const items = filled.value.map((r) => {
      const i = ing.byId.value.get(r.ingredient_id)!
      return { ingredient_id: r.ingredient_id, qty: baseQty(r), cost: r.cost,
        pack_qty: r.usePack ? r.qty : null, pack_name: r.usePack ? i.pack_name : '' }
    })
    await rpc('save_purchase', { p: { branch_id: branchId.value, supplier: f.supplier.trim(), note: f.note.trim(), purchased_on: f.purchased_on, items } })
    toast.success(`Pembelian ${formatRp(formTotal.value)} disimpan`)
    form.value = null
    await Promise.all([load(), ing.load(branchId.value)])
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

// ---- Detail & batal
const detail = ref<Purchase | null>(null)
const items = ref<PItem[]>([])
const voiding = ref(false)
async function openDetail(p: Purchase) {
  detail.value = p
  items.value = []
  try {
    items.value = await sbQuery<PItem[]>(useSupabase().from('purchase_items')
      .select('id, ingredient_name, unit, qty, pack_qty, pack_name, cost').eq('purchase_id', p.id).order('sort_order'))
  } catch (e) { toast.error(errorMessage(e)) }
}
async function voidPurchase(reason: string) {
  busy.value = true
  try {
    await rpc('void_purchase', { p_purchase: detail.value!.id, p_reason: reason })
    toast.success('Pembelian dibatalkan; stok bahan dikurangi')
    voiding.value = false
    detail.value = null
    await Promise.all([load(), ing.load(branchId.value)])
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Pembelian" :subtitle="session.multiBranch ? `Belanja bahan cabang ${branchName}` : 'Belanja bahan baku'">
        <NuxtLink to="/kelola/bahan" class="btn-outline">Bahan Baku</NuxtLink>
        <button class="btn-primary" :disabled="!active.length" @click="openNew"><Plus class="h-5 w-5" /> Pembelian Baru</button>
      </PageHeader>
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />
      <DateRangeBar v-model="range" initial="month" class="mb-4" />
      <p v-if="!ing.loading.value && !active.length" class="rounded-xl bg-gold-100 text-gold-ink p-3 text-sm mb-4">
        Belum ada bahan baku. {{ session.hq ? 'Tambahkan dulu di halaman Bahan Baku.' : 'Minta kantor pusat menambahkan bahan.' }}
      </p>
      <div class="card p-4 mb-4 flex items-center justify-between" :class="loading && 'opacity-60'">
        <div><div class="text-sm text-ink-2">Total belanja</div><div class="text-xl font-bold" data-testid="purchase-total">{{ formatRp(total) }}</div></div>
        <div class="text-sm text-ink-2">{{ posted.length }} pembelian</div>
      </div>
      <EmptyState v-if="!list.length" :icon="ShoppingBasket" title="Belum ada pembelian" text="Catat belanja bahan agar stok & HPP terhitung. Stok awal juga dicatat sebagai pembelian." />
      <ul class="card divide-y divide-line/50">
        <li v-for="p in list" :key="p.id">
          <button class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-maroon-50" :class="p.status === 'VOID' && 'opacity-60'" @click="openDetail(p)">
            <div class="flex-1 min-w-0">
              <div class="font-semibold truncate">{{ p.supplier || 'Tanpa pemasok' }}<span v-if="p.status === 'VOID'" class="ml-2 text-[11px] rounded px-1.5 bg-danger/10 text-danger">Dibatalkan</span></div>
              <div class="text-sm text-ink-2">{{ fmtDay(p.purchased_on) }} · {{ p.staff_name }}<template v-if="p.note"> · {{ p.note }}</template></div>
            </div>
            <div class="font-bold tabular-nums" :class="p.status === 'VOID' && 'line-through'">{{ formatRp(Number(p.total)) }}</div>
          </button>
        </li>
      </ul>
    </div>

    <UiModal v-if="form" title="Pembelian Baru" wide @close="form = null">
      <div class="space-y-4 pb-2">
        <div class="grid sm:grid-cols-3 gap-3">
          <div class="sm:col-span-2"><label class="label" for="pu-sup">Pemasok / toko</label><input id="pu-sup" v-model="form.supplier" class="input" maxlength="60" placeholder="mis. Pasar Cibinong"></div>
          <div><label class="label" for="pu-date">Tanggal</label><input id="pu-date" v-model="form.purchased_on" type="date" class="input"></div>
        </div>
        <div class="space-y-3">
          <div v-for="(r, idx) in form.rows" :key="idx" class="rounded-xl border border-line/70 p-3 grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto] items-end" data-testid="purchase-row">
            <div>
              <label class="label" :for="`pu-ing-${idx}`">Bahan</label>
              <select :id="`pu-ing-${idx}`" class="input" :value="r.ingredient_id" @change="setIngredient(r, ($event.target as HTMLSelectElement).value)">
                <option value="" disabled>Pilih bahan</option>
                <option v-for="i in active" :key="i.id" :value="i.id">{{ i.name }}</option>
              </select>
            </div>
            <div>
              <label class="label" :for="`pu-qty-${idx}`">Jumlah{{ r.ingredient_id ? ` (${r.usePack ? ing.byId.value.get(r.ingredient_id)?.pack_name : ing.byId.value.get(r.ingredient_id)?.unit})` : '' }}</label>
              <input :id="`pu-qty-${idx}`" v-model.number="r.qty" type="number" min="0" step="any" inputmode="decimal" class="input">
              <button v-if="r.ingredient_id && ing.byId.value.get(r.ingredient_id)?.pack_size" type="button" class="text-xs text-maroon underline mt-1"
                @click="r.usePack = !r.usePack">Isi dalam {{ r.usePack ? ing.byId.value.get(r.ingredient_id)?.unit : ing.byId.value.get(r.ingredient_id)?.pack_name }}</button>
            </div>
            <MoneyInput :id="`pu-cost-${idx}`" v-model="r.cost" label="Total harga" />
            <button type="button" class="btn-ghost h-11 w-11 px-0 text-danger" :aria-label="`Hapus baris ${idx + 1}`" :disabled="form.rows.length === 1" @click="form.rows.splice(idx, 1)"><Trash2 class="h-4 w-4" /></button>
            <p v-if="r.ingredient_id && baseQty(r) > 0" class="sm:col-span-4 text-xs text-ink-2">
              = {{ fmtQty(baseQty(r), ing.byId.value.get(r.ingredient_id)!.unit) }} · {{ fmtUnitCost(r.cost / baseQty(r), ing.byId.value.get(r.ingredient_id)!.unit) }}
              · rata-rata baru {{ fmtUnitCost(weightedAvg(ing.byId.value.get(r.ingredient_id)!.stock, ing.byId.value.get(r.ingredient_id)!.avg_cost, baseQty(r), r.cost), ing.byId.value.get(r.ingredient_id)!.unit) }}
            </p>
          </div>
          <button type="button" class="btn-outline" @click="form.rows.push(newRow())"><Plus class="h-4 w-4" /> Tambah bahan</button>
        </div>
        <div><label class="label" for="pu-note">Catatan</label><input id="pu-note" v-model="form.note" class="input" maxlength="200"></div>
      </div>
      <template #footer>
        <span class="mr-auto font-bold">Total {{ formatRp(formTotal) }}</span>
        <button class="btn-outline" @click="form = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan Pembelian</button>
      </template>
    </UiModal>

    <UiModal v-if="detail" :title="detail.supplier || 'Pembelian'" @close="detail = null">
      <p class="text-sm text-ink-2 mb-3">{{ fmtDay(detail.purchased_on, true) }} · dicatat {{ detail.staff_name }} {{ fmtDateTime(detail.created_at, session.timezone) }}</p>
      <p v-if="detail.status === 'VOID'" class="rounded-xl bg-danger/10 text-danger p-3 text-sm mb-3">Dibatalkan oleh {{ detail.voided_by }}: {{ detail.void_reason }}</p>
      <ul class="divide-y divide-line/50 mb-3">
        <li v-for="i in items" :key="i.id" class="flex items-center gap-3 py-2">
          <div class="flex-1 min-w-0">
            <div class="font-semibold">{{ i.ingredient_name }}</div>
            <div class="text-sm text-ink-2"><template v-if="i.pack_qty">{{ fmtQty(Number(i.pack_qty), i.pack_name) }} = </template>{{ fmtQty(Number(i.qty), i.unit) }} · {{ fmtUnitCost(Number(i.cost) / Number(i.qty), i.unit) }}</div>
          </div>
          <div class="font-semibold tabular-nums">{{ formatRp(Number(i.cost)) }}</div>
        </li>
      </ul>
      <div class="flex justify-between font-bold"><span>Total</span><span>{{ formatRp(Number(detail.total)) }}</span></div>
      <template #footer>
        <button v-if="detail.status === 'POSTED'" class="btn-ghost text-danger mr-auto" @click="voiding = true">Batalkan</button>
        <button class="btn-outline" @click="detail = null">Tutup</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="voiding" title="Batalkan pembelian?" danger confirm-text="Batalkan Pembelian" reason-label="Alasan" :busy="busy"
      message="Stok bahan dikurangi kembali dan harga rata-rata dihitung ulang. Untuk salah input, lalu catat ulang pembelian yang benar."
      @confirm="voidPurchase" @close="voiding = false" />
  </div>
</template>
