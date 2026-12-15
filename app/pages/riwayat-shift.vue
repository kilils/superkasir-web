<script setup lang="ts">
import { Clock, Printer } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { buildShiftReport } from '#shared/receipt'
import { fmtDay, fmtTime } from '~/utils/dates'
import type { ShiftSummary } from '~/stores/shift'

definePageMeta({ minRole: 'ADMIN' })
useHead({ title: 'Riwayat Shift — SuperKasir' })

interface ShiftRow {
  id: string; opened_at: string; closed_at: string | null; staff_name: string; closed_by: string | null; opening_cash: number; note: string
  device_name: string | null; device_code: string | null; order_count: number; sales: number; void_count: number; cash_sales: number
  expected_cash: number; closing_cash: number | null; diff: number | null; branch_id: string; branch_name: string
}

const session = useSession()
const toast = useToast()
const tz = session.timezone
const range = ref<[string, string]>(['', ''])
const branch = ref<string | null>(null)
const rows = ref<ShiftRow[]>([])
const loading = ref(false)
async function load() {
  if (!range.value[0]) return
  loading.value = true
  try { rows.value = await rpc<ShiftRow[]>('shift_history', { p_from: range.value[0], p_to: range.value[1], p_branch: branch.value }) } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
}
watch([range, branch], load, { immediate: true })
const showBranch = computed(() => session.multiBranch && !branch.value)

const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
const closed = computed(() => rows.value.filter((r) => r.closed_at))
const stats = computed(() => ({
  count: rows.value.length,
  sales: rows.value.reduce((a, r) => a + Number(r.sales), 0),
  short: closed.value.filter((r) => Number(r.diff) < 0).length,
  shortTotal: closed.value.reduce((a, r) => a + Math.min(0, Number(r.diff)), 0),
  open: rows.value.length - closed.value.length,
}))
const diffClass = (d: number | null) => (d == null ? 'text-ink-2' : d < 0 ? 'text-danger' : d > 0 ? 'text-gold-ink' : 'text-success')
const diffText = (d: number | null) => (d == null ? '—' : d === 0 ? 'Pas' : (d > 0 ? '+' : '') + formatRp(d))

// Detail & cetak ulang laporan shift
const detail = ref<{ row: ShiftRow; summary: ShiftSummary } | null>(null)
async function open(r: ShiftRow) {
  try { detail.value = { row: r, summary: await rpc<ShiftSummary>('shift_summary', { p_shift: r.id }) } } catch (e) { toast.error(errorMessage(e)) }
}
const report = computed(() => {
  const s = detail.value?.summary
  if (!s) return null
  return buildShiftReport({
    storeName: session.store?.name ?? '', branchName: session.multiBranch ? (detail.value?.row.branch_name ?? '') : '', openedAt: s.shift.opened_at, openedBy: s.shift.staff_name, closedAt: s.shift.closed_at,
    closedBy: s.shift.closed_by, orderCount: s.order_count, discounts: s.discounts, sales: s.sales, payments: s.payments,
    openingCash: Number(s.shift.opening_cash), expectedCash: Number(s.expected_cash),
    closingCash: s.shift.closing_cash == null ? null : Number(s.shift.closing_cash), note: s.shift.note, paperWidthMm: session.settings.paperWidthMm,
  }, tz)
})
const { out } = usePrint()
function printReport() { if (report.value) void out({ doc: report.value, label: 'Laporan shift', browser: () => nextTick(() => window.print()) }) }
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-6xl mx-auto p-4 lg:p-8">
      <PageHeader title="Riwayat Shift" subtitle="Rekap kas per shift dan selisihnya" />
      <BranchPicker v-model="branch" class="mb-3" />
      <DateRangeBar v-model="range" initial="week" class="mb-4" />

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4" :class="loading && 'opacity-60'">
        <div class="card p-4"><div class="text-sm text-ink-2">Shift</div><div class="text-2xl font-bold" data-testid="shift-count">{{ stats.count }}</div>
          <div v-if="stats.open" class="text-xs text-ink-2">{{ stats.open }} masih berjalan</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Penjualan</div><div class="text-2xl font-bold">{{ formatRp(stats.sales) }}</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Shift kurang kas</div><div class="text-2xl font-bold" :class="stats.short > 0 && 'text-danger'">{{ stats.short }}</div></div>
        <div class="card p-4"><div class="text-sm text-ink-2">Total kekurangan</div><div class="text-2xl font-bold" :class="stats.shortTotal < 0 && 'text-danger'">{{ formatRp(stats.shortTotal) }}</div></div>
      </div>

      <EmptyState v-if="!loading && !rows.length" :icon="Clock" title="Belum ada shift" text="Tidak ada shift yang dibuka pada rentang tanggal ini." />

      <!-- Layar lebar: tabel -->
      <div v-if="rows.length" class="card overflow-x-auto hidden md:block">
        <table class="w-full text-sm" data-testid="shift-table">
          <thead class="text-left text-ink-2 border-b border-line">
            <tr>
              <th class="p-3 font-medium">Waktu</th><th class="p-3 font-medium">Perangkat</th><th class="p-3 font-medium">Kasir</th>
              <th class="p-3 font-medium text-right">Transaksi</th><th class="p-3 font-medium text-right">Penjualan</th>
              <th class="p-3 font-medium text-right">Kas seharusnya</th><th class="p-3 font-medium text-right">Kas dihitung</th>
              <th class="p-3 font-medium text-right">Selisih</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id" class="border-b border-line/50 last:border-0 hover:bg-maroon-50 cursor-pointer" tabindex="0"
              @click="open(r)" @keyup.enter="open(r)">
              <td class="p-3">
                <div class="font-medium">{{ fmtDay(day(r.opened_at)) }}</div>
                <div class="text-ink-2">{{ fmtTime(r.opened_at, tz) }}–{{ r.closed_at ? fmtTime(r.closed_at, tz) : 'berjalan' }}</div>
              </td>
              <td class="p-3">{{ r.device_name ?? '-' }} <span class="text-ink-2">{{ r.device_code }}</span>
                <div v-if="showBranch" class="text-xs text-ink-2">{{ r.branch_name }}</div></td>
              <td class="p-3">{{ r.staff_name }}<div v-if="r.closed_by && r.closed_by !== r.staff_name" class="text-xs text-ink-2">ditutup {{ r.closed_by }}</div></td>
              <td class="p-3 text-right tabular-nums">{{ r.order_count }}<span v-if="r.void_count" class="text-xs text-danger"> ({{ r.void_count }} batal)</span></td>
              <td class="p-3 text-right tabular-nums">{{ formatRp(r.sales) }}</td>
              <td class="p-3 text-right tabular-nums">{{ formatRp(r.expected_cash) }}</td>
              <td class="p-3 text-right tabular-nums">{{ r.closing_cash == null ? '—' : formatRp(r.closing_cash) }}</td>
              <td class="p-3 text-right tabular-nums font-semibold" :class="diffClass(r.diff)">
                <span v-if="!r.closed_at" class="inline-flex text-[11px] font-semibold rounded-full px-2 py-0.5 bg-success/10 text-success">Berjalan</span>
                <template v-else>{{ diffText(r.diff) }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- HP: kartu -->
      <div v-if="rows.length" class="space-y-2 md:hidden">
        <button v-for="r in rows" :key="r.id" class="card p-4 w-full text-left" @click="open(r)">
          <div class="flex items-start gap-2">
            <div class="flex-1 min-w-0">
              <div class="font-semibold">{{ fmtDay(day(r.opened_at)) }} · {{ fmtTime(r.opened_at, tz) }}–{{ r.closed_at ? fmtTime(r.closed_at, tz) : 'berjalan' }}</div>
              <div class="text-sm text-ink-2"><template v-if="showBranch">{{ r.branch_name }} · </template>{{ r.device_code }} · {{ r.staff_name }} · {{ r.order_count }} transaksi</div>
            </div>
            <div class="text-right">
              <div class="font-bold">{{ formatRp(r.sales) }}</div>
              <div class="text-sm font-semibold" :class="diffClass(r.diff)">{{ r.closed_at ? diffText(r.diff) : 'Berjalan' }}</div>
            </div>
          </div>
        </button>
      </div>
    </div>

    <UiModal v-if="detail" :title="`Shift ${detail.row.device_code ?? ''} · ${detail.row.staff_name}`" wide @close="detail = null">
      <div class="grid sm:grid-cols-[1fr_auto] gap-5 items-start">
        <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <template v-if="session.multiBranch"><dt class="text-ink-2">Cabang</dt><dd>{{ detail.row.branch_name }}</dd></template>
          <dt class="text-ink-2">Dibuka</dt><dd>{{ fmtTime(detail.row.opened_at, tz) }} · {{ detail.row.staff_name }}</dd>
          <dt class="text-ink-2">Ditutup</dt><dd>{{ detail.row.closed_at ? `${fmtTime(detail.row.closed_at, tz)} · ${detail.row.closed_by}` : 'Masih berjalan' }}</dd>
          <dt class="text-ink-2">Modal awal</dt><dd>{{ formatRp(detail.row.opening_cash) }}</dd>
          <dt class="text-ink-2">Penjualan tunai</dt><dd>{{ formatRp(detail.row.cash_sales) }}</dd>
          <dt class="text-ink-2">Kas seharusnya</dt><dd class="font-semibold">{{ formatRp(detail.row.expected_cash) }}</dd>
          <dt class="text-ink-2">Kas dihitung</dt><dd>{{ detail.row.closing_cash == null ? '—' : formatRp(detail.row.closing_cash) }}</dd>
          <dt class="text-ink-2">Selisih</dt><dd class="font-bold" :class="diffClass(detail.row.diff)" data-testid="shift-diff">{{ diffText(detail.row.diff) }}</dd>
          <template v-if="detail.row.note"><dt class="text-ink-2">Catatan</dt><dd>{{ detail.row.note }}</dd></template>
        </dl>
        <ReceiptView v-if="report" :doc="report" :paper-width-mm="session.settings.paperWidthMm" printable class="hidden sm:block print:block" />
      </div>
      <template #footer>
        <PrinterChip class="mr-auto" />
        <button class="btn-outline" @click="detail = null">Tutup</button>
        <button class="btn-primary" :disabled="!report" @click="printReport"><Printer class="h-4 w-4" /> Cetak laporan</button>
      </template>
    </UiModal>
  </div>
</template>
