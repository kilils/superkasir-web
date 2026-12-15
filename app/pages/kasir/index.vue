<script setup lang="ts">
import { Search, ShoppingBag, LogOut } from 'lucide-vue-next'
import { formatRp, shortRp } from '#shared/money'
import { priceFor, groupsFor, type Product } from '#shared/catalog'
import { promoLabels, specialPriceFor, type CartLine } from '#shared/cart'
import { localNow } from '#shared/schedule'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Kasir — SuperKasir' })

const catalog = useCatalog()
const cart = useCart()
const session = useSession()
const actions = useOrderActions()
await usePosData()

const categoryId = ref<string | null>(null)
const query = ref('')
const editing = ref<{ product: Product; line: CartLine | null } | null>(null)
const showCart = ref(false)
const showShift = ref(false)

// Promo berjadwal (mis. happy hour) diperbarui tiap menit.
const tick = setInterval(() => (cart.tick = Date.now()), 60_000)
onBeforeUnmount(() => clearInterval(tick))

const now = computed(() => { void cart.tick; return localNow(session.timezone) })
const channel = computed(() => catalog.data.channels.find((c) => c.id === cart.cart.channelId) ?? null)
const labels = computed(() => promoLabels(catalog.data, catalog.promoRules, cart.cart.channelId, now.value))
const products = computed(() => {
  const q = query.value.trim().toLowerCase()
  const activeCats = new Set(catalog.activeCategories.map((c) => c.id))
  return catalog.data.products
    .filter((p) => p.is_active && p.is_available !== false && (!p.category_id || activeCats.has(p.category_id)))
    .filter((p) => (q ? p.name.toLowerCase().includes(q) || p.sku.toLowerCase() === q : !categoryId.value || p.category_id === categoryId.value))
    .sort((a, b) => (catalog.categoryById.get(a.category_id ?? '')?.sort_order ?? 99) - (catalog.categoryById.get(b.category_id ?? '')?.sort_order ?? 99) || a.sort_order - b.sort_order)
})
const isSoldOut = (p: Product) => p.sold_out || (p.track_stock && p.stock <= 0)
const catName = (p: Product) => catalog.categoryById.get(p.category_id ?? '')?.name ?? ''
const catColor = (p: Product) => catalog.categoryById.get(p.category_id ?? '')?.color ?? '#8B1E1E'
const inCart = (p: Product) => cart.cart.lines.filter((l) => l.productId === p.id).reduce((a, l) => a + l.qty, 0)

function tap(p: Product) {
  if (isSoldOut(p)) return
  if (groupsFor(catalog.data, p.id).length) editing.value = { product: p, line: null }
  else cart.add(p, catName(p), 1, [], '')
}
function editLine(line: CartLine) {
  const product = catalog.productById.get(line.productId)
  if (product) editing.value = { product, line }
}
function onSave(qty: number, mods: import('#shared/cart').CartModifier[], note: string) {
  const e = editing.value!
  if (e.line) cart.replaceLine(e.line.key, qty, mods, note)
  else cart.add(e.product, catName(e.product), qty, mods, note)
  editing.value = null
}
function onRemove() {
  if (editing.value?.line) cart.remove(editing.value.line.key)
  editing.value = null
}
async function logout() {
  if (!confirm('Keluar dari akun ini?')) return
  try { await session.logout() } catch (e) { useToast().error(errorMessage(e)); return }
  useCart().clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="flex-1 min-h-0 flex">
    <!-- Menu -->
    <section class="flex-1 min-w-0 flex flex-col">
      <header class="px-4 pt-4 pb-2 space-y-3 bg-bg">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div class="flex-1 min-w-40">
            <h1 class="text-xl font-bold truncate">{{ session.store?.name }}</h1>
            <p class="text-xs text-ink-2">{{ session.staff?.name }} · {{ channel?.name }}</p>
          </div>
          <div class="relative order-last w-full sm:order-none sm:w-80">
            <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input v-model="query" type="search" class="input pl-9 h-10" placeholder="Cari menu…" aria-label="Cari menu">
          </div>
          <button class="btn-ghost h-10 px-3 lg:hidden" aria-label="Keluar" @click="logout"><LogOut class="h-5 w-5" /></button>
        </div>
        <div v-if="actions.needsShift.value" class="flex items-center gap-3 rounded-xl bg-gold-100 text-gold-ink px-4 py-2.5" role="status">
          <span class="flex-1 text-sm font-medium">Shift belum dibuka</span>
          <button class="btn-gold h-9 text-sm" @click="showShift = true">Buka shift</button>
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Kategori">
          <button class="chip" :class="{ 'chip-on': !categoryId }" role="tab" :aria-selected="!categoryId" @click="categoryId = null">Semua</button>
          <button v-for="c in catalog.activeCategories" :key="c.id" class="chip" :class="{ 'chip-on': categoryId === c.id }"
            role="tab" :aria-selected="categoryId === c.id" @click="categoryId = c.id; query = ''">
            <span class="h-2.5 w-2.5 rounded-full" :style="{ background: c.color }" />{{ c.name }}
          </button>
        </div>
      </header>

      <div class="flex-1 overflow-y-auto px-4 pb-24 lg:pb-4">
        <p v-if="catalog.loading" class="text-ink-3 py-10 text-center">Memuat menu…</p>
        <p v-else-if="!products.length" class="text-ink-3 py-10 text-center">Menu tidak ditemukan.</p>
        <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(150px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
          <button v-for="p in products" :key="p.id" type="button" :disabled="isSoldOut(p)"
            class="relative text-left card overflow-hidden hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition disabled:opacity-55 disabled:hover:translate-y-0 flex flex-col"
            :aria-label="`${p.name}, ${formatRp(priceFor(catalog.data, p, channel))}${isSoldOut(p) ? ', habis' : p.portions != null && p.portions <= 0 ? ', bahan habis' : ''}`" @click="tap(p)">
            <div class="h-1.5" :style="{ background: catColor(p) }" />
            <img v-if="p.image_url" :src="p.image_url" alt="" loading="lazy" decoding="async" class="w-full aspect-[4/3] object-cover bg-surface-2"
              @error="($event.target as HTMLImageElement).remove()">
            <div class="p-3 flex-1 flex flex-col gap-1">
              <div class="flex gap-1 flex-wrap min-h-0">
                <span v-if="p.badge" class="text-[10px] font-bold uppercase bg-gold text-ink rounded px-1.5 py-0.5">{{ p.badge }}</span>
                <span v-if="labels.get(p.id)" class="text-[10px] font-bold bg-success/10 text-success rounded px-1.5 py-0.5 truncate max-w-full">{{ labels.get(p.id) }}</span>
              </div>
              <div class="font-semibold leading-snug line-clamp-2">{{ p.name }}</div>
              <div class="mt-auto pt-1 flex items-baseline gap-1.5">
                <template v-if="specialPriceFor(p, priceFor(catalog.data, p, channel), catalog.promoRules, cart.cart.channelId, now) != null">
                  <span class="font-bold text-success">{{ formatRp(specialPriceFor(p, priceFor(catalog.data, p, channel), catalog.promoRules, cart.cart.channelId, now)!) }}</span>
                  <span class="text-xs text-ink-3 line-through">{{ shortRp(priceFor(catalog.data, p, channel)) }}</span>
                </template>
                <span v-else class="font-bold text-maroon">{{ formatRp(priceFor(catalog.data, p, channel)) }}</span>
              </div>
              <div v-if="p.track_stock && !isSoldOut(p)" class="text-[11px]" :class="p.stock <= p.low_stock_threshold ? 'text-warning font-semibold' : 'text-ink-3'">Stok {{ p.stock }}</div>
              <div v-if="isSoldOut(p)" class="text-xs font-bold text-danger">Habis</div>
              <!-- Menu dengan resep: sisa porsi dari stok bahan. Tetap bisa dijual (stok bahan sering meleset). -->
              <div v-else-if="p.portions != null && p.portions <= 0" class="text-[11px] font-bold text-danger" data-testid="no-ingredients">Bahan habis</div>
              <div v-else-if="p.portions != null && p.portions <= 10" class="text-[11px] font-semibold text-warning">Sisa {{ p.portions }} porsi</div>
            </div>
            <span v-if="inCart(p)" class="absolute top-2.5 right-2 h-6 min-w-6 px-1.5 rounded-full bg-maroon text-white text-xs font-bold grid place-items-center">{{ inCart(p) }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- Keranjang samping (layar lebar) -->
    <aside class="hidden lg:flex w-[380px] xl:w-[420px] shrink-0 border-l border-line/60 flex-col min-h-0">
      <CartPanel @edit="editLine" />
    </aside>

    <!-- Bilah keranjang (HP) -->
    <div v-if="!cart.isEmpty" class="lg:hidden fixed inset-x-3 bottom-[72px] z-30">
      <button class="w-full btn-primary h-14 justify-between rounded-2xl shadow-lg px-5" @click="showCart = true">
        <span class="flex items-center gap-2"><ShoppingBag class="h-5 w-5" /> Keranjang · {{ cart.itemCount }}</span>
        <span>{{ formatRp(cart.priced.result.total) }}<span v-if="cart.priced.result.totalDiscount" class="text-gold text-xs ml-1">hemat {{ formatRp(cart.priced.result.totalDiscount) }}</span></span>
      </button>
    </div>
    <Teleport to="body">
      <div v-if="showCart" class="lg:hidden fixed inset-0 z-40 flex flex-col bg-black/40" @click.self="showCart = false">
        <div class="mt-10 flex-1 min-h-0 rounded-t-3xl overflow-hidden flex flex-col bg-surface">
          <div class="flex justify-center pt-2"><button class="h-1.5 w-12 rounded-full bg-line" aria-label="Tutup keranjang" @click="showCart = false" /></div>
          <CartPanel class="flex-1" @edit="editLine" @done="showCart = false" />
        </div>
      </div>
    </Teleport>

    <ProductOptionsDialog v-if="editing" :product="editing.product" :line="editing.line" :channel-id="cart.cart.channelId"
      @close="editing = null" @save="onSave" @remove="onRemove" />
    <OpenShiftDialog v-if="showShift" @close="showShift = false" @opened="showShift = false" />
  </div>
</template>
