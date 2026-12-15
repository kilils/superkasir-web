<script setup lang="ts">
import { Trash2, ChefHat, Save, Ticket, User, X } from 'lucide-vue-next'
import { formatRp, formatPercent } from '#shared/money'
import { pendingKitchenLines, type CartLine } from '#shared/cart'

const emit = defineEmits<{ edit: [line: CartLine]; done: [] }>()
const cart = useCart()
const catalog = useCatalog()
const session = useSession()
const toast = useToast()
const actions = useOrderActions()

const showCustomer = ref(false)
const showVoucher = ref(false)
const showShift = ref(false)
const busy = ref(false)
let afterCustomer: null | (() => void) = null
let afterShift: null | (() => void) = null

const p = computed(() => cart.priced)
const r = computed(() => p.value.result)
const s = computed(() => session.settings)
const pending = computed(() => pendingKitchenLines(cart.cart.lines).length > 0)
const customerLabel = computed(() =>
  [cart.cart.tableNo && `Meja ${cart.cart.tableNo}`, cart.cart.customerName].filter(Boolean).join(' • '))

/** Pastikan shift & nama/meja terisi sebelum aksi (sama dengan Android). */
function guarded(fn: () => void) {
  if (actions.needsShift.value) { afterShift = () => guarded(fn); showShift.value = true; return }
  if (s.value.requireCustomerInfo && !cart.hasCustomerInfo) { afterCustomer = fn; showCustomer.value = true; return }
  fn()
}

async function run(action: () => Promise<string>) {
  busy.value = true
  try {
    toast.success(await action())
    emit('done')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

const save = () => guarded(() => run(actions.saveOrder))
const send = () => guarded(() => run(actions.sendToKitchen))
const pay = () => guarded(() => navigateTo('/kasir/bayar'))

function onCustomer(n: string, t: string, note: string) {
  cart.setCustomer(n, t, note)
  showCustomer.value = false
  const next = afterCustomer; afterCustomer = null
  next?.()
}
function onShiftOpened() {
  showShift.value = false
  const next = afterShift; afterShift = null
  next?.()
}
function clearCart() {
  if (cart.cart.orderId) { cart.clear(); return }
  if (confirm('Kosongkan keranjang?')) cart.clear()
}
</script>

<template>
  <div class="flex flex-col h-full min-h-0 bg-surface">
    <header class="px-4 pt-4 pb-3 border-b border-line/60">
      <div class="flex items-center gap-2">
        <div class="flex-1 min-w-0">
          <h2 class="font-bold text-lg leading-tight">{{ cart.cart.orderNumber ? 'Open Bill' : 'Pesanan Baru' }}</h2>
          <p class="text-xs text-ink-2 truncate">{{ cart.cart.orderNumber ?? `${cart.itemCount} item` }}</p>
        </div>
        <button v-if="!cart.isEmpty || cart.cart.orderId" class="btn-ghost h-9 px-2 text-sm" aria-label="Kosongkan keranjang" @click="clearCart">
          <Trash2 class="h-4 w-4" /> {{ cart.cart.orderId ? 'Tutup' : 'Kosongkan' }}
        </button>
      </div>
      <div class="flex flex-wrap gap-1.5 mt-3" role="radiogroup" aria-label="Channel">
        <button v-for="c in catalog.activeChannels" :key="c.id" class="chip h-8 text-xs" :class="{ 'chip-on': cart.cart.channelId === c.id }"
          role="radio" :aria-checked="cart.cart.channelId === c.id" @click="cart.setChannel(c.id)">
          {{ c.name }}<span v-if="c.markup_percent > 0" class="opacity-75">+{{ formatPercent(c.markup_percent) }}</span>
        </button>
      </div>
      <button class="mt-2 w-full flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition"
        :class="customerLabel ? 'border-line bg-maroon-50' : s.requireCustomerInfo ? 'border-maroon border-dashed text-maroon' : 'border-line border-dashed text-ink-2'"
        @click="showCustomer = true">
        <User class="h-4 w-4 shrink-0" />
        <span class="flex-1 truncate font-medium">{{ customerLabel || 'Nama pemesan / No. meja' }}</span>
        <span v-if="!customerLabel && s.requireCustomerInfo" class="text-[10px] font-bold uppercase">Wajib</span>
      </button>
    </header>

    <div class="flex-1 overflow-y-auto px-2 py-2">
      <p v-if="cart.isEmpty" class="text-center text-ink-3 py-12 px-6">Keranjang kosong.<br>Ketuk menu untuk menambahkan.</p>
      <ul v-else class="divide-y divide-line/50">
        <li v-for="pl in p.lines" :key="pl.line.key" class="flex gap-2 px-2 py-2.5">
          <button class="flex-1 min-w-0 text-left" @click="emit('edit', pl.line)">
            <div class="font-semibold leading-snug">{{ pl.line.productName }}</div>
            <div v-if="pl.line.modifiers.length" class="text-xs text-ink-2">{{ pl.line.modifiers.map(m => m.optionName).join(', ') }}</div>
            <div v-if="pl.line.note" class="text-xs italic text-ink-2">“{{ pl.line.note }}”</div>
            <div v-if="pl.discount" class="text-xs text-success font-medium">{{ pl.promoName ?? 'Promo' }} -{{ formatRp(pl.discount) }}</div>
            <div v-if="pl.line.sentQty > 0" class="text-[10px] font-bold text-gold-ink uppercase mt-0.5">
              {{ pl.line.sentQty >= pl.line.qty ? 'Sudah ke dapur' : `${pl.line.qty - pl.line.sentQty} belum ke dapur` }}
            </div>
          </button>
          <div class="flex flex-col items-end gap-1">
            <span class="font-semibold text-sm">{{ formatRp(pl.gross) }}</span>
            <div class="flex items-center gap-1">
              <button class="h-8 w-8 rounded-lg border border-line hover:bg-maroon-50" :aria-label="`Kurangi ${pl.line.productName}`" @click="cart.changeQty(pl.line.key, -1)">−</button>
              <span class="w-7 text-center font-bold">{{ pl.line.qty }}</span>
              <button class="h-8 w-8 rounded-lg border border-line hover:bg-maroon-50" :aria-label="`Tambah ${pl.line.productName}`" @click="cart.changeQty(pl.line.key, 1)">+</button>
            </div>
          </div>
        </li>
      </ul>
      <ul v-if="r.hints.length" class="mx-2 mt-2 space-y-1">
        <li v-for="h in r.hints" :key="h" class="rounded-lg bg-gold-100 text-gold-ink text-xs px-3 py-2">💡 {{ h }}</li>
      </ul>
    </div>

    <footer v-if="!cart.isEmpty" class="border-t border-line/60 px-4 pt-3 pb-4 space-y-2">
      <div class="flex items-center gap-2">
        <button v-if="!cart.voucher" class="chip h-8 text-xs" @click="showVoucher = true"><Ticket class="h-3.5 w-3.5" /> Pakai voucher</button>
        <span v-else class="chip h-8 text-xs bg-gold-100 border-gold">
          <Ticket class="h-3.5 w-3.5" /> {{ cart.voucher.code }}
          <button class="ml-1" aria-label="Hapus voucher" @click="cart.setVoucher(null)"><X class="h-3.5 w-3.5" /></button>
        </span>
      </div>
      <p v-if="r.voucherMessage" class="text-xs" :class="r.voucherApplied ? 'text-gold-ink' : 'text-danger'">{{ r.voucherMessage }}</p>
      <dl class="text-sm space-y-0.5">
        <div class="flex justify-between"><dt class="text-ink-2">Subtotal</dt><dd>{{ formatRp(r.subtotal) }}</dd></div>
        <div v-if="r.promoDiscount" class="flex justify-between text-success"><dt>Diskon promo</dt><dd>-{{ formatRp(r.promoDiscount) }}</dd></div>
        <div v-if="r.voucherDiscount" class="flex justify-between text-success"><dt>Voucher</dt><dd>-{{ formatRp(r.voucherDiscount) }}</dd></div>
        <div v-if="r.serviceCharge" class="flex justify-between"><dt class="text-ink-2">Service {{ formatPercent(s.servicePercent) }}</dt><dd>{{ formatRp(r.serviceCharge) }}</dd></div>
        <div v-if="r.tax" class="flex justify-between"><dt class="text-ink-2">{{ s.taxName }} {{ formatPercent(s.taxPercent) }}</dt><dd>{{ formatRp(r.tax) }}</dd></div>
      </dl>
      <div class="grid grid-cols-2 gap-2 pt-1">
        <button class="btn-outline" :disabled="busy" @click="save"><Save class="h-4 w-4" /> Simpan</button>
        <button v-if="s.kitchenDisplayEnabled" class="btn-outline" :disabled="busy || !pending" @click="send"><ChefHat class="h-4 w-4" /> Kirim ke dapur</button>
        <button class="btn-primary h-13 text-base col-span-2" :disabled="busy" @click="pay">Bayar {{ formatRp(r.total) }}</button>
      </div>
    </footer>

    <CustomerDialog v-if="showCustomer" :name="cart.cart.customerName" :table="cart.cart.tableNo" :note="cart.cart.note"
      :required="s.requireCustomerInfo" :confirm-text="afterCustomer ? 'Lanjutkan' : 'Simpan'"
      @close="showCustomer = false; afterCustomer = null" @save="onCustomer" />
    <VoucherDialog v-if="showVoucher" @close="showVoucher = false" />
    <OpenShiftDialog v-if="showShift" @close="showShift = false; afterShift = null" @opened="onShiftOpened" />
  </div>
</template>
