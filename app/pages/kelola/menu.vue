<script setup lang="ts">
import { Plus, Search, UtensilsCrossed } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import type { Product } from '#shared/catalog'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Kelola Menu — SuperKasir' })

const catalog = useCatalog()
const toast = useToast()
const query = ref('')
const category = ref<string | null>(null)
const editing = ref<Product | null | undefined>(undefined)
await catalog.load().catch((e) => toast.error(errorMessage(e)))

const catName = (id: string | null) => (id ? catalog.categoryById.get(id)?.name : null) ?? 'Tanpa kategori'
const catColor = (id: string | null) => (id ? catalog.categoryById.get(id)?.color : null) ?? '#857371'
const list = computed(() => {
  const q = query.value.trim().toLowerCase()
  return catalog.data.products.filter((p) =>
    (!category.value || p.category_id === category.value) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)))
})

async function toggleActive(p: Product) {
  const next = !p.is_active
  try {
    await sbQuery(useSupabase().from('products').update({ is_active: next, updated_at: new Date().toISOString() }).eq('id', p.id))
    p.is_active = next
    toast.success(next ? `${p.name} tampil di kasir` : `${p.name} disembunyikan dari kasir`)
  } catch (e) { toast.error(errorMessage(e)) }
}
async function saved() {
  editing.value = undefined
  await catalog.load().catch(() => {})
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-6xl mx-auto p-4 lg:p-8">
      <PageHeader title="Menu" :subtitle="`${catalog.data.products.length} menu`">
        <button class="btn-primary" @click="editing = null"><Plus class="h-5 w-5" /> Menu Baru</button>
      </PageHeader>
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
      <EmptyState v-if="!list.length" :icon="UtensilsCrossed" title="Menu tidak ditemukan" text="Ubah pencarian atau tambah menu baru" />
      <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="p in list" :key="p.id" class="card flex items-center gap-3 p-3" :class="!p.is_active && 'opacity-60'">
          <button class="flex-1 min-w-0 flex items-center gap-3 text-left" :aria-label="`Edit ${p.name}`" @click="editing = p">
            <div class="h-14 w-14 rounded-xl shrink-0 overflow-hidden grid place-items-center text-white font-bold text-lg" :style="{ background: catColor(p.category_id) }">
              <img v-if="p.image_url" :src="p.image_url" alt="" loading="lazy" class="h-full w-full object-cover">
              <span v-else>{{ p.name.slice(0, 1) }}</span>
            </div>
            <div class="min-w-0">
              <div class="font-semibold truncate">{{ p.name }}</div>
              <div class="text-sm text-ink-2 truncate">{{ catName(p.category_id) }} · {{ formatRp(p.price) }}</div>
              <div class="flex flex-wrap gap-1 mt-0.5">
                <span v-if="!p.is_active" class="text-[11px] font-semibold rounded px-1.5 bg-line/60">Disembunyikan</span>
                <span v-if="p.sold_out" class="text-[11px] font-semibold rounded px-1.5 bg-danger/10 text-danger">Habis</span>
                <span v-if="p.track_stock" class="text-[11px] font-semibold rounded px-1.5" :class="p.stock <= p.low_stock_threshold ? 'bg-warning/15 text-warning' : 'bg-surface-2 text-ink-2'">Stok {{ p.stock }}</span>
                <span v-if="p.badge" class="text-[11px] font-semibold rounded px-1.5 bg-gold-100 text-gold-ink">{{ p.badge }}</span>
              </div>
            </div>
          </button>
          <button role="switch" :aria-checked="p.is_active" :aria-label="`Tampilkan ${p.name} di kasir`"
            class="relative h-7 w-12 shrink-0 rounded-full transition" :class="p.is_active ? 'bg-maroon' : 'bg-line'" @click="toggleActive(p)">
            <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="p.is_active ? 'left-6' : 'left-1'" />
          </button>
        </li>
      </ul>
    </div>
    <ProductEditor v-if="editing !== undefined" :product="editing" @close="editing = undefined" @saved="saved" />
  </div>
</template>
