<script setup lang="ts">
import { Search, Store, Save } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import type { ProductBranch } from '#shared/catalog'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Menu Cabang — SuperKasir' })

const { catalog, toast, reload } = useCatalogAdmin()
const session = useSession()
await reload()

const branchId = ref<string | null>(session.branch?.id ?? null)
const branchName = computed(() => session.branches.find((b) => b.id === branchId.value)?.name ?? '')
const query = ref('')
const category = ref<string | null>(null)

/** Draf per menu: harga kosong = ikut harga pusat. Input angka bisa memberi number, jadi selalu dibaca lewat priceText. */
interface Draft { price: string | number; is_available: boolean; sold_out: boolean }
const priceText = (d: Draft) => String(d.price ?? '').trim()
const saved = ref(new Map<string, Draft>())
const draft = reactive(new Map<string, Draft>())
const loading = ref(false)
const busy = ref(false)

function toDraft(b: ProductBranch | undefined): Draft {
  return { price: b?.price == null ? '' : String(b.price), is_available: b?.is_available ?? true, sold_out: b?.sold_out ?? false }
}
async function load() {
  if (!branchId.value) return
  loading.value = true
  try {
    const rows = await sbQuery<ProductBranch[]>(useSupabase().from('product_branches')
      .select('product_id, branch_id, price, is_available, stock, sold_out').eq('branch_id', branchId.value))
    const byId = new Map(rows.map((r) => [r.product_id, r]))
    const next = new Map<string, Draft>()
    draft.clear()
    for (const p of catalog.data.products) {
      const d = toDraft(byId.get(p.id))
      next.set(p.id, d)
      draft.set(p.id, { ...d })
    }
    saved.value = next
  } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
await load()
watch(branchId, async (id, prev) => {
  if (prev && changed.value.length && !confirm('Perubahan belum disimpan akan hilang. Lanjut ganti cabang?')) {
    branchId.value = prev
    return
  }
  await load()
})

const basePrice = (id: string) => Number(catalog.productById.get(id)?.base_price ?? catalog.productById.get(id)?.price ?? 0)
const same = (a: Draft, b: Draft) => priceText(a) === priceText(b) && a.is_available === b.is_available && a.sold_out === b.sold_out
const changed = computed(() => [...draft.entries()].filter(([id, d]) => { const s = saved.value.get(id); return !s || !same(d, s) }))
const invalid = computed(() => changed.value.filter(([, d]) => priceText(d) !== '' && !(Number(priceText(d)) >= 0 && Number.isInteger(Number(priceText(d))))))

const list = computed(() => {
  const q = query.value.trim().toLowerCase()
  return catalog.data.products.filter((p) => p.is_active
    && (!category.value || p.category_id === category.value) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)))
})
const catName = (id: string | null) => (id ? catalog.categoryById.get(id)?.name : null) ?? 'Tanpa kategori'

async function save() {
  if (invalid.value.length) { toast.error('Harga harus angka bulat ≥ 0, atau kosongkan agar ikut harga pusat'); return }
  if (!changed.value.length || !branchId.value) return
  busy.value = true
  try {
    const items = changed.value.map(([id, d]) => ({
      product_id: id, price: priceText(d) === '' ? null : Number(priceText(d)), is_available: d.is_available, sold_out: d.sold_out,
    }))
    const n = await rpc<number>('save_branch_menu', { p_branch: branchId.value, p_items: items })
    toast.success(`${n} menu di ${branchName.value || 'cabang'} diperbarui`)
    await load()
    if (branchId.value === session.branch?.id) await reload()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
function reset() { for (const [id, d] of saved.value) draft.set(id, { ...d }) }
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8 pb-28">
      <PageHeader title="Menu Cabang" :subtitle="session.multiBranch ? `Harga & ketersediaan di ${branchName}` : 'Harga & ketersediaan menu'" />
      <p class="text-sm text-ink-2 mb-3">
        Daftar menu dikelola pusat. Di sini Anda mengatur harga khusus cabang (kosongkan agar ikut harga pusat),
        menampilkan/menyembunyikan menu, dan menandai habis.
      </p>
      <BranchPicker v-model="branchId" :allow-all="false" class="mb-3" />
      <div class="flex flex-col lg:flex-row gap-3 mb-4">
        <div class="relative lg:w-72">
          <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input v-model="query" type="search" class="input pl-9" placeholder="Cari menu / SKU" aria-label="Cari menu">
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1">
          <button class="chip" :class="!category && 'chip-on'" @click="category = null">Semua</button>
          <button v-for="c in catalog.data.categories" :key="c.id" class="chip" :class="category === c.id && 'chip-on'" @click="category = c.id">{{ c.name }}</button>
        </div>
      </div>

      <EmptyState v-if="!list.length && !loading" :icon="Store" title="Menu tidak ditemukan" />
      <!-- Nonaktif selama data cabang dimuat agar isian tidak tertimpa. -->
      <fieldset v-else class="card overflow-x-auto min-w-0" :disabled="loading" :aria-busy="loading">
        <table class="w-full text-sm" data-testid="branch-menu">
          <thead class="text-left text-ink-2 border-b border-line/60">
            <tr>
              <th class="px-4 py-2 font-medium">Menu</th>
              <th class="px-2 py-2 font-medium text-right">Harga pusat</th>
              <th class="px-2 py-2 font-medium w-40">Harga cabang</th>
              <th class="px-2 py-2 font-medium text-center">Tampil</th>
              <th class="px-4 py-2 font-medium text-center">Habis</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line/50">
            <tr v-for="p in list" :key="p.id" :class="draft.get(p.id) && !draft.get(p.id)!.is_available && 'opacity-60'">
              <td class="px-4 py-2">
                <div class="font-semibold">{{ p.name }}</div>
                <div class="text-xs text-ink-2">{{ catName(p.category_id) }}</div>
              </td>
              <td class="px-2 py-2 text-right tabular-nums">{{ formatRp(basePrice(p.id)) }}</td>
              <td class="px-2 py-2">
                <input v-if="draft.get(p.id)" v-model="draft.get(p.id)!.price" type="number" min="0" inputmode="numeric" class="input h-9"
                  :placeholder="`Ikut pusat`" :aria-label="`Harga ${p.name} di cabang`">
              </td>
              <td class="px-2 py-2 text-center">
                <button v-if="draft.get(p.id)" role="switch" :aria-checked="draft.get(p.id)!.is_available" :aria-label="`Tampilkan ${p.name} di cabang`"
                  class="relative inline-block h-7 w-12 rounded-full transition" :class="draft.get(p.id)!.is_available ? 'bg-maroon' : 'bg-line'"
                  @click="draft.get(p.id)!.is_available = !draft.get(p.id)!.is_available">
                  <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="draft.get(p.id)!.is_available ? 'left-6' : 'left-1'" />
                </button>
              </td>
              <td class="px-4 py-2 text-center">
                <input v-if="draft.get(p.id)" v-model="draft.get(p.id)!.sold_out" type="checkbox" class="h-5 w-5 accent-maroon" :aria-label="`${p.name} habis`">
              </td>
            </tr>
          </tbody>
        </table>
      </fieldset>
    </div>

    <div v-if="changed.length" class="fixed bottom-0 inset-x-0 lg:left-auto lg:right-6 lg:bottom-6 z-30 bg-surface border-t lg:border border-line/60 lg:rounded-2xl shadow-lg p-3 flex items-center gap-3">
      <span class="text-sm font-semibold">{{ changed.length }} perubahan</span>
      <button class="btn-ghost" @click="reset">Batalkan</button>
      <button class="btn-primary" :disabled="busy" @click="save"><Save class="h-4 w-4" /> Simpan</button>
    </div>
  </div>
</template>
