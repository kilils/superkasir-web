<script setup lang="ts">
import { renderSVG } from 'uqr'
import type { ReceiptDoc } from '#shared/receipt'
const props = defineProps<{ doc: ReceiptDoc; paperWidthMm: number; printable?: boolean; logo?: string | null; qrUrl?: string | null }>()
// Lebar cetak efektif: 48 mm (kertas 58) / 72 mm (kertas 80).
const widthMm = computed(() => (props.paperWidthMm >= 80 ? 72 : 48))
const qrSvg = computed(() => (props.qrUrl ? renderSVG(props.qrUrl, { border: 1, ecc: 'M' }) : ''))
</script>

<template>
  <div :class="{ 'print-area': printable }" class="receipt bg-white text-black mx-auto shadow-sm border border-line/50 rounded-sm px-[2mm] py-[3mm]"
    :style="{ width: `${widthMm + 4}mm`, fontSize: `${widthMm / doc.cols / 0.6}mm` }" role="document" aria-label="Struk">
    <img v-if="logo" :src="logo" alt="" class="block mx-auto mb-[2mm] max-h-[22mm] max-w-[60%] object-contain grayscale">
    <div v-for="(l, i) in doc.lines" :key="i" class="whitespace-pre leading-[1.25] font-mono"
      :class="[l.bold && 'font-bold', l.align === 'center' && 'text-center']"
      :style="l.big ? { fontSize: '2em', lineHeight: '1.1' } : undefined">{{ l.text || ' ' }}</div>
    <div v-if="qrSvg" class="mt-[2mm] text-center font-mono" data-testid="receipt-qr">
      <!-- eslint-disable-next-line vue/no-v-html -- SVG dibuat sendiri dari URL struk -->
      <div class="mx-auto w-[26mm] [&>svg]:w-full [&>svg]:h-auto" v-html="qrSvg" />
      <div>Pindai untuk struk digital</div>
    </div>
  </div>
</template>

<style>
@media print {
  @page { margin: 0; }
  .receipt { box-shadow: none !important; border: 0 !important; border-radius: 0 !important; }
}
</style>
