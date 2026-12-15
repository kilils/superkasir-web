<script setup lang="ts">
import type { ReceiptDoc } from '#shared/receipt'
const props = defineProps<{ doc: ReceiptDoc; paperWidthMm: number; printable?: boolean }>()
// Lebar cetak efektif: 48 mm (kertas 58) / 72 mm (kertas 80).
const widthMm = computed(() => (props.paperWidthMm >= 80 ? 72 : 48))
</script>

<template>
  <div :class="{ 'print-area': printable }" class="receipt bg-white text-black mx-auto shadow-sm border border-line/50 rounded-sm px-[2mm] py-[3mm]"
    :style="{ width: `${widthMm + 4}mm`, fontSize: `${widthMm / doc.cols / 0.6}mm` }" role="document" aria-label="Struk">
    <div v-for="(l, i) in doc.lines" :key="i" class="whitespace-pre leading-[1.25] font-mono"
      :class="[l.bold && 'font-bold', l.align === 'center' && 'text-center']"
      :style="l.big ? { fontSize: '2em', lineHeight: '1.1' } : undefined">{{ l.text || ' ' }}</div>
  </div>
</template>

<style>
@media print {
  @page { margin: 0; }
  .receipt { box-shadow: none !important; border: 0 !important; border-radius: 0 !important; }
}
</style>
