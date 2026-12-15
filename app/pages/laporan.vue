<script setup lang="ts">
import { AlertTriangle, Download, Table2, BarChart3 } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { localNow } from '#shared/schedule'
import { addDays, fmtDay, fmtDayShort } from '~/utils/dates'
import { avgTicket, grossMargin, METHOD_LABEL, reportCsv, type SalesReport } from '~/utils/report'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Laporan Penjualan — SuperKasir' })

const session = useSession()
const toast = useToast()
const today = localNow(session.timezone).date
const PRESETS = [
  { key: 'today', label: 'Hari ini' }, { key: 'yesterday', label: 'Kemarin' }, { key: 'week', label: '7 hari' },
  { key: 'month', label: 'Bulan ini' }, { key: 'lastMonth', label: 'Bulan lalu' }, { key: 'custom', label: 'Pilih tanggal' },
] as const
type Preset = (typeof PRESETS)[number]['key']
const preset = ref<Preset>('today')
const customFrom = ref(addDays(today, -6))
const customTo = ref(today)
const range = computed<[string, string]>(() => {
  const ym = today.slice(0, 8)
  switch (preset.value) {
    case 'yesterday': return [addDays(today, -1), addDays(today, -1)]
    case 'week': return [addDays(today, -6), today]
    case 'month': return [`${ym}01`, today]
    case 'lastMonth': { const end = addDays(`${ym}01`, -1); return [`${end.slice(0, 8)}01`, end] }
    case 'custom': return customFrom.value <= customTo.value ? [customFrom.value, customTo.value] : [customTo.value, customFrom.value]
    default: return [today, today]
  }
})
const branch = ref<string | null>(null)
const branchLabel = computed(() => (session.multiBranch ? session.branches.find((b) => b.id === branch.value)?.name ?? 'Semua cabang' : ''))
const report = ref<SalesReport | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try { report.value = await rpc<SalesReport>('sales_report', { p_from: range.value[0], p_to: range.value[1], p_branch: branch.value }) } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
watch([range, branch], load)
await load()

const multiDay = computed(() => (report.value?.daily.length ?? 0) > 1)
const chartMode = ref<'day' | 'hour'>('day')
const showTable = ref(false)
const chart = computed(() => {
  const r = report.value
  if (!r) return []
  if (multiDay.value && chartMode.value === 'day') return r.daily.map((d) => ({ label: fmtDayShort(d.date), value: d.total, sub: `${d.count} transaksi` }))
  return r.hourly.map((h) => ({ label: String(h.hour).padStart(2, '0'), value: h.total, sub: `${h.count} transaksi` }))
})
const chartTitle = computed(() => (multiDay.value && chartMode.value === 'day' ? 'Penjualan per hari' : 'Penjualan per jam'))
const every = computed(() => (chart.value.length > 16 ? Math.ceil(chart.value.length / 8) : chart.value.length > 12 ? 2 : 1))
const margin = computed(() => (report.value ? grossMargin(report.value) : null))
const pct = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')}%`)
const showProfit = ref(false)
const subtitle = computed(() => (branchLabel.value ? `${branchLabel.value} · ` : '') + (range.value[0] === range.value[1] ? fmtDay(range.value[0], true) : `${fmtDay(range.value[0])} – ${fmtDay(range.value[1])}`))

function exportCsv() {
  if (!report.value) return
  const blob = new Blob([reportCsv(report.value, session.store?.name ?? '', branchLabel.value)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `laporan-${range.value[0]}_${range.value[1]}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-6xl mx-auto p-4 lg:p-8">
      <PageHeader title="Laporan Penjualan" :subtitle="subtitle">
        <button class="btn-outline" :disabled="!report" @click="exportCsv"><Download class="h-4 w-4" /> Ekspor CSV</button>
      </PageHeader>
      <BranchPicker v-model="branch" class="mb-3" />
      <div class="flex flex-wrap items-center gap-2 mb-5" role="group" aria-label="Rentang tanggal">
        <button v-for="p in PRESETS" :key="p.key" class="chip" :class="preset === p.key && 'chip-on'" :aria-pressed="preset === p.key" @click="preset = p.key">{{ p.label }}</button>
        <template v-if="preset === 'custom'">
          <input v-model="customFrom" type="date" :max="today" class="input w-auto h-9" aria-label="Dari tanggal">
          <span class="text-ink-2">–</span>
          <input v-model="customTo" type="date" :max="today" class="input w-auto h-9" aria-label="Sampai tanggal">
        </template>
      </div>

      <div v-if="report" class="space-y-4 transition-opacity" :class="loading && 'opacity-60'">
        <div class="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <div class="card p-4"><div class="text-sm text-ink-2">Penjualan bersih</div><div class="text-2xl font-bold" data-testid="net-sales">{{ formatRp(report.net_sales) }}</div></div>
          <div class="card p-4"><div class="text-sm text-ink-2">Transaksi</div><div class="text-2xl font-bold">{{ report.order_count }}</div></div>
          <div class="card p-4"><div class="text-sm text-ink-2">Rata-rata / transaksi</div><div class="text-2xl font-bold">{{ formatRp(avgTicket(report)) }}</div></div>
          <div class="card p-4"><div class="text-sm text-ink-2">Total diskon</div><div class="text-2xl font-bold">{{ formatRp(report.discounts) }}</div></div>
          <div class="card p-4"><div class="text-sm text-ink-2">HPP</div><div class="text-2xl font-bold" data-testid="cogs">{{ formatRp(report.cogs ?? 0) }}</div></div>
          <div class="card p-4">
            <div class="text-sm text-ink-2">Laba kotor</div>
            <div class="text-2xl font-bold" :class="(report.gross_profit ?? 0) < 0 && 'text-danger'" data-testid="gross-profit">{{ (report.gross_profit ?? 0) < 0 ? '-' : '' }}{{ formatRp(Math.abs(report.gross_profit ?? 0)) }}</div>
            <div class="text-xs text-ink-2">Margin {{ pct(margin) }}</div>
          </div>
        </div>
        <p v-if="report.uncosted_products?.length" class="rounded-xl bg-gold-100 text-gold-ink p-3 text-sm flex gap-2" data-testid="uncosted">
          <AlertTriangle class="h-4 w-4 shrink-0 mt-0.5" />
          <span>{{ report.uncosted_qty }} porsi terjual belum punya HPP ({{ report.uncosted_products.slice(0, 5).join(', ') }}{{ report.uncosted_products.length > 5 ? `, +${report.uncosted_products.length - 5} lainnya` : '' }}), laba kotor jadi lebih tinggi dari sebenarnya.
            <NuxtLink to="/kelola/resep" class="underline font-semibold">Atur di Resep & HPP</NuxtLink></span>
        </p>

        <SectionCard :title="chartTitle">
          <template #actions>
            <div class="flex gap-1">
              <template v-if="multiDay">
                <button class="chip h-8" :class="chartMode === 'day' && 'chip-on'" @click="chartMode = 'day'">Per hari</button>
                <button class="chip h-8" :class="chartMode === 'hour' && 'chip-on'" @click="chartMode = 'hour'">Per jam</button>
              </template>
              <button class="btn-ghost h-8 px-2" :aria-pressed="showTable" :aria-label="showTable ? 'Tampilkan grafik' : 'Tampilkan tabel'" @click="showTable = !showTable">
                <BarChart3 v-if="showTable" class="h-4 w-4" /><Table2 v-else class="h-4 w-4" />
              </button>
            </div>
          </template>
          <BarChart v-if="!showTable" :items="chart" :format="formatRp" :every="every" :label="`${chartTitle}, ${subtitle}`" />
          <div v-else class="max-h-80 overflow-y-auto">
            <table class="w-full text-sm tabular-nums">
              <thead class="text-ink-2 text-left"><tr><th class="py-1 font-medium">{{ chartMode === 'day' && multiDay ? 'Tanggal' : 'Jam' }}</th><th class="py-1 font-medium text-right">Transaksi</th><th class="py-1 font-medium text-right">Penjualan</th></tr></thead>
              <tbody class="divide-y divide-line/40">
                <tr v-for="c in chart" :key="c.label"><td class="py-1">{{ c.label }}</td><td class="py-1 text-right">{{ c.sub?.replace(' transaksi', '') }}</td><td class="py-1 text-right">{{ formatRp(c.value) }}</td></tr>
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard v-if="!branch && (report.branches?.length ?? 0) > 1" title="Per cabang">
          <HBarList :items="report.branches!.map((b) => ({ name: b.name, value: b.total, sub: `${b.count}× · laba ${formatRp(b.gross_profit ?? 0)}` }))" :format="formatRp" />
        </SectionCard>

        <div class="grid lg:grid-cols-2 gap-4">
          <SectionCard title="Metode pembayaran"><HBarList :items="report.payments.map((p) => ({ name: METHOD_LABEL[p.method] ?? p.method, value: p.total, sub: `${p.count}×` }))" :format="formatRp" /></SectionCard>
          <SectionCard title="Channel"><HBarList :items="report.channels.map((c) => ({ name: c.name, value: c.total, sub: `${c.count}×` }))" :format="formatRp" /></SectionCard>
          <SectionCard title="Kategori"><HBarList :items="report.categories.map((c) => ({ name: c.name, value: c.total, sub: `${c.count} porsi` }))" :format="formatRp" /></SectionCard>
          <SectionCard title="Kasir"><HBarList :items="report.cashiers.map((c) => ({ name: c.name, value: c.total, sub: `${c.count}×` }))" :format="formatRp" /></SectionCard>
        </div>

        <div class="grid lg:grid-cols-[1fr_360px] gap-4 items-start">
          <SectionCard title="Menu terjual">
            <template #actions>
              <div class="flex gap-1">
                <button class="chip h-8" :class="!showProfit && 'chip-on'" :aria-pressed="!showProfit" @click="showProfit = false">Penjualan</button>
                <button class="chip h-8" :class="showProfit && 'chip-on'" :aria-pressed="showProfit" @click="showProfit = true">Laba</button>
              </div>
            </template>
            <p v-if="!report.products.length" class="text-sm text-ink-3">Belum ada data</p>
            <ol v-else class="divide-y divide-line/40 max-h-[28rem] overflow-y-auto" data-testid="product-list">
              <li v-for="(p, i) in report.products" :key="p.name" class="flex items-center gap-3 py-2 text-sm tabular-nums">
                <span class="w-7 text-ink-3">{{ i + 1 }}.</span>
                <span class="flex-1 min-w-0 truncate font-medium">{{ p.name }}</span>
                <span class="text-ink-2">{{ p.qty }}×</span>
                <template v-if="showProfit">
                  <span class="w-36 text-right text-ink-2">{{ p.has_cost ? `HPP ${formatRp(p.cost ?? 0)}` : 'tanpa HPP' }}<span v-if="p.has_cost && p.uncosted_qty" class="block text-[11px] text-gold-ink">{{ p.uncosted_qty }} porsi tanpa HPP</span></span>
                  <span class="w-28 text-right font-semibold" :class="(p.profit ?? 0) < 0 && 'text-danger'">{{ p.has_cost ? ((p.profit ?? 0) < 0 ? '-' : '') + formatRp(Math.abs(p.profit ?? 0)) : '—' }}</span>
                </template>
                <span v-else class="w-28 text-right font-semibold">{{ formatRp(p.total) }}</span>
              </li>
            </ol>
          </SectionCard>
          <SectionCard title="Rincian">
            <dl class="text-sm space-y-2 tabular-nums">
              <div class="flex justify-between"><dt>Penjualan kotor</dt><dd class="font-medium">{{ formatRp(report.gross_sales) }}</dd></div>
              <div class="flex justify-between"><dt>Diskon promo & voucher</dt><dd class="font-medium">-{{ formatRp(report.discounts) }}</dd></div>
              <div class="flex justify-between"><dt>Service charge</dt><dd class="font-medium">{{ formatRp(report.service_charge) }}</dd></div>
              <div class="flex justify-between"><dt>Pajak</dt><dd class="font-medium">{{ formatRp(report.tax) }}</dd></div>
              <div class="flex justify-between border-t border-line/50 pt-2 font-bold"><dt>Penjualan bersih</dt><dd>{{ formatRp(report.net_sales) }}</dd></div>
              <div class="flex justify-between"><dt>HPP</dt><dd class="font-medium">-{{ formatRp(report.cogs ?? 0) }}</dd></div>
              <div class="flex justify-between font-bold"><dt>Laba kotor <span class="font-normal text-ink-2">(sebelum pajak & service)</span></dt><dd>{{ formatRp(report.gross_profit ?? 0) }}</dd></div>
              <div class="flex justify-between"><dt>Item terjual</dt><dd class="font-medium">{{ report.item_count }}</dd></div>
              <div class="flex justify-between"><dt>Transaksi dibatalkan</dt><dd class="font-medium">{{ report.void_count }}<template v-if="report.void_total"> ({{ formatRp(report.void_total) }})</template></dd></div>
              <div class="flex justify-between"><dt>Dibuat saat offline</dt><dd class="font-medium">{{ report.offline_count }}</dd></div>
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  </div>
</template>
