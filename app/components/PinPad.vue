<script setup lang="ts">
const props = withDefaults(defineProps<{ length?: number; disabled?: boolean }>(), { length: 6 })
const pin = defineModel<string>({ required: true })
const emit = defineEmits<{ submit: [] }>()
function press(d: string) {
  if (props.disabled || pin.value.length >= props.length) return
  pin.value += d
}
function back() { pin.value = pin.value.slice(0, -1) }
function onKey(e: KeyboardEvent) {
  if (props.disabled) return
  if (/^\d$/.test(e.key)) press(e.key)
  else if (e.key === 'Backspace') back()
  else if (e.key === 'Enter' && pin.value.length >= 4) emit('submit')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="select-none">
    <div class="flex justify-center gap-3 mb-5" aria-label="PIN">
      <span v-for="i in length" :key="i" class="h-4 w-4 rounded-full border-2 border-maroon transition"
        :class="i <= pin.length ? 'bg-maroon' : 'bg-transparent'" />
    </div>
    <div class="grid grid-cols-3 gap-3 max-w-xs mx-auto">
      <button v-for="d in ['1','2','3','4','5','6','7','8','9']" :key="d" type="button" :disabled="disabled"
        class="h-16 rounded-2xl bg-surface border border-line text-2xl font-semibold hover:bg-maroon-50 active:scale-95 transition"
        :aria-label="`Angka ${d}`" @click="press(d)">{{ d }}</button>
      <button type="button" :disabled="disabled" class="h-16 rounded-2xl text-ink-2 font-medium hover:bg-maroon-50" aria-label="Hapus" @click="back">⌫</button>
      <button type="button" :disabled="disabled" class="h-16 rounded-2xl bg-surface border border-line text-2xl font-semibold hover:bg-maroon-50 active:scale-95"
        aria-label="Angka 0" @click="press('0')">0</button>
      <button type="button" :disabled="disabled || pin.length < 4" class="h-16 rounded-2xl bg-maroon text-white font-bold hover:bg-maroon-dark disabled:opacity-40"
        @click="emit('submit')">Masuk</button>
    </div>
  </div>
</template>
