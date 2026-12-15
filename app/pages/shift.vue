<script setup lang="ts">
import { formatRp } from '#shared/money'
import { buildShiftReport } from '#shared/receipt'
import { receiptDateTime } from '#shared/receipt'
import type { ShiftSummary } from '~/stores/shift'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Shift — SuperKasir' })

const shift = useShift()
const session = useSession()
const toast = useToast()
const METHOD: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', TRANSFER: 'Transfer Bank', EWALLET: 'E-Wallet' }

const summary = ref<ShiftSummary | null>(null)
const closed = ref<ShiftSummary | null>(null)
const counted = ref(0)
const note = ref('')
const confirmClose = ref(false)
const showOpen = ref(false)
const busy = ref(false)

const sync = useSync()
const offline = ref(false)
async function refresh() {
  offline.value = false
  try {
    await shift.load()
    summary.value = shift.current ? await shift.summary() : null
  } catch (e) {
    if (isNetworkError(e) || (shift.current && sync.ops.some((o) => o.kind === 'open_shift'))) offline.value = true
    else toast.error(errorMessage(e))
  }
}
await refresh()

const diff = computed(() => (summary.value ? counted.value - summary.value.expected_cash : 0))
const report = computed(() => {
  const s = closed.value
  if (!s) return null
  return buildShiftReport({
    storeName: session.store?.name ?? '', branchName: session.multiBranch ? session.branchName : '', openedAt: s.shift.opened_at, openedBy: s.shift.staff_name,
    closedAt: s.shift.closed_at, closedBy: s.shift.closed_by, orderCount: s.order_count, discounts: s.discounts,
    sales: s.sales, payments: s.payments, openingCash: s.shift.opening_cash, expectedCash: s.expected_cash,
    closingCash: s.shift.closing_cash == null ? null : Number(s.shift.closing_cash), note: s.shift.note, paperWidthMm: session.settings.paperWidthMm,
  }, session.timezone)
})

const { out } = usePrint()
function printAgain() { if (report.value) void out({ doc: report.value, label: 'Laporan shift', browser: () => window.print() }) }

async function close() {
  busy.value = true
  try {
    closed.value = await shift.close(counted.value, note.value)
    confirmClose.value = false
    summary.value = null
    toast.success('Shift ditutup')
    nextTick(printAgain)
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8">
      <h1 class="text-2xl font-bold mb-1">Shift</h1>
      <p class="text-ink-2 mb-6">Shift dicatat per perangkat (laci kasir).</p>

      <div v-if="closed && report" class="lg:grid lg:grid-cols-[1fr_auto] gap-8 items-start">
        <div class="card p-6 mb-6">
          <h2 class="text-xl font-bold text-success mb-2">Shift ditutup</h2>
          <p class="text-ink-2 mb-4">Laporan tutup shift siap dicetak.</p>
          <div class="flex gap-2">
            <button class="btn-outline" @click="printAgain">Cetak Ulang</button>
            <button class="btn-primary" @click="closed = null; showOpen = true">Buka Shift Baru</button>
          </div>
        </div>
        <ReceiptView :doc="report" :paper-width-mm="session.settings.paperWidthMm" printable />
      </div>

      <div v-else-if="offline && shift.current" class="card p-6 max-w-lg space-y-2" role="status">
        <p class="text-lg font-semibold">Shift aktif sejak {{ receiptDateTime(shift.current.opened_at, session.timezone) }}</p>
        <p class="text-ink-2">Modal awal {{ formatRp(shift.current.opening_cash) }} · {{ shift.current.staff_name }}</p>
        <p class="rounded-xl bg-gold-100 text-gold-ink text-sm p-3">
          Sedang offline. Ringkasan dan tutup shift perlu internet<template v-if="sync.count">; {{ sync.count }} transaksi menunggu dikirim</template>.
          Transaksi tetap bisa dilakukan seperti biasa.
        </p>
        <button class="btn-outline" @click="refresh">Coba lagi</button>
      </div>

      <div v-else-if="!summary" class="card p-8 text-center max-w-md">
        <p class="text-lg font-semibold mb-2">Shift belum dibuka</p>
        <p class="text-ink-2 mb-6">Buka shift dengan modal awal sebelum mulai transaksi.</p>
        <button class="btn-primary w-full" @click="showOpen = true">Buka Shift</button>
      </div>

      <div v-else class="grid lg:grid-cols-2 gap-6">
        <section class="card p-5 space-y-4">
          <div class="flex justify-between text-sm">
            <span class="text-ink-2">Dibuka</span><span class="font-medium">{{ receiptDateTime(summary.shift.opened_at, session.timezone) }} · {{ summary.shift.staff_name }}</span>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div class="rounded-xl bg-maroon-50 p-4"><div class="text-sm text-ink-2">Transaksi</div><div class="text-2xl font-bold">{{ summary.order_count }}</div></div>
            <div class="rounded-xl bg-maroon-50 p-4"><div class="text-sm text-ink-2">Penjualan</div><div class="text-2xl font-bold">{{ formatRp(summary.sales) }}</div></div>
          </div>
          <dl class="text-sm divide-y divide-line/50">
            <div v-for="p in summary.payments" :key="p.method" class="flex justify-between py-2"><dt>{{ METHOD[p.method] }} ({{ p.count }})</dt><dd class="font-medium">{{ formatRp(p.total) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="text-ink-2">Total diskon</dt><dd>{{ formatRp(summary.discounts) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="text-ink-2">Modal awal</dt><dd>{{ formatRp(summary.shift.opening_cash) }}</dd></div>
            <div class="flex justify-between py-2 font-bold"><dt>Kas seharusnya</dt><dd data-testid="expected-cash">{{ formatRp(summary.expected_cash) }}</dd></div>
          </dl>
        </section>
        <section class="card p-5 space-y-4">
          <h2 class="font-bold text-lg">Tutup Shift</h2>
          <div v-if="summary.open_orders" class="rounded-xl bg-gold-100 text-gold-ink text-sm p-3">Masih ada {{ summary.open_orders }} pesanan belum dibayar di shift ini.</div>
          <MoneyInput id="counted" v-model="counted" label="Uang tunai dihitung" placeholder="0" />
          <div class="flex justify-between font-semibold" :class="diff === 0 ? 'text-success' : 'text-danger'">
            <span>Selisih</span><span>{{ diff > 0 ? '+' : '' }}{{ formatRp(diff) }}</span>
          </div>
          <div><label class="label" for="shift-note">Catatan (opsional)</label><input id="shift-note" v-model="note" class="input" maxlength="300"></div>
          <button class="btn-primary w-full h-12" @click="confirmClose = true">Tutup Shift & Cetak Laporan</button>
        </section>
      </div>
    </div>

    <UiModal v-if="confirmClose" title="Tutup Shift?" @close="confirmClose = false">
      <p class="text-ink-2">Uang tunai dihitung <b>{{ formatRp(counted) }}</b>, selisih <b>{{ diff > 0 ? '+' : '' }}{{ formatRp(diff) }}</b>. Shift yang sudah ditutup tidak bisa dibuka lagi.</p>
      <template #footer>
        <button class="btn-outline" @click="confirmClose = false">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="close">Tutup Shift</button>
      </template>
    </UiModal>
    <OpenShiftDialog v-if="showOpen" @close="showOpen = false" @opened="showOpen = false; refresh()" />
  </div>
</template>
