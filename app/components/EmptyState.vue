<script setup lang="ts">
defineProps<{ icon?: unknown; title: string; text?: string }>()
</script>

<template>
  <div class="text-center py-12 px-4 text-ink-2">
    <component :is="icon" v-if="icon" class="h-12 w-12 mx-auto mb-3 text-ink-3" />
    <p class="font-semibold text-ink">{{ title }}</p>
    <p v-if="text" class="text-sm mt-1">{{ text }}</p>
    <div class="mt-4"><slot /></div>
  </div>
</template>
