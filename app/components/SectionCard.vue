<script setup lang="ts">
defineProps<{ title?: string; subtitle?: string }>()
</script>

<template>
  <section class="card p-4 lg:p-5 space-y-3">
    <div v-if="title || $slots.actions" class="flex items-start gap-2">
      <div class="flex-1">
        <h2 v-if="title" class="font-bold">{{ title }}</h2>
        <p v-if="subtitle" class="text-sm text-ink-2">{{ subtitle }}</p>
      </div>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>
