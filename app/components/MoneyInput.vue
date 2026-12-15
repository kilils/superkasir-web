<script setup lang="ts">
import { formatNumber, parseRp } from '#shared/money'
const model = defineModel<number>({ required: true })
defineProps<{ label?: string; placeholder?: string; id?: string; autofocus?: boolean }>()
const text = computed({
  get: () => (model.value ? formatNumber(model.value) : ''),
  set: (v: string) => { model.value = parseRp(v) },
})
</script>

<template>
  <div>
    <label v-if="label" :for="id" class="label">{{ label }}</label>
    <div class="relative">
      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3 font-semibold">Rp</span>
      <input :id="id" v-model="text" inputmode="numeric" class="input pl-10 text-lg font-semibold" :placeholder="placeholder" :autofocus="autofocus" autocomplete="off">
    </div>
  </div>
</template>
