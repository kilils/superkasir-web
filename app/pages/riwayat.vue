<script setup lang="ts">
import { ChevronLeft, ChevronRight, Search, ReceiptText, WifiOff } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { localNow } from '#shared/schedule'
import { addDays, dayRange, fmtDay, fmtTime } from '~/utils/dates'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Riwayat Transaksi — SuperKasir' })

interface Row {
  id: string; number: string; status: 'PAID' | 'VOID'; total: number; paid_at: string | null; voided_at: string | null; updated_at: string
  channel_name: string; cashier_name: string; customer_name: string; table_no: string; voucher_code: string | null; offline: boolean
  branch_id: string
}
const session = useSession()
const toast = useToast()
const route = useRoute()
const today = localNow(session.timezone).date
const day = ref(typeof route.query.tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.tanggal) ? route.query.tanggal : today)
const query = ref('')
const rows = ref<Row[]>([])
const loading = ref(false)
// Admin+ boleh melihat cabang lain; mulai dari cabang perangkat ini.
const branch = ref<string | null>(session.branch?.id ?? null)
const branchNames = computed(() => new Map(session.branches.map((b) => [b.id, b.name])))
const showBranch = computed(() => session.multiBranch && !branch.value)

async function load() {
  loading.value = true
  const [from, to] = dayRange(day.value, session.timezone)
  try {
    let q = useSupabase().from('orders')
      .select('id, number, status, total, paid_at, voided_at, updated_at, channel_name, cashier_name, customer_name, table_no, voucher_code, offline, branch_id')
    if (branch.value) q = q.eq('branch_id', branch.value)
    const data = await sbQuery<Row[]>(q
      .in('status', ['PAID', 'VOID'])
      .or(`and(paid_at.gte.${from},paid_at.lt.${to}),and(status.eq.VOID,voided_at.gte.${from},voided_at.lt.${to})`)
      .order('paid_at', { ascending: false, nullsFirst: false }).limit(1000))
    rows.value = data.map((r) => ({ ...r, total: Number(r.total) }))
  } catch (e) { toast.error(errorMessage(e)); rows.value = [] } finally { loading.value = false }
}
watch(day, (d) => { void navigateTo({ query: d === today ? {} : { tanggal: d } }, { replace: true }); void load() })
watch(branch, load)
await load()

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return rows.value.filter((o) => !q || o.number.toLowerCase().includes(q) || o.customer_name.toLowerCase().includes(q) || o.table_no.toLowerCase() === q)
})
const paid = computed(() => rows.value.filter((o) => o.status === 'PAID'))
const total = computed(() => paid.value.reduce((a, o) => a + o.total, 0))
const meta = (o: Row) => [fmtTime(o.paid_at ?? o.voided_at ?? o.updated_at, session.timezone), showBranch.value ? branchNames.value.get(o.branch_id) : null, o.channel_name, o.cashier_name,
  o.customer_name || null, o.table_no ? `Meja ${o.table_no}` : null].filter(Boolean).join(' · ')
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Riwayat Transaksi" />
      <BranchPicker v-if="session.can('ADMIN')" v-model="branch" class="mb-3" />
      <div class="flex items-center gap-2 mb-4">
        <button class="btn-outline h-11 w-11 px-0" aria-label="Hari sebelumnya" @click="day = addDays(day, -1)"><ChevronLeft class="h-5 w-5" /></button>
        <label class="flex-1 relative">
          <span class="sr-only">Tanggal</span>
          <input v-model="day" type="date" :max="today" class="input text-center font-semibold">
        </label>
        <button class="btn-outline h-11 w-11 px-0" aria-label="Hari berikutnya" :disabled="day >= today" @click="day = addDays(day, 1)"><ChevronRight class="h-5 w-5" /></button>
      </div>
      <p class="text-center text-sm text-ink-2 -mt-2 mb-4">{{ day === today ? 'Hari ini, ' : '' }}{{ fmtDay(day, true) }}</p>
      <div class="grid grid-cols-2 gap-3 mb-4">
        <div class="card p-4"><div class="text-sm text-ink-2">Transaksi lunas</div><div class="text-2xl font-bold" data-testid="history-count">{{ paid.length }}</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Total penjualan</div><div class="text-2xl font-bold">{{ formatRp(total) }}</div></div>
      </div>
      <div class="relative mb-3">
        <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
        <input v-model="query" type="search" class="input pl-9" placeholder="Cari no. transaksi / pelanggan / meja" aria-label="Cari transaksi">
      </div>
      <p v-if="loading" class="text-center text-ink-3 py-8">Memuat…</p>
      <EmptyState v-else-if="!filtered.length" :icon="ReceiptText" title="Belum ada transaksi" text="Transaksi pada tanggal ini akan muncul di sini" />
      <ul v-else class="card divide-y divide-line/50">
        <li v-for="o in filtered" :key="o.id">
          <NuxtLink :to="`/kasir/struk/${o.id}?dari=riwayat`" class="flex items-center gap-3 px-4 py-3 hover:bg-maroon-50">
            <div class="flex-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold">{{ o.number }}</span>
                <span v-if="o.status === 'VOID'" class="text-[11px] font-semibold rounded-full px-2 bg-danger/10 text-danger">Batal</span>
                <span v-else-if="o.voucher_code" class="text-[11px] font-semibold rounded-full px-2 bg-gold-100 text-gold-ink">{{ o.voucher_code }}</span>
                <WifiOff v-if="o.offline" class="h-3.5 w-3.5 text-ink-3" aria-label="Dibuat saat offline" />
              </div>
              <div class="text-sm text-ink-2 truncate">{{ meta(o) }}</div>
            </div>
            <div class="font-semibold" :class="o.status === 'VOID' && 'line-through text-ink-3'">{{ formatRp(o.total) }}</div>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>
