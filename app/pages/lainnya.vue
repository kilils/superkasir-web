<script setup lang="ts">
import { LogOut, Monitor, KeyRound, ChefHat, BarChart3, Settings, Users, Tag, Package, History, ClipboardList } from 'lucide-vue-next'
import { ROLE_LABEL } from '~/utils/settings'
useHead({ title: 'Lainnya — SuperKasir' })

const session = useSession()
const cart = useCart()
const { device } = useDevice()
const showPin = ref(false)
const soon = [
  { icon: ClipboardList, label: 'Pesanan Terbuka', phase: 2 },
  { icon: ChefHat, label: 'Layar Dapur', phase: 2 },
  { icon: History, label: 'Riwayat Transaksi', phase: 3 },
  { icon: Package, label: 'Kelola Menu & Stok', phase: 3 },
  { icon: Tag, label: 'Promo & Voucher', phase: 3 },
  { icon: BarChart3, label: 'Laporan & Dasbor', phase: 3 },
  { icon: Users, label: 'Pengguna', phase: 3 },
  { icon: Settings, label: 'Pengaturan', phase: 3 },
]
async function logout() {
  await session.logout()
  cart.clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-3xl mx-auto p-4 lg:p-8 space-y-6">
      <section class="card p-5 flex items-center gap-4">
        <div class="h-14 w-14 rounded-full bg-maroon text-white grid place-items-center text-xl font-bold">{{ session.staff?.name.slice(0, 1).toUpperCase() }}</div>
        <div class="flex-1 min-w-0">
          <div class="font-bold text-lg">{{ session.staff?.name }}</div>
          <div class="text-sm text-ink-2">{{ session.staff ? ROLE_LABEL[session.staff.role] : '' }} · {{ session.store?.name }}</div>
        </div>
        <button class="btn-outline" @click="logout"><LogOut class="h-4 w-4" /> Keluar</button>
      </section>

      <div v-if="session.staff?.isDefaultPin" class="rounded-xl bg-gold-100 text-gold-ink p-4 text-sm flex items-center gap-3" role="status">
        <span class="flex-1">⚠️ Anda masih memakai PIN bawaan. Segera ganti PIN agar akun aman.</span>
        <button class="btn-gold h-9 text-sm" @click="showPin = true">Ganti PIN</button>
      </div>

      <section class="card divide-y divide-line/50">
        <button class="w-full text-left flex items-center gap-3 p-4 hover:bg-maroon-50" @click="showPin = true">
          <KeyRound class="h-5 w-5 text-maroon" /><span class="flex-1 font-medium">Ganti PIN</span>
        </button>
        <NuxtLink to="/perangkat" class="flex items-center gap-3 p-4 hover:bg-maroon-50">
          <Monitor class="h-5 w-5 text-maroon" /><span class="flex-1 font-medium">Perangkat ini</span>
          <span class="text-sm text-ink-2">{{ device?.name }} · {{ device?.code }}</span>
        </NuxtLink>
      </section>

      <section>
        <h2 class="text-sm font-semibold text-ink-2 mb-2">Segera hadir</h2>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div v-for="s in soon" :key="s.label" class="card p-4 opacity-60">
            <component :is="s.icon" class="h-6 w-6 text-maroon mb-2" />
            <div class="text-sm font-semibold">{{ s.label }}</div>
            <div class="text-xs text-ink-3">Tahap {{ s.phase }}</div>
          </div>
        </div>
      </section>
    </div>
    <ChangePinDialog v-if="showPin" @close="showPin = false" />
  </div>
</template>
