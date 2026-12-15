<script setup lang="ts">
import { Printer, Phone } from 'lucide-vue-next'
import { buildReceipt, type ReceiptItem, type ReceiptOrder } from '#shared/receipt'
import { formatRp } from '#shared/money'
import { fmtDateTime } from '~/utils/dates'

definePageMeta({ layout: 'plain', public: true })

interface Public {
  order: ReceiptOrder & { paid_amount: number; voucher_code: string | null; receipt_expires_at: string }
  items: ReceiptItem[]
  discounts: { source: string; name: string; amount: number }[]
  payments: { method: string; amount: number; reference: string }[]
  store: { name: string; address: string; phone: string; timezone: string; receiptHeader: string; receiptFooter: string
    logoUrl: string | null; servicePercent: number; taxName: string; taxPercent: number; branchName?: string }
}
const route = useRoute()
const { data, error } = await useFetch<Public>(`/api/r/${encodeURIComponent(String(route.params.token))}`, { server: false })
useHead(() => ({ title: data.value ? `Struk ${data.value.order.number} — ${data.value.store.name}` : 'Struk digital', meta: [{ name: 'robots', content: 'noindex' }] }))
const doc = computed(() => {
  const d = data.value
  if (!d) return null
  return buildReceipt(d.order, d.items, d.discounts, d.payments, { ...d.store, paperWidthMm: 58 }, { timeZone: d.store.timezone })
})
const printPage = () => window.print()
const wa = computed(() => {
  const p = (data.value?.store.phone ?? '').replace(/\D/g, '')
  return p.length >= 9 ? `https://wa.me/${p.startsWith('0') ? '62' + p.slice(1) : p}` : null
})
</script>

<template>
  <main class="max-w-md mx-auto p-4 py-8">
    <div v-if="error" class="card p-6 text-center" role="alert">
      <h1 class="text-xl font-bold mb-2">Struk tidak ditemukan</h1>
      <p class="text-ink-2">Link struk digital hanya berlaku 7 hari setelah pembayaran. Silakan hubungi toko bila butuh salinan struk.</p>
    </div>
    <p v-else-if="!data" class="text-center text-ink-3 py-10">Memuat struk…</p>
    <template v-else>
      <header class="text-center mb-4 print:hidden">
        <h1 class="text-xl font-bold">{{ data.store.name }}</h1>
        <p v-if="data.store.branchName" class="text-sm font-semibold text-maroon">Cabang {{ data.store.branchName }}</p>
        <p class="text-ink-2">{{ data.order.status === 'VOID' ? 'Transaksi ini telah dibatalkan' : `Terima kasih! Total ${formatRp(data.order.total)}` }}</p>
      </header>
      <div v-if="data.order.status === 'VOID'" class="rounded-xl bg-danger/10 text-danger p-3 text-sm font-medium mb-4 text-center print:hidden">DIBATALKAN</div>
      <div class="receipt-zoom"><ReceiptView v-if="doc" :doc="doc" :paper-width-mm="58" :logo="data.store.logoUrl" printable /></div>
      <div class="flex gap-2 mt-4 print:hidden">
        <button class="btn-outline flex-1" @click="printPage"><Printer class="h-4 w-4" /> Cetak / Simpan PDF</button>
        <a v-if="wa" :href="wa" target="_blank" rel="noopener" class="btn-outline flex-1"><Phone class="h-4 w-4" /> Hubungi toko</a>
      </div>
      <p class="text-xs text-ink-3 text-center mt-4 print:hidden">Struk digital berlaku sampai {{ fmtDateTime(data.order.receipt_expires_at, data.store.timezone) }}.</p>
    </template>
  </main>
</template>

<style>
@media screen { .receipt-zoom { zoom: 1.45; } }
</style>
