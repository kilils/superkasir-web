<script setup lang="ts">
const model = defineModel<boolean>({ required: true })
defineProps<{ label: string; subtitle?: string; disabled?: boolean }>()
</script>

<template>
  <label class="flex items-center gap-3 py-2 cursor-pointer select-none" :class="disabled && 'opacity-50 cursor-not-allowed'">
    <span class="flex-1 min-w-0">
      <span class="block font-medium">{{ label }}</span>
      <span v-if="subtitle" class="block text-sm text-ink-2">{{ subtitle }}</span>
    </span>
    <button type="button" role="switch" :aria-checked="model" :aria-label="label" :disabled="disabled"
      class="relative h-7 w-12 shrink-0 rounded-full transition" :class="model ? 'bg-maroon' : 'bg-line'"
      @click="model = !model">
      <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="model ? 'left-6' : 'left-1'" />
    </button>
  </label>
</template>
