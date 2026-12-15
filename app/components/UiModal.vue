<script setup lang="ts">
const props = withDefaults(defineProps<{ title: string; wide?: boolean; dismissible?: boolean }>(), { dismissible: true })
const emit = defineEmits<{ close: [] }>()
function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && props.dismissible) emit('close') }
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" @click.self="dismissible && emit('close')">
      <div role="dialog" aria-modal="true" :aria-label="title"
        class="w-full bg-surface rounded-t-3xl sm:rounded-3xl shadow-xl max-h-[92vh] flex flex-col"
        :class="wide ? 'sm:max-w-2xl' : 'sm:max-w-md'">
        <div class="flex items-center gap-2 px-5 pt-5 pb-3">
          <h2 class="text-lg font-bold flex-1">{{ title }}</h2>
          <button v-if="dismissible" class="btn-ghost h-9 w-9 px-0" aria-label="Tutup" @click="emit('close')">✕</button>
        </div>
        <div class="px-5 pb-2 overflow-y-auto"><slot /></div>
        <div v-if="$slots.footer" class="px-5 py-4 flex gap-2 justify-end border-t border-line/50 mt-2"><slot name="footer" /></div>
      </div>
    </div>
  </Teleport>
</template>
