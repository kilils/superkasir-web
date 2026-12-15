<script setup lang="ts">
import { localNow } from '#shared/schedule'
import { addDays } from '~/utils/dates'

/** Pilihan rentang tanggal (zona waktu toko). v-model = [dari, sampai] "YYYY-MM-DD". */
const props = withDefaults(defineProps<{ initial?: Preset }>(), { initial: 'week' })
const range = defineModel<[string, string]>({ required: true })
const session = useSession()
const today = localNow(session.timezone).date
const PRESETS = [
  { key: 'today', label: 'Hari ini' }, { key: 'yesterday', label: 'Kemarin' }, { key: 'week', label: '7 hari' },
  { key: 'month', label: 'Bulan ini' }, { key: 'lastMonth', label: 'Bulan lalu' }, { key: 'custom', label: 'Pilih tanggal' },
] as const
type Preset = (typeof PRESETS)[number]['key']
const preset = ref<Preset>(props.initial)
const customFrom = ref(addDays(today, -6))
const customTo = ref(today)
function compute(): [string, string] {
  const ym = today.slice(0, 8)
  switch (preset.value) {
    case 'yesterday': return [addDays(today, -1), addDays(today, -1)]
    case 'week': return [addDays(today, -6), today]
    case 'month': return [`${ym}01`, today]
    case 'lastMonth': { const end = addDays(`${ym}01`, -1); return [`${end.slice(0, 8)}01`, end] }
    case 'custom': return customFrom.value <= customTo.value ? [customFrom.value, customTo.value] : [customTo.value, customFrom.value]
    default: return [today, today]
  }
}
watch([preset, customFrom, customTo], () => {
  const r = compute()
  if (r[0] !== range.value[0] || r[1] !== range.value[1]) range.value = r
}, { immediate: true })
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <button v-for="p in PRESETS" :key="p.key" type="button" class="chip" :class="preset === p.key && 'chip-on'" :aria-pressed="preset === p.key" @click="preset = p.key">{{ p.label }}</button>
    <template v-if="preset === 'custom'">
      <input v-model="customFrom" type="date" :max="today" class="input w-auto h-9" aria-label="Dari tanggal">
      <span class="text-ink-2">–</span>
      <input v-model="customTo" type="date" :max="today" class="input w-auto h-9" aria-label="Sampai tanggal">
    </template>
  </div>
</template>
