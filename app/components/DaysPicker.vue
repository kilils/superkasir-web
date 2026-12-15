<script setup lang="ts">
import { DAY_SHORT, DAY_LONG } from '#shared/schedule'
const model = defineModel<number>({ required: true })
const on = (i: number) => (model.value & (1 << i)) !== 0
const toggle = (i: number) => { model.value = model.value ^ (1 << i) }
</script>

<template>
  <div class="flex flex-wrap gap-2" role="group" aria-label="Hari berlaku">
    <button v-for="(d, i) in DAY_SHORT" :key="d" type="button" class="chip w-12 justify-center" :class="on(i) && 'chip-on'"
      :aria-pressed="on(i)" :aria-label="DAY_LONG[i]" @click="toggle(i)">{{ d }}</button>
  </div>
</template>
