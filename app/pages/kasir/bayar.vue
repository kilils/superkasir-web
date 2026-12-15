<script setup lang="ts">
import { ArrowLeft, Banknote, QrCode, Landmark, Wallet, X } from 'lucide-vue-next'
import { formatRp, formatNumber, formatPercent } from '#shared/money'
import { PAYMENT_METHODS, BANKS, EWALLETS, type PaymentMethod } from '~/utils/settings'
import type { PaymentInput } from '~/utils/orders'
import { cashSuggestions } from '~/utils/payment'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Pembayaran — SuperKasir' })

const cart = useCart()
const session = useSession()
const toast = useToast()
const actions = useOrderActions()
await usePosData()
if (cart.isEmpty) await navigateTo('/kasir', { replace: true })

const icons = { CASH: Banknote, QRIS: QrCode, TRANSFER: Landmark, EWALLET: Wallet }
const p = computed(() => cart.priced)
const r = computed(() => p.value.result)
const s = computed(() => session.settings)
const total = computed(() => r.value.total)

const payments = ref<PaymentInput[]>([])
const method = ref<PaymentMethod>('CASH')
const amount = ref(0)
const reference = ref('')
const busy = ref(false)
const showCustomer = ref(false)

const paid = computed(() => payments.value.reduce((a, x) => a + x.amount, 0))
const remaining = computed(() => Math.max(0, total.value - paid.value))
watch([method, remaining], () => { if (method.value !== 'CASH') amount.value = remaining.value }, { immediate: true })

const current = computed<PaymentInput | null>(() => amount.value > 0 ? { method: method.value, amount: amount.value, reference: reference.value.trim() } : null)
const all = computed(() => [...payments.value, ...(current.value ? [current.value] : [])])
const tendered = computed(() => all.value.reduce((a, x) => a + x.amount, 0))
const nonCash = computed(() => all.value.filter((x) => x.method !== 'CASH').reduce((a, x) => a + x.amount, 0))
const change = computed(() => Math.max(0, tendered.value - total.value))
const error = computed(() => {
  if (nonCash.value > total.value) return 'Pembayaran non-tunai melebihi total tagihan'
  if (PAYMENT_METHODS[method.value].needsReference && current.value && !reference.value.trim()) return 'Isi nama bank / e-wallet'
  return null
})
const canFinish = computed(() => tendered.value >= total.value && !error.value && !busy.value && total.value >= 0)
const refs = computed(() => (method.value === 'TRANSFER' ? BANKS : method.value === 'EWALLET' ? EWALLETS : null))

function pick(m: PaymentMethod) {
  method.value = m
  reference.value = ''
  amount.value = m === 'CASH' ? 0 : remaining.value
}
function split() {
  if (!current.value) return
  payments.value.push({ ...current.value, amount: Math.min(current.value.amount, remaining.value) })
  amount.value = 0
  reference.value = ''
}

async function finish() {
  if (s.value.requireCustomerInfo && !cart.hasCustomerInfo) { showCustomer.value = true; return }
  if (actions.needsShift.value) { toast.error('Buka shift terlebih dahulu'); return }
  const expected = total.value
  busy.value = true
  try {
    if (cart.priced.result.total !== expected) { toast.error(`Total berubah menjadi ${formatRp(cart.priced.result.total)}, periksa kembali`); return }
    const res = await actions.pay(all.value)
    await navigateTo(`/kasir/struk/${res.id}?baru=1`, { replace: true })
  } catch (e) {
    toast.error(errorMessage(e))
  } finally { busy.value = false }
}
function onCustomer(n: string, t: string, note: string) {
  cart.setCustomer(n, t, note)
  showCustomer.value = false
  finish()
}
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col">
    <header class="flex items-center gap-3 px-4 py-3 border-b border-line/60 bg-surface">
      <NuxtLink to="/kasir" class="btn-ghost h-10 w-10 px-0" aria-label="Kembali"><ArrowLeft class="h-5 w-5" /></NuxtLink>
      <div>
        <h1 class="text-lg font-bold leading-tight">Pembayaran</h1>
        <p class="text-xs text-ink-2">{{ cart.cart.orderNumber ?? 'Pesanan baru' }}<span v-if="cart.cart.tableNo || cart.cart.customerName"> · {{ [cart.cart.tableNo && `Meja ${cart.cart.tableNo}`, cart.cart.customerName].filter(Boolean).join(' • ') }}</span></p>
      </div>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden lg:grid lg:grid-cols-[1fr_1.25fr] gap-6 p-4 lg:p-6">
      <!-- Ringkasan -->
      <section class="lg:overflow-y-auto space-y-4 mb-4 lg:mb-0">
        <div class="rounded-2xl bg-maroon text-white p-5">
          <p class="text-white/80">Total Tagihan</p>
          <p class="text-4xl font-extrabold tracking-tight" data-testid="total">{{ formatRp(total) }}</p>
          <p v-if="r.totalDiscount" class="text-gold text-sm mt-1">Hemat {{ formatRp(r.totalDiscount) }}</p>
        </div>
        <div class="card p-4">
          <ul class="divide-y divide-line/50 text-sm">
            <li v-for="pl in p.lines" :key="pl.line.key" class="py-2 flex gap-3">
              <span class="font-semibold w-8">{{ pl.line.qty }}×</span>
              <div class="flex-1 min-w-0">
                <div class="font-medium">{{ pl.line.productName }}</div>
                <div v-if="pl.line.modifiers.length" class="text-xs text-ink-2">{{ pl.line.modifiers.map(m => m.optionName).join(', ') }}</div>
                <div v-if="pl.discount" class="text-xs text-success">{{ pl.promoName }} -{{ formatRp(pl.discount) }}</div>
              </div>
              <span>{{ formatRp(pl.gross) }}</span>
            </li>
          </ul>
          <dl class="text-sm space-y-1 border-t border-line/60 mt-2 pt-3">
            <div class="flex justify-between"><dt class="text-ink-2">Subtotal</dt><dd>{{ formatRp(r.subtotal) }}</dd></div>
            <div v-for="d in r.discounts" :key="d.refId + d.source" class="flex justify-between text-success"><dt>{{ d.name }}</dt><dd>-{{ formatRp(d.amount) }}</dd></div>
            <div v-if="r.serviceCharge" class="flex justify-between"><dt class="text-ink-2">Service {{ formatPercent(s.servicePercent) }}</dt><dd>{{ formatRp(r.serviceCharge) }}</dd></div>
            <div v-if="r.tax" class="flex justify-between"><dt class="text-ink-2">{{ s.taxName }} {{ formatPercent(s.taxPercent) }}</dt><dd>{{ formatRp(r.tax) }}</dd></div>
            <div class="flex justify-between font-bold text-base pt-1"><dt>Total</dt><dd>{{ formatRp(total) }}</dd></div>
          </dl>
        </div>
      </section>

      <!-- Input bayar -->
      <section class="lg:overflow-y-auto space-y-4 pb-6">
        <h2 class="font-semibold">Metode Pembayaran</h2>
        <div class="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Metode pembayaran">
          <button v-for="(m, key) in PAYMENT_METHODS" :key="key" type="button" role="radio" :aria-checked="method === key"
            class="rounded-2xl border min-h-20 flex flex-col items-center justify-center gap-1 text-sm font-medium transition"
            :class="method === key ? 'border-2 border-maroon bg-maroon-100 text-maroon' : 'border-line bg-surface text-ink-2 hover:bg-maroon-50'"
            @click="pick(key)">
            <component :is="icons[key]" class="h-6 w-6" />{{ m.label }}
          </button>
        </div>

        <div v-if="payments.length" class="rounded-2xl bg-surface-2 p-4">
          <h3 class="text-sm font-semibold mb-1">Pembayaran terpisah</h3>
          <div v-for="(x, i) in payments" :key="i" class="flex items-center gap-2 text-sm py-1">
            <span class="flex-1">{{ PAYMENT_METHODS[x.method].label }}<span v-if="x.reference"> ({{ x.reference }})</span></span>
            <b>{{ formatRp(x.amount) }}</b>
            <button class="h-8 w-8 grid place-items-center rounded-lg hover:bg-white" aria-label="Hapus pembayaran" @click="payments.splice(i, 1)"><X class="h-4 w-4" /></button>
          </div>
          <div class="flex justify-between font-bold border-t border-line/60 mt-1 pt-2"><span>Sisa tagihan</span><span>{{ formatRp(remaining) }}</span></div>
        </div>

        <div v-if="method === 'QRIS'" class="card p-4 text-center">
          <template v-if="s.qrisImageUrl">
            <img :src="s.qrisImageUrl" alt="QRIS toko" class="mx-auto max-h-80">
            <p class="text-sm mt-2">Minta pelanggan scan & bayar <b>{{ formatRp(amount) }}</b></p>
          </template>
          <p v-else class="text-sm text-ink-2">Gambar QRIS belum diatur. Unggah di Pengaturan › Pembayaran agar bisa ditampilkan ke pelanggan.</p>
        </div>

        <MoneyInput id="pay-amount" v-model="amount" :label="method === 'CASH' ? 'Uang diterima' : 'Nominal'" :placeholder="formatNumber(remaining)" />
        <div v-if="method === 'CASH'" class="flex flex-wrap gap-2">
          <button class="btn-outline h-10" @click="amount = remaining">Uang Pas</button>
          <button v-for="v in cashSuggestions(remaining)" :key="v" class="btn-outline h-10" @click="amount = v">{{ formatRp(v) }}</button>
        </div>
        <template v-if="refs">
          <div class="flex flex-wrap gap-2">
            <button v-for="x in refs" :key="x" class="chip" :class="{ 'chip-on': reference === x }" @click="reference = x">{{ x }}</button>
          </div>
          <div>
            <label class="label" for="pay-ref">{{ method === 'TRANSFER' ? 'Bank / no. referensi' : 'E-wallet / no. referensi' }}</label>
            <input id="pay-ref" v-model="reference" class="input" maxlength="60">
          </div>
        </template>
        <p v-if="error" class="text-danger text-sm" role="alert">{{ error }}</p>

        <div class="rounded-2xl bg-surface-2 p-4 space-y-1">
          <div class="flex justify-between"><span class="text-ink-2">Dibayar</span><span>{{ formatRp(tendered) }}</span></div>
          <div v-if="tendered < total" class="flex justify-between font-bold text-danger"><span>Kurang</span><span>{{ formatRp(total - tendered) }}</span></div>
          <div v-else class="flex justify-between font-bold text-success text-xl"><span>Kembalian</span><span data-testid="change">{{ formatRp(change) }}</span></div>
        </div>

        <div class="flex gap-2">
          <button class="btn-outline h-14 px-6" :disabled="!current || remaining <= 0 || (current?.amount ?? 0) >= remaining || !!error" @click="split">Split</button>
          <button class="btn-primary h-14 flex-1 text-lg" :disabled="!canFinish" @click="finish">{{ busy ? 'Memproses…' : 'Selesaikan Pembayaran' }}</button>
        </div>
      </section>
    </div>

    <CustomerDialog v-if="showCustomer" :name="cart.cart.customerName" :table="cart.cart.tableNo" :note="cart.cart.note"
      :required="s.requireCustomerInfo" confirm-text="Selesaikan Pembayaran" @close="showCustomer = false" @save="onCustomer" />
  </div>
</template>
