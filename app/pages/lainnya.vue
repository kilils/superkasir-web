<script setup lang="ts">
import { LogOut, Monitor, KeyRound, BarChart3, Settings, Users, BadgePercent, Ticket, Package, History, LayoutDashboard,
  UtensilsCrossed, Tags, ListPlus, Store, MonitorSmartphone, Printer, Clock, ScrollText, MapPin, Building2,
  Wheat, ShoppingBasket, ClipboardCheck, ChefHat } from 'lucide-vue-next'
import { ROLE_LABEL, type Role } from '~/utils/settings'
useHead({ title: 'Lainnya — SuperKasir' })

const session = useSession()
const cart = useCart()
const { device } = useDevice()
const printer = usePrinter()
const printerLabel = computed(() => (printer.direct ? `${printer.config.name || 'Printer'} · ${printer.status === 'ready' ? 'tersambung' : 'belum tersambung'}` : 'Cetak lewat browser'))
const showPin = ref(false)
interface Tile {
  to: string
  icon: unknown
  label: string
  hint: string
  min: Role
  /** Hanya kantor pusat. */
  hq?: boolean
  /** Hanya bila ada lebih dari satu cabang. */
  multi?: boolean
}
const groups: { title: string; tiles: Tile[] }[] = [
  { title: 'Penjualan', tiles: [
    { to: '/dasbor', icon: LayoutDashboard, label: 'Dasbor', hint: 'Pantau toko & perlu ditinjau', min: 'ADMIN' },
    { to: '/laporan', icon: BarChart3, label: 'Laporan', hint: 'Penjualan per hari, jam, menu', min: 'ADMIN' },
    { to: '/riwayat', icon: History, label: 'Riwayat Transaksi', hint: 'Cetak ulang, struk digital', min: 'CASHIER' },
    { to: '/riwayat-shift', icon: Clock, label: 'Riwayat Shift', hint: 'Rekap kas & selisih', min: 'ADMIN' },
  ] },
  { title: 'Kelola', tiles: [
    { to: '/kelola/menu', icon: UtensilsCrossed, label: 'Menu', hint: 'Daftar menu, harga, foto', min: 'ADMIN', hq: true },
    { to: '/kelola/menu-cabang', icon: Building2, label: 'Menu Cabang', hint: 'Harga cabang, tampil, habis', min: 'ADMIN', multi: true },
    { to: '/kelola/kategori', icon: Tags, label: 'Kategori', hint: 'Kelompok & urutan menu', min: 'ADMIN', hq: true },
    { to: '/kelola/addon', icon: ListPlus, label: 'Add-on', hint: 'Topping, sambal, level pedas', min: 'ADMIN', hq: true },
    { to: '/kelola/channel', icon: Store, label: 'Channel & Harga', hint: 'Dine in, take away, ojol', min: 'ADMIN', hq: true },
    { to: '/kelola/promo', icon: BadgePercent, label: 'Promo', hint: 'Diskon terjadwal', min: 'ADMIN', hq: true },
    { to: '/kelola/voucher', icon: Ticket, label: 'Voucher', hint: 'Kode voucher & kuota', min: 'ADMIN', hq: true },
    { to: '/kelola/stok', icon: Package, label: 'Stok', hint: 'Stok menu & riwayat', min: 'ADMIN' },
  ] },
  { title: 'Bahan & HPP', tiles: [
    { to: '/kelola/bahan', icon: Wheat, label: 'Bahan Baku', hint: 'Stok bahan & harga rata-rata', min: 'ADMIN' },
    { to: '/kelola/pembelian', icon: ShoppingBasket, label: 'Pembelian', hint: 'Catat belanja bahan', min: 'ADMIN' },
    { to: '/kelola/opname', icon: ClipboardCheck, label: 'Stock Opname', hint: 'Hitung fisik & selisih', min: 'ADMIN' },
    { to: '/kelola/resep', icon: ChefHat, label: 'Resep & HPP', hint: 'Takaran bahan, modal, margin', min: 'ADMIN' },
  ] },
  { title: 'Toko', tiles: [
    { to: '/kelola/cabang', icon: MapPin, label: 'Cabang', hint: 'Daftar cabang, alamat struk', min: 'OWNER' },
    { to: '/kelola/pengguna', icon: Users, label: 'Pengguna', hint: 'Akun & PIN staf', min: 'OWNER' },
    { to: '/kelola/perangkat', icon: MonitorSmartphone, label: 'Perangkat', hint: 'Perangkat terdaftar', min: 'OWNER' },
    { to: '/pengaturan', icon: Settings, label: 'Pengaturan', hint: 'Toko, struk, pajak, QRIS', min: 'ADMIN', hq: true },
    { to: '/log-aktivitas', icon: ScrollText, label: 'Log Aktivitas', hint: 'Siapa mengubah apa', min: 'OWNER' },
  ] },
]
const visible = computed(() => groups.map((g) => ({ ...g, tiles: g.tiles.filter((t) => session.can(t.min) && (!t.hq || session.hq) && (!t.multi || session.branches.length > 1)) })).filter((g) => g.tiles.length))
async function logout() {
  try { await session.logout() } catch (e) { useToast().error(errorMessage(e)); return }
  cart.clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8 space-y-6">
      <section class="card p-5 flex items-center gap-4">
        <div class="h-14 w-14 rounded-full bg-maroon text-white grid place-items-center text-xl font-bold">{{ session.staff?.name.slice(0, 1).toUpperCase() }}</div>
        <div class="flex-1 min-w-0">
          <div class="font-bold text-lg">{{ session.staff?.name }}</div>
          <div class="text-sm text-ink-2">{{ session.staff ? ROLE_LABEL[session.staff.role] : '' }} · {{ session.store?.name }}<template v-if="session.multiBranch"> · <span data-testid="profile-branch">Cabang {{ session.branchName }}</span></template></div>
        </div>
        <button class="btn-outline" @click="logout"><LogOut class="h-4 w-4" /> Keluar</button>
      </section>

      <div v-if="session.staff?.isDefaultPin" class="rounded-xl bg-gold-100 text-gold-ink p-4 text-sm flex items-center gap-3" role="status">
        <span class="flex-1">⚠️ Anda belum mengganti PIN sendiri (PIN bawaan atau dibuat Owner). Segera ganti PIN agar akun aman.</span>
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
        <NuxtLink v-if="session.can('CASHIER')" to="/printer" class="flex items-center gap-3 p-4 hover:bg-maroon-50">
          <Printer class="h-5 w-5 text-maroon" /><span class="flex-1 font-medium">Printer</span>
          <span class="text-sm text-ink-2" data-testid="printer-status">{{ printerLabel }}</span>
        </NuxtLink>
      </section>

      <section v-for="g in visible" :key="g.title">
        <h2 class="text-sm font-semibold text-ink-2 mb-2">{{ g.title }}</h2>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          <NuxtLink v-for="t in g.tiles" :key="t.to" :to="t.to" class="card p-4 hover:shadow-md hover:-translate-y-0.5 transition">
            <component :is="t.icon" class="h-6 w-6 text-maroon mb-2" />
            <div class="font-semibold">{{ t.label }}</div>
            <div class="text-xs text-ink-2">{{ t.hint }}</div>
          </NuxtLink>
        </div>
      </section>
    </div>
    <ChangePinDialog v-if="showPin" @close="showPin = false" />
  </div>
</template>
