<script setup lang="ts">
import { ShoppingCart, Clock, Menu, ChefHat } from 'lucide-vue-next'
import { ROLE_LABEL } from '~/utils/settings'

const session = useSession()
const route = useRoute()
const nav = computed(() => {
  const items = [] as { to: string; label: string; icon: unknown }[]
  if (session.can('CASHIER')) items.push({ to: '/kasir', label: 'Kasir', icon: ShoppingCart }, { to: '/shift', label: 'Shift', icon: Clock })
  else items.push({ to: '/dapur', label: 'Dapur', icon: ChefHat })
  items.push({ to: '/lainnya', label: 'Lainnya', icon: Menu })
  return items
})
const active = (to: string) => route.path === to || route.path.startsWith(to + '/')
</script>

<template>
  <div class="h-full flex flex-col lg:flex-row">
    <!-- Rail navigasi (layar lebar) -->
    <nav class="hidden lg:flex flex-col items-center w-24 shrink-0 bg-maroon text-white py-4 gap-1" aria-label="Navigasi utama">
      <StoreLogo class="h-11 w-11 mb-4 ring-2 ring-white/30 rounded-[14px]" />
      <NuxtLink v-for="n in nav" :key="n.to" :to="n.to"
        class="flex flex-col items-center gap-1 w-20 py-2.5 rounded-2xl text-xs font-medium transition"
        :class="active(n.to) ? 'bg-white text-maroon' : 'text-white/85 hover:bg-white/10'">
        <component :is="n.icon" class="h-6 w-6" />
        {{ n.label }}
      </NuxtLink>
      <div class="mt-auto text-center px-1">
        <div class="text-[11px] leading-tight font-semibold truncate w-20">{{ session.staff?.name }}</div>
        <div class="text-[10px] text-gold">{{ session.staff ? ROLE_LABEL[session.staff.role] : '' }}</div>
      </div>
    </nav>

    <main class="flex-1 min-h-0 min-w-0 flex flex-col">
      <slot />
    </main>

    <!-- Navigasi bawah (HP & tablet tegak) -->
    <nav class="lg:hidden flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]" aria-label="Navigasi utama">
      <NuxtLink v-for="n in nav" :key="n.to" :to="n.to" class="flex-1 flex flex-col items-center gap-0.5 py-2 text-xs font-medium"
        :class="active(n.to) ? 'text-maroon' : 'text-ink-2'">
        <span class="px-5 py-1 rounded-full" :class="active(n.to) ? 'bg-maroon-100' : ''"><component :is="n.icon" class="h-5 w-5" /></span>
        {{ n.label }}
      </NuxtLink>
    </nav>
  </div>
</template>
