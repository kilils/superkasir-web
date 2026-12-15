<script setup lang="ts">
import { AlertTriangle, ChefHat, Plus, Search, Trash2 } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { fmtQty, fmtUnitCost, marginPercent, recipeCost, type RecipeLine } from '#shared/ingredients'
import { loadRecipes, type RecipeRow } from '~/composables/useIngredients'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Resep & HPP — SuperKasir' })

const session = useSession()
const catalog = useCatalog()
const toast = useToast()
const ing = useIngredients()
const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
const canEdit = computed(() => session.hq)

const recipes = ref<RecipeRow[]>([])
const costs = ref<Map<string, number>>(new Map())
const branchPrice = ref<Map<string, { price: number | null; portions: number | null }>>(new Map())
const loading = ref(false)

async function loadAll() {
  loading.value = true
  try {
    const sb = useSupabase()
    const [r, c, pb] = await Promise.all([
      loadRecipes(),
      sbQuery<{ product_id: string; cost_price: number }[]>(sb.from('product_costs').select('product_id, cost_price')),
      branchId.value
        ? sbQuery<{ product_id: string; price: number | null; portions: number | null }[]>(sb.from('product_branches')
            .select('product_id, price, portions').eq('branch_id', branchId.value))
        : Promise.resolve([]),
      ing.load(branchId.value),
      catalog.loaded ? Promise.resolve() : catalog.load(),
    ])
    recipes.value = r
    costs.value = new Map(c.map((x) => [x.product_id, Number(x.cost_price)]))
    branchPrice.value = new Map(pb.map((x) => [x.product_id, { price: x.price == null ? null : Number(x.price), portions: x.portions }]))
  } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
watch(branchId, loadAll, { immediate: true })

const linesFor = (kind: 'product' | 'option', id: string): RecipeLine[] =>
  recipes.value.filter((r) => (kind === 'product' ? r.product_id : r.option_id) === id)
const summary = (lines: RecipeLine[]) => lines.map((l) => {
  const i = ing.byId.value.get(l.ingredient_id)
  return i ? `${i.name} ${fmtQty(l.qty, i.unit)}` : ''
}).filter(Boolean).join(', ')
/** Ada bahan di resep yang belum pernah dibeli di cabang ini (harga rata-rata 0). */
const missingPrice = (lines: RecipeLine[]) => lines.some((l) => !(ing.avgById.value.get(l.ingredient_id) ?? 0))

// ---- Tab Menu
const tab = ref<'menu' | 'addon'>('menu')
const query = ref('')
const onlyMissing = ref(false)
interface MenuRow { id: string; name: string; category: string; price: number; lines: RecipeLine[]; cost: number | null; source: 'recipe' | 'manual' | 'none'; portions: number | null }
const menuRows = computed<MenuRow[]>(() => {
  const cats = new Map(catalog.data.categories.map((c) => [c.id, c.name]))
  return catalog.data.products.filter((p) => p.is_active).map((p) => {
    const lines = linesFor('product', p.id)
    const bp = branchPrice.value.get(p.id)
    const price = bp?.price ?? p.base_price ?? p.price
    const manual = costs.value.get(p.id)
    const source: MenuRow['source'] = lines.length ? 'recipe' : manual != null ? 'manual' : 'none'
    const cost = source === 'recipe' ? recipeCost(lines, ing.avgById.value) : source === 'manual' ? manual! : null
    return { id: p.id, name: p.name, category: cats.get(p.category_id ?? '') ?? 'Tanpa kategori', price, lines, cost, source, portions: bp?.portions ?? null }
  })
})
const missingCount = computed(() => menuRows.value.filter((r) => r.source === 'none').length)
const shownMenu = computed(() => {
  const q = query.value.trim().toLowerCase()
  return menuRows.value.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!onlyMissing.value || r.source === 'none'))
})
const avgMargin = computed(() => {
  const rs = menuRows.value.filter((r) => r.cost !== null && r.price > 0)
  if (!rs.length) return null
  return Math.round(rs.reduce((a, r) => a + (marginPercent(r.price, r.cost!) ?? 0), 0) / rs.length * 10) / 10
})

// ---- Tab Add-on
interface OptRow { id: string; name: string; group: string; price: number; lines: RecipeLine[]; cost: number }
const optionRows = computed<OptRow[]>(() => catalog.data.groups.filter((g) => g.is_active).flatMap((g) => g.options.filter((o) => o.is_active)
  .map((o) => { const lines = linesFor('option', o.id); return { id: o.id, name: o.name, group: g.name, price: Number(o.price), lines, cost: recipeCost(lines, ing.avgById.value) } })))

// ---- Editor
interface Line { ingredient_id: string; qty: number | null }
const edit = ref<{ kind: 'product' | 'option'; id: string; title: string; price: number; mode: 'recipe' | 'manual'; lines: Line[]; manual: number; hadManual: boolean; hadRecipe: boolean } | null>(null)
const busy = ref(false)
const activeIngs = computed(() => ing.list.value.filter((i) => i.is_active))
function openMenu(r: MenuRow) {
  edit.value = {
    kind: 'product', id: r.id, title: r.name, price: r.price, mode: r.source === 'manual' ? 'manual' : 'recipe',
    lines: r.lines.length ? r.lines.map((l) => ({ ...l })) : [{ ingredient_id: '', qty: null }],
    manual: costs.value.get(r.id) ?? 0, hadManual: costs.value.has(r.id), hadRecipe: r.lines.length > 0,
  }
}
function openOption(r: OptRow) {
  edit.value = {
    kind: 'option', id: r.id, title: `${r.group}: ${r.name}`, price: r.price, mode: 'recipe',
    lines: r.lines.length ? r.lines.map((l) => ({ ...l })) : [{ ingredient_id: '', qty: null }],
    manual: 0, hadManual: false, hadRecipe: r.lines.length > 0,
  }
}
const editLines = computed(() => (edit.value?.lines ?? []).filter((l) => l.ingredient_id && Number(l.qty) > 0).map((l) => ({ ingredient_id: l.ingredient_id, qty: Number(l.qty) })))
const editCost = computed(() => (edit.value?.mode === 'manual' ? edit.value.manual : recipeCost(editLines.value, ing.avgById.value)))
async function save() {
  const e = edit.value!
  if (e.mode === 'recipe' && e.lines.some((l) => l.ingredient_id && !(Number(l.qty) > 0))) { toast.error('Isi takaran tiap bahan'); return }
  busy.value = true
  try {
    const product = e.kind === 'product' ? e.id : null
    const option = e.kind === 'option' ? e.id : null
    if (e.mode === 'recipe') {
      await rpc('save_recipe', { p_product: product, p_option: option, p_items: editLines.value })
      if (e.hadManual) await rpc('set_product_cost', { p_product: e.id, p_cost: null })
    } else {
      if (e.hadRecipe) await rpc('save_recipe', { p_product: product, p_option: null, p_items: [] })
      await rpc('set_product_cost', { p_product: e.id, p_cost: e.manual })
    }
    toast.success(`HPP ${e.title} disimpan`)
    edit.value = null
    await loadAll()
  } catch (err) { toast.error(errorMessage(err)) } finally { busy.value = false }
}
const marginTxt = (price: number, cost: number | null) => {
  if (cost === null) return '—'
  const m = marginPercent(price, cost)
  return m === null ? '—' : `${String(m).replace('.', ',')}%`
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-6xl mx-auto p-4 lg:p-8">
      <PageHeader title="Resep & HPP" :subtitle="session.multiBranch ? `HPP dengan harga bahan cabang ${branchName}` : 'Takaran bahan & harga pokok tiap menu'">
        <NuxtLink to="/kelola/bahan" class="btn-outline">Bahan Baku</NuxtLink>
      </PageHeader>
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />
      <p v-if="!canEdit" class="rounded-xl bg-surface-2 p-3 text-sm mb-3">Resep & harga modal diatur kantor pusat. Halaman ini hanya untuk melihat.</p>

      <div class="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <div class="card p-4"><div class="text-sm text-ink-2">Rata-rata margin kotor</div><div class="text-xl font-bold">{{ avgMargin === null ? '—' : `${String(avgMargin).replace('.', ',')}%` }}</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Menu tanpa HPP</div><div class="text-xl font-bold" :class="missingCount > 0 && 'text-warning'" data-testid="missing-cost">{{ missingCount }}</div></div>
      </div>

      <div class="flex flex-wrap gap-2 mb-4" role="tablist">
        <button role="tab" :aria-selected="tab === 'menu'" class="chip" :class="tab === 'menu' && 'chip-on'" @click="tab = 'menu'">Menu</button>
        <button role="tab" :aria-selected="tab === 'addon'" class="chip" :class="tab === 'addon' && 'chip-on'" @click="tab = 'addon'">Add-on</button>
      </div>

      <template v-if="tab === 'menu'">
        <div class="flex flex-col sm:flex-row gap-2 mb-3">
          <div class="relative sm:w-72">
            <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input v-model="query" type="search" class="input pl-9" placeholder="Cari menu" aria-label="Cari menu">
          </div>
          <div class="flex gap-2">
            <button class="chip" :class="!onlyMissing && 'chip-on'" @click="onlyMissing = false">Semua</button>
            <button class="chip" :class="onlyMissing && 'chip-on'" @click="onlyMissing = true">Tanpa HPP ({{ missingCount }})</button>
          </div>
        </div>
        <div class="card overflow-x-auto" :class="loading && 'opacity-60'">
          <table class="w-full text-sm" data-testid="recipe-table">
            <thead class="text-left text-ink-2 border-b border-line/60">
              <tr>
                <th class="px-4 py-2 font-medium">Menu</th><th class="px-4 py-2 font-medium text-right">Harga</th>
                <th class="px-4 py-2 font-medium text-right">HPP</th><th class="px-4 py-2 font-medium text-right">Margin</th>
                <th class="px-4 py-2 font-medium">Resep</th><th class="px-4 py-2 font-medium text-right">Porsi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line/40">
              <tr v-for="r in shownMenu" :key="r.id" class="hover:bg-maroon-50 cursor-pointer" @click="openMenu(r)">
                <td class="px-4 py-2"><button class="font-semibold text-left hover:underline" :aria-label="`Resep ${r.name}`" @click.stop="openMenu(r)">{{ r.name }}</button><div class="text-xs text-ink-2">{{ r.category }}</div></td>
                <td class="px-4 py-2 text-right tabular-nums">{{ formatRp(r.price) }}</td>
                <td class="px-4 py-2 text-right tabular-nums font-semibold">{{ r.cost === null ? '—' : formatRp(Math.round(r.cost)) }}</td>
                <td class="px-4 py-2 text-right tabular-nums" :class="r.cost !== null && r.cost > r.price && 'text-danger'">{{ marginTxt(r.price, r.cost) }}</td>
                <td class="px-4 py-2 max-w-xs">
                  <span v-if="r.source === 'recipe'" class="text-ink-2 line-clamp-2">{{ summary(r.lines) }}<AlertTriangle v-if="missingPrice(r.lines)" class="inline h-3.5 w-3.5 ml-1 text-warning" aria-label="Ada bahan belum punya harga" /></span>
                  <span v-else-if="r.source === 'manual'" class="text-ink-2">Harga modal manual</span>
                  <span v-else class="text-[11px] rounded px-1.5 py-0.5 bg-gold-100 text-gold-ink">Belum diatur</span>
                </td>
                <td class="px-4 py-2 text-right tabular-nums" :class="r.portions !== null && r.portions <= 0 && 'text-danger font-semibold'">{{ r.portions ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
          <EmptyState v-if="!shownMenu.length" :icon="ChefHat" title="Tidak ada menu" />
        </div>
      </template>

      <template v-else>
        <p class="text-sm text-ink-2 mb-3">Bahan add-on dipotong saat add-on dipilih, dan HPP-nya ditambahkan ke HPP menu.</p>
        <div class="card overflow-x-auto" :class="loading && 'opacity-60'">
          <table class="w-full text-sm" data-testid="addon-table">
            <thead class="text-left text-ink-2 border-b border-line/60">
              <tr><th class="px-4 py-2 font-medium">Add-on</th><th class="px-4 py-2 font-medium text-right">Harga</th><th class="px-4 py-2 font-medium text-right">HPP</th><th class="px-4 py-2 font-medium">Resep</th></tr>
            </thead>
            <tbody class="divide-y divide-line/40">
              <tr v-for="r in optionRows" :key="r.id" class="hover:bg-maroon-50 cursor-pointer" @click="openOption(r)">
                <td class="px-4 py-2"><button class="font-semibold text-left hover:underline" :aria-label="`Resep ${r.group} ${r.name}`" @click.stop="openOption(r)">{{ r.name }}</button><div class="text-xs text-ink-2">{{ r.group }}</div></td>
                <td class="px-4 py-2 text-right tabular-nums">{{ formatRp(r.price) }}</td>
                <td class="px-4 py-2 text-right tabular-nums">{{ r.lines.length ? formatRp(Math.round(r.cost)) : '—' }}</td>
                <td class="px-4 py-2 text-ink-2">{{ r.lines.length ? summary(r.lines) : 'Tanpa bahan' }}</td>
              </tr>
            </tbody>
          </table>
          <EmptyState v-if="!optionRows.length" :icon="ChefHat" title="Belum ada add-on" />
        </div>
      </template>
    </div>

    <UiModal v-if="edit" :title="`HPP ${edit.title}`" wide @close="edit = null">
      <fieldset :disabled="!canEdit || busy" class="space-y-4 pb-2">
        <div v-if="edit.kind === 'product'" class="flex gap-2" role="radiogroup" aria-label="Cara menghitung HPP">
          <button type="button" role="radio" :aria-checked="edit.mode === 'recipe'" class="chip" :class="edit.mode === 'recipe' && 'chip-on'" @click="edit.mode = 'recipe'">Resep bahan</button>
          <button type="button" role="radio" :aria-checked="edit.mode === 'manual'" class="chip" :class="edit.mode === 'manual' && 'chip-on'" @click="edit.mode = 'manual'">Harga modal manual</button>
        </div>
        <template v-if="edit.mode === 'recipe'">
          <p class="text-sm text-ink-2">Takaran untuk 1 porsi. Bahan dipotong otomatis saat menu terjual.</p>
          <p v-if="!activeIngs.length" class="rounded-xl bg-gold-100 text-gold-ink p-3 text-sm">Belum ada bahan baku. Tambahkan dulu di halaman Bahan Baku.</p>
          <div v-for="(l, idx) in edit.lines" :key="idx" class="grid grid-cols-[1fr_8rem_auto] sm:grid-cols-[1fr_9rem_9rem_auto] gap-2 items-end" data-testid="recipe-line">
            <div>
              <label class="label" :for="`rc-ing-${idx}`">Bahan</label>
              <select :id="`rc-ing-${idx}`" v-model="l.ingredient_id" class="input">
                <option value="" disabled>Pilih bahan</option>
                <option v-for="i in activeIngs" :key="i.id" :value="i.id">{{ i.name }} ({{ i.unit }})</option>
              </select>
            </div>
            <div>
              <label class="label" :for="`rc-qty-${idx}`">Takaran{{ l.ingredient_id ? ` (${ing.byId.value.get(l.ingredient_id)?.unit})` : '' }}</label>
              <input :id="`rc-qty-${idx}`" v-model.number="l.qty" type="number" min="0" step="any" inputmode="decimal" class="input">
            </div>
            <div class="hidden sm:block text-sm text-ink-2 pb-3 tabular-nums">
              <template v-if="l.ingredient_id && Number(l.qty) > 0">
                {{ formatRp(Math.round(Number(l.qty) * (ing.avgById.value.get(l.ingredient_id) ?? 0))) }}
                <div class="text-xs">{{ fmtUnitCost(ing.avgById.value.get(l.ingredient_id) ?? 0, ing.byId.value.get(l.ingredient_id)?.unit ?? '') }}</div>
              </template>
            </div>
            <button v-if="canEdit" type="button" class="btn-ghost h-11 w-11 px-0 text-danger" :aria-label="`Hapus bahan ${idx + 1}`" @click="edit.lines.splice(idx, 1)"><Trash2 class="h-4 w-4" /></button>
          </div>
          <button v-if="canEdit" type="button" class="btn-outline" @click="edit.lines.push({ ingredient_id: '', qty: null })"><Plus class="h-4 w-4" /> Tambah bahan</button>
          <p v-if="missingPrice(editLines)" class="text-sm text-warning flex items-center gap-1"><AlertTriangle class="h-4 w-4" /> Ada bahan yang belum pernah dibeli di cabang ini, harganya dihitung Rp0.</p>
        </template>
        <template v-else>
          <p class="text-sm text-ink-2">Untuk menu tanpa resep, mis. minuman botol. Bahan tidak dipotong; stok memakai stok menu biasa.</p>
          <MoneyInput id="rc-manual" v-model="edit.manual" label="Harga modal per porsi" />
        </template>
        <div class="rounded-xl bg-surface-2 p-3 grid grid-cols-3 gap-2 text-sm">
          <div><div class="text-ink-2">Harga jual</div><div class="font-bold">{{ formatRp(edit.price) }}</div></div>
          <div><div class="text-ink-2">HPP</div><div class="font-bold" data-testid="edit-cost">{{ formatRp(Math.round(editCost)) }}</div></div>
          <div v-if="edit.kind === 'product'"><div class="text-ink-2">Margin</div><div class="font-bold" :class="editCost > edit.price && 'text-danger'">{{ marginTxt(edit.price, editCost) }}</div></div>
        </div>
      </fieldset>
      <template #footer>
        <button class="btn-outline" @click="edit = null">{{ canEdit ? 'Batal' : 'Tutup' }}</button>
        <button v-if="canEdit" class="btn-primary" :disabled="busy" @click="save">Simpan</button>
      </template>
    </UiModal>
  </div>
</template>
