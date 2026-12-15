<script setup lang="ts">
import { Wifi, WifiOff, Volume2, VolumeX, UtensilsCrossed, Ban, Search, Settings2, Maximize } from 'lucide-vue-next'
import { watchKitchen, useNewTickets, ticketTitle, type Ticket, type TicketStatus } from '~/stores/kitchen'
import { watchCatalogProducts } from '~/stores/catalog'
import { playAlert, soundReady, unlockSound } from '~/utils/sound'

definePageMeta({ minRole: 'KITCHEN', layout: false })
useHead({ title: 'Dapur — SuperKasir' })

const session = useSession()
const kitchen = useKitchen()
const catalog = useCatalog()
const toast = useToast()
const { device } = useDevice()

/** TV: tampilan saja. Dapur: kelola tiket. Kasir: lihat status & tandai sudah diantar. */
const mode = computed<'tv' | 'kitchen' | 'cashier'>(() => {
  if (device.value?.kind === 'TV') return 'tv'
  if (session.staff?.role === 'KITCHEN' || device.value?.kind === 'KITCHEN') return 'kitchen'
  return 'cashier'
})
const page = ref<'orders' | 'soldout'>('orders')
const sound = ref(false)
const query = ref('')

let stop: (() => void) | undefined
let wakeLock: { release: () => Promise<void> } | null = null
async function keepAwake() {
  try { wakeLock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { /* tidak didukung */ }
}
const onVisible = () => { if (document.visibilityState === 'visible') { void keepAwake(); void kitchen.load().catch(() => {}) } }
onMounted(() => {
  stop = watchKitchen()
  watchCatalogProducts()
  if (!catalog.loaded) void catalog.load().catch((e) => toast.error(errorMessage(e)))
  sound.value = soundReady()
  void keepAwake()
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  stop?.()
  void wakeLock?.release().catch(() => {})
  document.removeEventListener('visibilitychange', onVisible)
})

function enableSound() {
  sound.value = unlockSound() || soundReady()
  setTimeout(() => { sound.value = soundReady(); if (sound.value) playAlert('ready') }, 150)
}

// Bunyi + pemberitahuan saat ada pesanan baru / dibatalkan.
useNewTickets((t) => t.status === 'NEW' || t.status === 'CANCELLED', (fresh) => {
  if (mode.value === 'cashier') return
  const cancelled = fresh.filter((t) => t.status === 'CANCELLED')
  playAlert(cancelled.length ? 'cancel' : 'new')
  if (mode.value === 'kitchen') {
    toast.info(cancelled.length ? `Pesanan DIBATALKAN: ${cancelled.map(ticketTitle).join(', ')}` : `Pesanan baru: ${fresh.map(ticketTitle).join(', ')}`)
  }
})

async function onStatus(t: Ticket, s: TicketStatus) {
  try { await kitchen.setStatus(t.id, s) } catch (e) { toast.error(errorMessage(e)) }
}
async function onToggle(t: Ticket, i: number) {
  try { await kitchen.toggleItem(t.id, i) } catch (e) { toast.error(errorMessage(e)) }
}

const activeCount = computed(() => kitchen.active.filter((t) => t.status !== 'CANCELLED').length)
const soldOut = computed(() => catalog.data.products.filter((p) => p.sold_out).length)
const products = computed(() => {
  const q = query.value.trim().toLowerCase()
  return catalog.data.products.filter((p) => p.is_active && p.is_available !== false && (!q || p.name.toLowerCase().includes(q)))
})
async function toggleSoldOut(id: string, value: boolean) {
  const p = catalog.data.products.find((x) => x.id === id)
  if (!p) return
  p.sold_out = value
  try {
    await rpc('set_sold_out', { p_product: id, p_sold_out: value })
    toast.success(value ? `${p.name} ditandai habis` : `${p.name} tersedia lagi`)
  } catch (e) { p.sold_out = !value; toast.error(errorMessage(e)) }
}

const clock = ref('')
let clockTimer: ReturnType<typeof setInterval>
const tick = () => { clock.value = new Intl.DateTimeFormat('id-ID', { timeZone: session.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date()) }
onMounted(() => { tick(); clockTimer = setInterval(tick, 10_000) })
onBeforeUnmount(() => clearInterval(clockTimer))
const fullscreen = () => { void document.documentElement.requestFullscreen?.().catch(() => {}); enableSound() }
</script>

<template>
  <!-- TV dapur: tampilan saja, layar penuh -->
  <div v-if="mode === 'tv'" class="h-full flex flex-col bg-bg" @click.once="enableSound">
    <header class="flex items-center gap-4 px-6 py-3 bg-maroon text-white">
      <StoreLogo class="h-10 w-10 rounded-xl" />
      <h1 class="text-2xl font-bold flex-1">Pesanan Dapur · {{ activeCount }} aktif</h1>
      <span class="flex items-center gap-2 text-sm" :title="kitchen.connected ? 'Tersambung' : 'Tidak tersambung'">
        <component :is="kitchen.connected ? Wifi : WifiOff" class="h-5 w-5" :class="kitchen.connected ? '' : 'text-gold'" />
      </span>
      <span class="text-3xl font-bold tabular-nums">{{ clock }}</span>
      <button class="btn-ghost text-white/80 hover:bg-white/10 h-10 px-3" aria-label="Layar penuh & suara" @click.stop="fullscreen"><Maximize class="h-5 w-5" /></button>
      <NuxtLink to="/lainnya" class="btn-ghost text-white/80 hover:bg-white/10 h-10 px-3" aria-label="Menu"><Settings2 class="h-5 w-5" /></NuxtLink>
    </header>
    <p v-if="!kitchen.connected && kitchen.loaded" class="bg-gold-100 text-gold-ink px-6 py-2 font-semibold" role="status">Sambungan terputus — mencoba lagi…</p>
    <KitchenBoard :tickets="kitchen.active" mode="tv" />
  </div>

  <NuxtLayout v-else name="default">
    <div class="flex-1 min-h-0 flex flex-col" @click.once="enableSound">
      <header class="px-4 pt-4 pb-3 flex flex-wrap items-center gap-3 bg-bg">
        <div class="flex-1 min-w-48">
          <h1 class="text-xl font-bold">{{ mode === 'kitchen' ? (page === 'orders' ? 'Layar Dapur' : 'Menu Habis') : 'Status Dapur' }}</h1>
          <p class="text-xs text-ink-2 flex items-center gap-1.5" role="status">
            <component :is="kitchen.connected ? Wifi : WifiOff" class="h-3.5 w-3.5" :class="kitchen.connected ? 'text-success' : 'text-danger'" />
            {{ kitchen.connected ? 'Tersambung' : 'Tidak tersambung — mencoba lagi' }} · {{ activeCount }} pesanan aktif
          </p>
        </div>
        <button class="btn-outline h-10" :aria-pressed="sound" @click.stop="enableSound">
          <component :is="sound ? Volume2 : VolumeX" class="h-4 w-4" /> {{ sound ? 'Suara aktif' : 'Aktifkan suara' }}
        </button>
        <div v-if="mode === 'kitchen'" class="flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist">
          <button role="tab" class="chip border-0" :class="{ 'chip-on': page === 'orders' }" :aria-selected="page === 'orders'" @click="page = 'orders'">
            <UtensilsCrossed class="h-4 w-4" /> Pesanan
          </button>
          <button role="tab" class="chip border-0" :class="{ 'chip-on': page === 'soldout' }" :aria-selected="page === 'soldout'" @click="page = 'soldout'">
            <Ban class="h-4 w-4" /> Menu Habis<span v-if="soldOut" class="ml-1 rounded-full bg-danger text-white text-xs px-1.5">{{ soldOut }}</span>
          </button>
        </div>
      </header>
      <div v-if="!session.settings.kitchenDisplayEnabled" class="mx-4 mb-3 rounded-xl bg-gold-100 text-gold-ink px-4 py-2.5 text-sm">
        Layar Dapur sedang nonaktif di pengaturan toko. Pesanan baru tidak dikirim ke dapur.
      </div>

      <KitchenBoard v-if="page === 'orders' || mode !== 'kitchen'" :tickets="kitchen.active" :mode="mode"
        @status="onStatus" @toggle="onToggle" />

      <div v-else class="flex-1 overflow-y-auto px-4 pb-24 lg:pb-6">
        <p class="text-sm text-ink-2 mb-3">Menu yang ditandai habis langsung terkunci di layar kasir.</p>
        <div class="relative max-w-md mb-4">
          <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input v-model="query" type="search" class="input pl-9" placeholder="Cari menu" aria-label="Cari menu">
        </div>
        <ul class="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
          <li v-for="p in products" :key="p.id">
            <label class="card flex items-center gap-3 px-4 py-3 cursor-pointer" :class="p.sold_out ? 'border-danger/40 bg-danger/5' : ''">
              <span class="flex-1 font-medium" :class="p.sold_out ? 'line-through text-ink-3' : ''">{{ p.name }}</span>
              <span v-if="p.sold_out" class="text-xs font-bold text-danger">HABIS</span>
              <input type="checkbox" class="h-5 w-5 accent-[var(--color-danger)]" :checked="p.sold_out" :aria-label="`${p.name} habis`"
                @change="toggleSoldOut(p.id, ($event.target as HTMLInputElement).checked)">
            </label>
          </li>
        </ul>
      </div>
    </div>
  </NuxtLayout>
</template>
