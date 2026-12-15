<script setup lang="ts">
/** Grafik kolom satu seri (warna merek). Hover/fokus per batang; label hanya untuk nilai tertinggi. */
const props = withDefaults(defineProps<{
  items: { label: string; value: number; sub?: string }[]
  format: (n: number) => string
  axisFormat?: (n: number) => string
  /** Tampilkan label sumbu X tiap n batang. */
  every?: number
  height?: number
  label: string
}>(), { every: 1, height: 200, axisFormat: undefined })

const max = computed(() => Math.max(0, ...props.items.map((i) => i.value)))
/** Skala "bulat" untuk garis bantu. */
const ticks = computed(() => {
  if (max.value <= 0) return [0]
  const raw = max.value / 3
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = 0; v <= max.value + step * 0.001; v += step) out.push(v)
  if (out[out.length - 1]! < max.value) out.push(out[out.length - 1]! + step)
  return out
})
const top = computed(() => ticks.value[ticks.value.length - 1] || 1)
const peak = computed(() => (max.value > 0 ? props.items.findIndex((i) => i.value === max.value) : -1))
const active = ref<number | null>(null)
const compact = (n: number) => (props.axisFormat ? props.axisFormat(n) : new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
</script>

<template>
  <div class="relative select-none" role="group" :aria-label="label">
    <div class="flex">
      <!-- Sumbu Y -->
      <div class="relative w-12 shrink-0 text-[11px] text-ink-3 tabular-nums" :style="{ height: `${height}px` }" aria-hidden="true">
        <span v-for="t in ticks" :key="t" class="absolute right-2 translate-y-1/2 leading-none" :style="{ bottom: `${(t / top) * 100}%` }">{{ compact(t) }}</span>
      </div>
      <div class="relative flex-1 min-w-0">
        <div class="relative" :style="{ height: `${height}px` }">
          <div v-for="t in ticks" :key="t" class="absolute inset-x-0 border-t border-line/50" :style="{ bottom: `${(t / top) * 100}%` }" aria-hidden="true" />
          <div class="absolute inset-0 flex items-end">
            <button v-for="(it, i) in items" :key="i" type="button" class="group relative flex-1 h-full flex items-end justify-center outline-none"
              :aria-label="`${it.label}: ${format(it.value)}${it.sub ? `, ${it.sub}` : ''}`"
              @pointerenter="active = i" @pointerleave="active = null" @focus="active = i" @blur="active = null">
              <span class="block w-[70%] max-w-6 rounded-t-[4px] bg-maroon transition-[filter] group-hover:brightness-125 group-focus-visible:brightness-125"
                :style="{ height: it.value > 0 ? `max(2px, ${(it.value / top) * 100}%)` : '0' }" />
              <span v-if="i === peak && active === null" class="absolute text-[11px] font-semibold text-ink whitespace-nowrap"
                :style="{ bottom: `calc(${(it.value / top) * 100}% + 4px)` }" aria-hidden="true">{{ compact(it.value) }}</span>
              <span v-if="active === i" class="absolute z-10 pointer-events-none rounded-lg bg-ink text-white px-2.5 py-1.5 text-left shadow-lg whitespace-nowrap"
                :class="i > items.length * 0.7 ? 'right-0' : i < items.length * 0.3 ? 'left-0' : ''"
                :style="{ bottom: `calc(${(it.value / top) * 100}% + 8px)` }">
                <span class="block font-bold text-sm">{{ format(it.value) }}</span>
                <span class="block text-[11px] text-white/80">{{ it.label }}<template v-if="it.sub"> · {{ it.sub }}</template></span>
              </span>
            </button>
          </div>
        </div>
        <div class="flex mt-1 text-[11px] text-ink-3" aria-hidden="true">
          <span v-for="(it, i) in items" :key="i" class="flex-1 text-center overflow-visible whitespace-nowrap">{{ i % every === 0 ? it.label : '' }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
