<script setup lang="ts">
import { CheckCircle2, Printer, Plus, ArrowLeft, Share2, Copy, Ban, MessageCircle } from 'lucide-vue-next'
import { formatRp } from '#shared/money'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Struk — SuperKasir' })

const route = useRoute()
const session = useSession()
const toast = useToast()
const isNew = computed(() => route.query.baru === '1')
const sync = useSync()
const detail = ref<OrderDetail | null>(null)
const local = ref(false)
const printed = ref(0)
try {
  const r = await loadOrderDetail(String(route.params.id))
  detail.value = r.detail
  local.value = r.local
} catch (e) { toast.error(errorMessage(e)) }
const unsynced = computed(() => sync.ops.some((o) => o.orderId === route.params.id))

const doc = computed(() => (detail.value ? receiptFor(detail.value, printed.value > 0 && !isNew.value) : null))
const fromHistory = computed(() => route.query.dari === 'riwayat')
const order = computed(() => detail.value?.order as (OrderDetail['order'] & { receipt_expires_at?: string | null; voided_by?: string | null; voided_at?: string | null }) | undefined)
const link = computed(() => (local.value ? null : receiptLink(order.value?.receipt_token, order.value?.receipt_expires_at)))
const storeName = computed(() => session.store?.name ?? '')
async function share() {
  if (!link.value || !order.value) return
  const r = await shareReceipt(link.value, storeName.value, order.value.number)
  if (r === 'copied') toast.success('Link struk disalin')
}
async function copy() {
  if (!link.value) return
  await navigator.clipboard.writeText(link.value).then(() => toast.success('Link struk disalin'), () => toast.error('Gagal menyalin'))
}
const voiding = ref(false)
const busy = ref(false)
async function doVoid(reason: string) {
  busy.value = true
  try {
    await rpc('void_order', { p_order: route.params.id, p_reason: reason })
    detail.value = (await loadOrderDetail(String(route.params.id))).detail
    toast.success('Transaksi dibatalkan. Stok & kuota voucher dikembalikan.')
    voiding.value = false
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

const { out, printer } = usePrint()
async function print() {
  const d = detail.value
  if (!d) return
  const first = printed.value === 0
  printed.value++
  await out({
    doc: receiptFor(d, !first || !isNew.value), withLogo: true, label: 'Struk',
    qrUrl: d.order.status === 'PAID' ? link.value : null,
    copies: isNew.value && first ? session.settings.receiptCopies : 1,
    openDrawer: isNew.value && first && d.payments.some((p) => p.method === 'CASH'),
    browser: () => nextTick(() => window.print()),
  })
}
onMounted(() => { if (isNew.value && session.settings.autoPrintReceipt && detail.value) setTimeout(print, 300) })
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8 lg:grid lg:grid-cols-[1fr_auto] gap-8 items-start">
      <section class="mb-6">
        <NuxtLink v-if="!isNew" :to="fromHistory ? '/riwayat' : '/kasir'" class="btn-ghost mb-4 -ml-2"><ArrowLeft class="h-4 w-4" /> Kembali</NuxtLink>
        <div v-if="isNew && detail" class="text-center lg:text-left">
          <CheckCircle2 class="h-16 w-16 text-success mx-auto lg:mx-0 mb-2" />
          <h1 class="text-2xl font-bold">Pembayaran Berhasil</h1>
          <p class="text-ink-2">{{ detail.order.number }}</p>
          <p v-if="unsynced" class="mt-2 inline-flex items-center gap-2 rounded-full bg-gold-100 text-gold-ink px-3 py-1 text-sm font-medium" role="status">
            Tersimpan di perangkat — dikirim ke server saat tersambung
          </p>
          <div class="grid grid-cols-2 gap-3 my-6 max-w-md mx-auto lg:mx-0">
            <div class="card p-4"><div class="text-sm text-ink-2">Total</div><div class="text-xl font-bold">{{ formatRp(detail.order.total) }}</div></div>
            <div class="card p-4 bg-success/5 border-success/30"><div class="text-sm text-ink-2">Kembalian</div><div class="text-xl font-bold text-success" data-testid="change">{{ formatRp(detail.order.change_amount) }}</div></div>
          </div>
        </div>
        <div v-else-if="detail" class="mb-4">
          <h1 class="text-2xl font-bold">{{ detail.order.number }}</h1>
          <p class="text-ink-2">{{ formatRp(detail.order.total) }} · {{ detail.order.cashier_name }}</p>
          <p v-if="detail.order.status === 'VOID'" class="mt-2 rounded-xl bg-danger/10 text-danger p-3 text-sm font-medium" role="status">
            Dibatalkan oleh {{ order?.voided_by ?? '-' }}: {{ detail.order.void_reason ?? '-' }}
          </p>
          <p v-else-if="detail.order.status === 'OPEN'" class="mt-2 rounded-xl bg-gold-100 text-gold-ink p-3 text-sm font-medium">Belum dibayar (open bill)</p>
        </div>
        <div class="flex flex-col sm:flex-row gap-2 max-w-md mx-auto lg:mx-0">
          <button class="btn-outline h-12 flex-1" :disabled="!doc" @click="print"><Printer class="h-5 w-5" /> {{ printed ? 'Cetak Ulang' : 'Cetak Struk' }}</button>
          <NuxtLink to="/kasir" class="btn-primary h-12 flex-1"><Plus class="h-5 w-5" /> Transaksi Baru</NuxtLink>
        </div>
        <PrinterChip class="mt-3 max-w-md mx-auto lg:mx-0" />
        <p v-if="!printer.direct" class="text-xs text-ink-3 mt-3 max-w-md mx-auto lg:mx-0">
          Struk dicetak lewat dialog cetak browser. Pilih printer struk {{ session.settings.paperWidthMm }} mm,
          atau sambungkan printer thermal langsung di <NuxtLink to="/printer" class="underline">Lainnya › Printer</NuxtLink>.
        </p>
        <div v-if="link && detail?.order.status === 'PAID'" class="card p-4 mt-4 max-w-md mx-auto lg:mx-0" data-testid="digital-receipt">
          <div class="font-semibold">Struk digital</div>
          <p class="text-sm text-ink-2 mb-3">Pelanggan bisa memindai QR di struk atau menerima link ini. Berlaku 7 hari.</p>
          <div class="flex flex-wrap gap-2">
            <button class="btn-outline h-10" @click="share"><Share2 class="h-4 w-4" /> Bagikan</button>
            <a class="btn-outline h-10" :href="whatsappLink(link, storeName)" target="_blank" rel="noopener"><MessageCircle class="h-4 w-4" /> WhatsApp</a>
            <button class="btn-ghost h-10" @click="copy"><Copy class="h-4 w-4" /> Salin link</button>
          </div>
        </div>
        <button v-if="!isNew && detail?.order.status === 'PAID' && session.can('ADMIN') && !local" class="btn-ghost text-danger mt-4 -ml-2" @click="voiding = true">
          <Ban class="h-4 w-4" /> Batalkan Transaksi
        </button>
      </section>
      <ReceiptView v-if="doc" :doc="doc" :paper-width-mm="session.settings.paperWidthMm" printable :logo="session.settings.logoUrl"
        :qr-url="detail?.order.status === 'PAID' ? link : null" />
    </div>
    <ConfirmDialog v-if="voiding" title="Batalkan transaksi?" danger confirm-text="Batalkan Transaksi" reason-label="Alasan pembatalan" :busy="busy"
      message="Stok dan kuota voucher dikembalikan. Transaksi tetap tercatat sebagai batal." @confirm="doVoid" @close="voiding = false" />
  </div>
</template>
