<script setup lang="ts">
const { toasts } = useToast()
</script>

<template>
  <div class="fixed inset-x-0 bottom-20 lg:bottom-6 z-[100] flex flex-col items-center gap-2 pointer-events-none px-4" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" role="status"
      class="pointer-events-auto max-w-md rounded-xl px-4 py-3 shadow-lg text-sm font-medium"
      :class="t.kind === 'error' ? 'bg-danger text-white' : t.kind === 'success' ? 'bg-success text-white' : 'bg-ink text-white'">
      {{ t.text }}
    </div>
  </div>
</template>
