<script setup lang="ts">
import { ShoppingCart, Clock, Menu, ChefHat, ClipboardList } from 'lucide-vue-next'
import { ROLE_LABEL } from '~/utils/settings'
import { watchOpenOrders } from '~/stores/openOrders'
import { watchCatalogProducts } from '~/stores/catalog'
import { unlockSound } from '~/utils/sound'

const session = useSession()
const openOrders = useOpenOrders()
const route = useRoute()
const isCashier = computed(() => session.can('CASHIER'))
const kitchenOn = computed(() => session.settings.kitchenDisplayEnabled)
const nav = computed(() => {
  const items = [] as { to: string; label: string; icon: unknown; badge?: number }[]
  if (isCashier.value) {
    items.push({ to: '/kasir', label: 'Kasir', icon: ShoppingCart }, { to: '/pesanan', label: 'Pesanan', icon: ClipboardList, badge: openOrders.count })
    if (kitchenOn.value) items.push({ to: '/dapur', label: 'Dapur', icon: ChefHat })
    items.push({ to: '/shift', label: 'Shift', icon: Clock })
  } else items.push({ to: '/dapur', label: 'Dapur', icon: ChefHat })
  items.push({ to: '/lainnya', label: 'Lainnya', icon: Menu })
  return items
})
const active = (to: string) => route.path === to || route.path.startsWith(to + '/')

onMounted(() => {
  if (isCashier.value) {
    watchOpenOrders()
    watchCatalogProducts()
    if (!openOrders.loaded) void openOrders.load().catch(() => {})
  }
  // Izinkan bunyi notifikasi setelah interaksi pertama.
  window.addEventListener('pointerdown', unlockSound, { once: true })
})
</script>

<template>
  <div class="h-full flex flex-col lg:flex-row">
    <!-- Rail navigasi (layar lebar) -->
    <nav class="hidden lg:flex flex-col items-center w-24 shrink-0 bg-maroon text-white py-4 gap-1" aria-label="Navigasi utama">
      <StoreLogo class="h-11 w-11 mb-4 ring-2 ring-white/30 rounded-[14px]" />
      <NuxtLink v-for="n in nav" :key="n.to" :to="n.to"
        class="relative flex flex-col items-center gap-1 w-20 py-2.5 rounded-2xl text-xs font-medium transition"
        :class="active(n.to) ? 'bg-white text-maroon' : 'text-white/85 hover:bg-white/10'">
        <component :is="n.icon" class="h-6 w-6" />
        {{ n.label }}
        <span v-if="n.badge" class="absolute top-1 right-3 min-w-5 h-5 px-1 rounded-full bg-gold text-ink text-[11px] font-bold grid place-items-center">{{ n.badge }}</span>
      </NuxtLink>
      <div class="mt-auto text-center px-1 flex flex-col items-center gap-2">
        <SyncStatus compact />
        <div>
          <div class="text-[11px] leading-tight font-semibold truncate w-20">{{ session.staff?.name }}</div>
          <div class="text-[10px] text-gold">{{ session.staff ? ROLE_LABEL[session.staff.role] : '' }}</div>
        </div>
      </div>
    </nav>

    <main class="flex-1 min-h-0 min-w-0 flex flex-col">
      <div class="lg:hidden empty:hidden px-4 pt-2 flex justify-end"><SyncStatus /></div>
      <ReadyBanner v-if="isCashier && kitchenOn" />
      <slot />
    </main>

    <!-- Navigasi bawah (HP & tablet tegak) -->
    <nav class="lg:hidden flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]" aria-label="Navigasi utama">
      <NuxtLink v-for="n in nav" :key="n.to" :to="n.to" class="relative flex-1 flex flex-col items-center gap-0.5 py-2 text-xs font-medium"
        :class="active(n.to) ? 'text-maroon' : 'text-ink-2'">
        <span class="px-4 py-1 rounded-full" :class="active(n.to) ? 'bg-maroon-100' : ''"><component :is="n.icon" class="h-5 w-5" /></span>
        {{ n.label }}
        <span v-if="n.badge" class="absolute top-0.5 left-1/2 ml-2 min-w-5 h-5 px-1 rounded-full bg-maroon text-white text-[11px] font-bold grid place-items-center">{{ n.badge }}</span>
      </NuxtLink>
    </nav>
  </div>
</template>
