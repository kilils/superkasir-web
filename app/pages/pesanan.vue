<script setup lang="ts">
import { ClipboardList, MoreVertical, Printer, XCircle, CloudOff } from 'lucide-vue-next'
import { formatRp } from '#shared/money'
import { buildReceipt, type ReceiptDoc } from '#shared/receipt'
import { cartFromOpenOrder, type OpenOrder } from '~/utils/localOrder'
import { watchKitchen, type TicketStatus } from '~/stores/kitchen'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Pesanan Terbuka — SuperKasir' })

const open = useOpenOrders()
const cart = useCart()
const catalog = useCatalog()
const kitchen = useKitchen()
const session = useSession()
const sync = useSync()
const toast = useToast()
const actions = useOrderActions()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
let stopKitchen: (() => void) | undefined
onMounted(async () => {
  timer = setInterval(() => (now.value = Date.now()), 30_000)
  if (session.settings.kitchenDisplayEnabled) stopKitchen = watchKitchen()
  try { await Promise.all([open.load(), catalog.loaded ? null : catalog.load()]) } catch (e) { toast.error(errorMessage(e)) }
})
onBeforeUnmount(() => { clearInterval(timer); stopKitchen?.() })

const STATUS_LABEL: Record<string, [string, string]> = {
  NEW: ['Menunggu dapur', 'bg-maroon-100 text-maroon'], COOKING: ['Dimasak', 'bg-warning/15 text-warning'],
  READY: ['Siap diantar', 'bg-success/15 text-success'], SERVED: ['Sudah diantar', 'bg-surface-2 text-ink-2'],
}
const kitchenStatus = (o: OpenOrder): TicketStatus | undefined => kitchen.statusByOrder.get(o.id)
const minutes = (o: OpenOrder) => Math.max(0, Math.floor((now.value - Date.parse(o.created_at)) / 60_000))
const time = (iso: string) => new Intl.DateTimeFormat('id-ID', { timeZone: session.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const pendingIds = computed(() => new Set(sync.ops.map((o) => o.orderId)))

const menuFor = ref<string | null>(null)
const confirmReplace = ref<OpenOrder | null>(null)
const cancelling = ref<OpenOrder | null>(null)
const reason = ref('')
const busy = ref(false)
const billDoc = shallowRef<ReceiptDoc | null>(null)

async function resume(o: OpenOrder) {
  if (!catalog.loaded) await catalog.load()
  cart.load(cartFromOpenOrder(o, catalog.data))
  confirmReplace.value = null
  await navigateTo('/kasir')
}
function pick(o: OpenOrder) {
  if (!cart.isEmpty && cart.cart.orderId !== o.id) confirmReplace.value = o
  else void resume(o)
}

async function doCancel() {
  if (!cancelling.value || !reason.value.trim()) return
  busy.value = true
  try {
    toast.success(await actions.cancelOpen(cancelling.value, reason.value.trim()))
    cancelling.value = null
    reason.value = ''
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

/** Cetak tagihan (belum lunas) lewat dialog cetak browser. */
function printBill(o: OpenOrder) {
  menuFor.value = null
  const s = session.settings
  billDoc.value = buildReceipt(
    { number: o.number, status: 'OPEN', created_at: o.created_at, paid_at: null, cashier_name: o.cashier_name, channel_name: o.channel_name,
      table_no: o.table_no, customer_name: o.customer_name, subtotal: o.subtotal, service_charge: 0, tax: 0, total: o.total,
      change_amount: 0, void_reason: null },
    o.items, [], [],
    { name: session.store?.name ?? '', address: session.store?.address ?? '', phone: session.store?.phone ?? '', receiptHeader: s.receiptHeader,
      receiptFooter: s.receiptFooter, servicePercent: s.servicePercent, taxName: s.taxName, taxPercent: s.taxPercent, paperWidthMm: s.paperWidthMm },
    { timeZone: session.timezone },
  )
  void print.out({ doc: billDoc.value, withLogo: true, label: 'Tagihan', browser: () => nextTick(() => window.print()) })
}
const print = usePrint()
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="p-4 lg:p-8">
      <header class="mb-4">
        <h1 class="text-2xl font-bold">Pesanan Terbuka</h1>
        <p class="text-sm text-ink-2">{{ open.count }} belum dibayar<span v-if="open.fromCache"> · data terakhir (offline)</span></p>
      </header>

      <div v-if="open.loaded && !open.count" class="card p-10 text-center max-w-lg mx-auto mt-10">
        <ClipboardList class="h-12 w-12 mx-auto text-ink-3 mb-3" />
        <p class="font-semibold text-lg">Tidak ada pesanan terbuka</p>
        <p class="text-ink-2">Pesanan yang disimpan (open bill) dari layar kasir akan muncul di sini</p>
      </div>

      <ul class="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
        <li v-for="o in open.list" :key="o.id" class="relative">
          <button class="card w-full text-left p-4 hover:border-maroon/40 transition" :class="cart.cart.orderId === o.id ? 'ring-2 ring-maroon bg-maroon-50' : ''"
            :data-order="o.number" @click="pick(o)">
            <div class="pr-8">
              <div class="text-lg font-bold leading-tight">{{ o.table_no ? `Meja ${o.table_no}` : o.customer_name || o.number }}</div>
              <div v-if="o.table_no && o.customer_name" class="text-ink-2">{{ o.customer_name }}</div>
              <div class="text-xs text-ink-3">{{ o.number }}</div>
            </div>
            <div class="flex flex-wrap gap-1.5 mt-2 min-h-6">
              <span v-if="kitchenStatus(o)" class="rounded-full px-2.5 py-0.5 text-xs font-semibold" :class="STATUS_LABEL[kitchenStatus(o)!]?.[1]">
                Dapur: {{ STATUS_LABEL[kitchenStatus(o)!]?.[0] }}
              </span>
              <span v-if="pendingIds.has(o.id)" class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-ink text-white">
                <CloudOff class="h-3 w-3" /> Belum terkirim
              </span>
            </div>
            <div class="flex items-end gap-2 mt-3">
              <span class="flex-1 text-xs" :class="minutes(o) >= 30 ? 'text-warning font-semibold' : 'text-ink-3'">
                {{ o.channel_name }} • {{ time(o.created_at) }} • {{ minutes(o) }} mnt
              </span>
              <span class="font-bold text-lg">{{ formatRp(o.total) }}</span>
            </div>
          </button>
          <button class="absolute top-2 right-2 btn-ghost h-9 w-9 px-0" :aria-label="`Opsi ${o.number}`" @click.stop="menuFor = menuFor === o.id ? null : o.id">
            <MoreVertical class="h-5 w-5" />
          </button>
          <div v-if="menuFor === o.id" class="absolute top-11 right-2 z-10 card py-1 w-48 shadow-lg" role="menu">
            <button class="w-full flex items-center gap-2 px-4 py-2.5 hover:bg-maroon-50 text-left" role="menuitem" @click="printBill(o)"><Printer class="h-4 w-4" /> Cetak tagihan</button>
            <button class="w-full flex items-center gap-2 px-4 py-2.5 hover:bg-maroon-50 text-left text-danger" role="menuitem"
              @click="cancelling = o; menuFor = null"><XCircle class="h-4 w-4" /> Batalkan pesanan</button>
          </div>
        </li>
      </ul>
    </div>

    <UiModal v-if="confirmReplace" title="Ganti keranjang?" @close="confirmReplace = null">
      <p>Keranjang saat ini berisi item yang belum disimpan. Item tersebut akan dihapus jika Anda membuka pesanan {{ confirmReplace.number }}.</p>
      <template #footer>
        <button class="btn-outline" @click="confirmReplace = null">Batal</button>
        <button class="btn-danger" @click="resume(confirmReplace!)">Buka pesanan</button>
      </template>
    </UiModal>

    <UiModal v-if="cancelling" :title="`Batalkan ${cancelling.number}?`" @close="cancelling = null">
      <label class="block"><span class="label">Alasan</span>
        <input v-model="reason" class="input" maxlength="200" placeholder="mis. Pelanggan batal pesan" @keyup.enter="doCancel"></label>
      <p class="text-sm text-ink-2 mt-2">Dapur akan diberi tahu bahwa pesanan ini dibatalkan.</p>
      <template #footer>
        <button class="btn-outline" @click="cancelling = null">Kembali</button>
        <button class="btn-danger" :disabled="!reason.trim() || busy" @click="doCancel">Batalkan Pesanan</button>
      </template>
    </UiModal>

    <ReceiptView v-if="billDoc" :doc="billDoc" :paper-width-mm="session.settings.paperWidthMm" printable class="hidden print:block" />
  </div>
</template>
