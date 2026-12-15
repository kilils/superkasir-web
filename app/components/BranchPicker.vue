<script setup lang="ts">
import { MapPin } from 'lucide-vue-next'

/**
 * Pilih cabang untuk laporan/kelola. v-model = id cabang, atau null = semua cabang (bila allowAll).
 * Tidak tampil bila toko hanya punya satu cabang atau staf hanya punya satu cabang.
 */
const props = withDefaults(defineProps<{ allowAll?: boolean }>(), { allowAll: true })
const model = defineModel<string | null>({ default: null })
const session = useSession()
const options = computed(() => session.branches.filter((b) => b.is_active !== false || b.id === model.value))
const show = computed(() => session.multiBranch && session.branches.length > 1)
// Tanpa pilihan "semua": mulai dari cabang kerja.
if (!props.allowAll && !model.value) model.value = session.branch?.id ?? options.value[0]?.id ?? null
</script>

<template>
  <div v-if="show" class="flex flex-wrap items-center gap-2" role="group" aria-label="Pilih cabang" data-testid="branch-picker">
    <MapPin class="h-4 w-4 text-ink-2" aria-hidden="true" />
    <button v-if="allowAll" type="button" class="chip" :class="model === null && 'chip-on'" :aria-pressed="model === null" @click="model = null">Semua cabang</button>
    <button v-for="b in options" :key="b.id" type="button" class="chip" :class="model === b.id && 'chip-on'" :aria-pressed="model === b.id" @click="model = b.id">
      {{ b.name }}<span v-if="b.id === session.branch?.id" class="sr-only"> (cabang ini)</span>
    </button>
  </div>
</template>
