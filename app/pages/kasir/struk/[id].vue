<script setup lang="ts">
import { CheckCircle2, Printer, Plus, ArrowLeft } from 'lucide-vue-next'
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

function print() {
  printed.value++
  nextTick(() => window.print())
}
onMounted(() => { if (isNew.value && session.settings.autoPrintReceipt && detail.value) setTimeout(print, 300) })
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8 lg:grid lg:grid-cols-[1fr_auto] gap-8 items-start">
      <section class="mb-6">
        <NuxtLink v-if="!isNew" to="/kasir" class="btn-ghost mb-4 -ml-2"><ArrowLeft class="h-4 w-4" /> Kembali</NuxtLink>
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
        <div v-else-if="detail"><h1 class="text-2xl font-bold">{{ detail.order.number }}</h1></div>
        <div class="flex flex-col sm:flex-row gap-2 max-w-md mx-auto lg:mx-0">
          <button class="btn-outline h-12 flex-1" :disabled="!doc" @click="print"><Printer class="h-5 w-5" /> {{ printed ? 'Cetak Ulang' : 'Cetak Struk' }}</button>
          <NuxtLink to="/kasir" class="btn-primary h-12 flex-1"><Plus class="h-5 w-5" /> Transaksi Baru</NuxtLink>
        </div>
        <p class="text-xs text-ink-3 mt-3 max-w-md mx-auto lg:mx-0">Struk dicetak lewat dialog cetak browser. Pilih printer struk {{ session.settings.paperWidthMm }} mm.</p>
      </section>
      <ReceiptView v-if="doc" :doc="doc" :paper-width-mm="session.settings.paperWidthMm" printable />
    </div>
  </div>
</template>
