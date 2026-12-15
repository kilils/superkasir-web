<script setup lang="ts">
import { AlertTriangle, CheckCircle2, ChefHat, ClipboardList, Clock, PackageX, RefreshCw } from 'lucide-vue-next'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { formatRp } from '#shared/money'
import { fmtDateTime, fmtTime } from '~/utils/dates'
import { avgTicket, REVIEW_LABEL, type SalesReport } from '~/utils/report'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Dasbor — SuperKasir' })

interface Live {
  today: SalesReport
  yesterday: { net_sales: number; order_count: number }
  open_orders: { count: number; total: number }
  kitchen: { new: number; cooking: number; ready: number }
  shifts: { id: string; staff_name: string; opened_at: string; opening_cash: number; device_name: string | null; device_code: string | null; branch_name: string; sales: number; cash: number; order_count: number }[]
  low_stock: { id: string; name: string; stock: number; threshold: number; branch_id: string; branch_name: string }[]
  reviews_pending: number
  generated_at: string
}
interface Review { id: string; kind: string; order_id: string | null; message: string; created_at: string; resolved_at: string | null; resolved_by: string | null; details: Record<string, unknown> }

const session = useSession()
const toast = useToast()
const live = ref<Live | null>(null)
const reviews = ref<Review[]>([])
const showResolved = ref(false)
const loading = ref(false)
const branch = ref<string | null>(null)
const showBranch = computed(() => session.multiBranch && !branch.value)

async function loadReviews() {
  let q = useSupabase().from('review_items').select('id, kind, order_id, message, created_at, resolved_at, resolved_by, details')
  if (branch.value) q = q.eq('branch_id', branch.value)
  q = showResolved.value ? q.not('resolved_at', 'is', null).order('resolved_at', { ascending: false }).limit(30) : q.is('resolved_at', null).order('created_at', { ascending: false }).limit(100)
  reviews.value = await sbQuery<Review[]>(q)
}
async function load() {
  loading.value = true
  try {
    const [l] = await Promise.all([rpc<Live>('dashboard_live', { p_branch: branch.value }), loadReviews()])
    live.value = l
  } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
await load()
watch(branch, load)
watch(showResolved, () => { void loadReviews().catch((e) => toast.error(errorMessage(e))) })

// Perubahan transaksi/dapur di toko -> dasbor diperbarui (dijeda agar tidak terlalu sering).
let timer: ReturnType<typeof setTimeout> | null = null
let poll: ReturnType<typeof setInterval> | null = null
let channel: RealtimeChannel | null = null
const soon = () => { if (timer) clearTimeout(timer); timer = setTimeout(load, 1500) }
onMounted(() => {
  channel = useSupabase().channel('dasbor')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'kitchen_tickets' }, soon)
    .subscribe()
  poll = setInterval(load, 60_000)
})
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  if (poll) clearInterval(poll)
  if (channel) void useSupabase().removeChannel(channel)
})

const delta = computed(() => {
  const l = live.value
  if (!l || !l.yesterday.net_sales) return null
  return Math.round(((l.today.net_sales - l.yesterday.net_sales) / l.yesterday.net_sales) * 100)
})
const hourly = computed(() => {
  const h = live.value?.today.hourly ?? []
  const nowHour = Number(fmtTime(new Date(), session.timezone).slice(0, 2))
  const firstSale = h.findIndex((x) => x.total > 0)
  const start = Math.max(0, Math.min(firstSale < 0 ? 8 : firstSale, 8))
  return h.slice(start, Math.max(start + 1, nowHour + 1)).map((x) => ({ label: String(x.hour).padStart(2, '0'), value: x.total, sub: `${x.count} transaksi` }))
})

const resolving = ref<Review | null>(null)
const busy = ref(false)
async function resolve(note: string) {
  busy.value = true
  try {
    await rpc('resolve_review', { p_id: resolving.value!.id, p_note: note })
    toast.success('Ditandai selesai')
    resolving.value = null
    await load()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-6xl mx-auto p-4 lg:p-8">
      <PageHeader title="Dasbor" :subtitle="live ? `Diperbarui ${fmtTime(live.generated_at, session.timezone)} · otomatis saat ada transaksi` : ''">
        <button class="btn-outline" :disabled="loading" aria-label="Muat ulang" @click="load"><RefreshCw class="h-4 w-4" :class="loading && 'animate-spin'" /></button>
        <NuxtLink to="/laporan" class="btn-outline">Laporan lengkap</NuxtLink>
      </PageHeader>

      <BranchPicker v-model="branch" class="mb-4" />
      <div v-if="live" class="space-y-4">
        <div class="grid lg:grid-cols-[1.3fr_1fr] gap-4">
          <section class="card p-5">
            <div class="text-sm text-ink-2">Penjualan hari ini</div>
            <div class="text-5xl font-bold my-1" data-testid="today-sales">{{ formatRp(live.today.net_sales) }}</div>
            <div class="text-sm">
              <span v-if="delta != null" class="font-semibold" :class="delta >= 0 ? 'text-success' : 'text-danger'">{{ delta >= 0 ? '▲' : '▼' }} {{ Math.abs(delta) }}%</span>
              <span class="text-ink-2"> vs kemarin di jam yang sama ({{ formatRp(live.yesterday.net_sales) }})</span>
            </div>
            <div class="grid grid-cols-3 gap-3 mt-4 text-sm">
              <div><div class="text-ink-2">Transaksi</div><div class="text-xl font-bold">{{ live.today.order_count }}</div></div>
              <div><div class="text-ink-2">Rata-rata</div><div class="text-xl font-bold">{{ formatRp(avgTicket(live.today)) }}</div></div>
              <div><div class="text-ink-2">Dibatalkan</div><div class="text-xl font-bold">{{ live.today.void_count }}</div></div>
            </div>
          </section>
          <div class="grid grid-cols-2 gap-3">
            <NuxtLink to="/pesanan" class="card p-4 hover:shadow-md">
              <ClipboardList class="h-5 w-5 text-maroon mb-1" />
              <div class="text-sm text-ink-2">Pesanan terbuka</div>
              <div class="text-2xl font-bold">{{ live.open_orders.count }}</div>
              <div class="text-xs text-ink-2">{{ formatRp(live.open_orders.total) }} belum dibayar</div>
            </NuxtLink>
            <div class="card p-4">
              <ChefHat class="h-5 w-5 text-maroon mb-1" />
              <div class="text-sm text-ink-2">Dapur</div>
              <div class="text-sm mt-1 space-y-0.5">
                <div class="flex justify-between"><span>Baru</span><b>{{ live.kitchen.new }}</b></div>
                <div class="flex justify-between"><span>Dimasak</span><b>{{ live.kitchen.cooking }}</b></div>
                <div class="flex justify-between"><span>Siap antar</span><b>{{ live.kitchen.ready }}</b></div>
              </div>
            </div>
            <div class="card p-4 col-span-2" :class="live.reviews_pending ? 'border-warning/50 bg-warning/5' : ''">
              <div class="flex items-center gap-2">
                <AlertTriangle v-if="live.reviews_pending" class="h-5 w-5 text-warning" />
                <CheckCircle2 v-else class="h-5 w-5 text-success" />
                <span class="font-semibold">{{ live.reviews_pending ? `${live.reviews_pending} perlu ditinjau` : 'Tidak ada yang perlu ditinjau' }}</span>
              </div>
              <div class="text-xs text-ink-2 mt-1">Konflik transaksi offline, bayar ganda, stok minus, dll.</div>
            </div>
          </div>
        </div>

        <SectionCard v-if="showBranch && (live.today.branches?.length ?? 0) > 1" title="Penjualan hari ini per cabang">
          <HBarList :items="live.today.branches!.map((b) => ({ name: b.name, value: b.total, sub: `${b.count}×` }))" :format="formatRp" />
        </SectionCard>

        <SectionCard title="Penjualan per jam hari ini">
          <BarChart :items="hourly" :format="formatRp" :height="160" :every="hourly.length > 12 ? 2 : 1" label="Penjualan per jam hari ini" />
        </SectionCard>

        <div class="grid lg:grid-cols-2 gap-4 items-start">
          <SectionCard title="Perlu ditinjau" subtitle="Transaksi tetap diterima; periksa lalu tandai selesai">
            <template #actions>
              <button class="chip h-8" :class="showResolved && 'chip-on'" :aria-pressed="showResolved" @click="showResolved = !showResolved">Sudah selesai</button>
            </template>
            <p v-if="!reviews.length" class="text-sm text-ink-3">{{ showResolved ? 'Belum ada yang diselesaikan' : 'Semua beres 👍' }}</p>
            <ul class="divide-y divide-line/40" data-testid="review-list">
              <li v-for="r in reviews" :key="r.id" class="py-3 flex items-start gap-3">
                <div class="flex-1 min-w-0">
                  <div class="text-[11px] font-semibold uppercase text-warning">{{ REVIEW_LABEL[r.kind] ?? r.kind }}</div>
                  <div class="text-sm">{{ r.message }}</div>
                  <div class="text-xs text-ink-2">{{ fmtDateTime(r.created_at, session.timezone) }}
                    <template v-if="r.resolved_at"> · selesai oleh {{ r.resolved_by }}<template v-if="r.details?.resolution_note">: {{ r.details.resolution_note }}</template></template>
                  </div>
                  <NuxtLink v-if="r.order_id" :to="`/kasir/struk/${r.order_id}?dari=riwayat`" class="text-xs text-maroon underline">Lihat transaksi</NuxtLink>
                </div>
                <button v-if="!r.resolved_at" class="btn-outline h-9 text-sm" @click="resolving = r">Selesai</button>
              </li>
            </ul>
          </SectionCard>
          <div class="space-y-4">
            <SectionCard title="Shift berjalan">
              <p v-if="!live.shifts.length" class="text-sm text-ink-3">Tidak ada shift yang sedang buka</p>
              <ul class="divide-y divide-line/40">
                <li v-for="s in live.shifts" :key="s.id" class="py-2 flex items-center gap-3 text-sm">
                  <Clock class="h-4 w-4 text-ink-3 shrink-0" />
                  <div class="flex-1 min-w-0">
                    <div class="font-semibold">{{ s.staff_name }} <span class="font-normal text-ink-2">· <template v-if="showBranch">{{ s.branch_name }} · </template>{{ s.device_name ?? '-' }} {{ s.device_code }}</span></div>
                    <div class="text-ink-2">Buka {{ fmtTime(s.opened_at, session.timezone) }} · {{ s.order_count }} transaksi</div>
                  </div>
                  <div class="text-right tabular-nums"><div class="font-semibold">{{ formatRp(s.sales) }}</div><div class="text-xs text-ink-2">kas {{ formatRp(s.cash) }}</div></div>
                </li>
              </ul>
            </SectionCard>
            <SectionCard title="Stok menipis">
              <p v-if="!live.low_stock.length" class="text-sm text-ink-3">Semua stok aman</p>
              <ul class="divide-y divide-line/40">
                <li v-for="p in live.low_stock" :key="`${p.id}:${p.branch_id}`" class="py-2 flex items-center gap-2 text-sm">
                  <PackageX class="h-4 w-4 shrink-0" :class="p.stock <= 0 ? 'text-danger' : 'text-warning'" />
                  <span class="flex-1 truncate">{{ p.name }}<span v-if="showBranch" class="text-ink-2"> · {{ p.branch_name }}</span></span>
                  <b :class="p.stock <= 0 ? 'text-danger' : 'text-warning'">{{ p.stock }}</b>
                </li>
              </ul>
              <NuxtLink v-if="live.low_stock.length" to="/kelola/stok" class="text-sm text-maroon underline">Atur stok</NuxtLink>
            </SectionCard>
            <SectionCard title="Menu terlaris hari ini">
              <HBarList :items="live.today.products.slice(0, 5).map((p) => ({ name: p.name, value: p.total, sub: `${p.qty}×` }))" :format="formatRp" />
            </SectionCard>
          </div>
        </div>
      </div>
    </div>
    <ConfirmDialog v-if="resolving" title="Tandai selesai?" confirm-text="Tandai Selesai" :busy="busy" :message="resolving.message"
      @confirm="resolve" @close="resolving = null" />
  </div>
</template>
