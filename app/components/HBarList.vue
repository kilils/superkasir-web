<script setup lang="ts">
/** Daftar batang horizontal (satu seri): nama di kiri, nilai di ujung batang. */
const props = defineProps<{ items: { name: string; value: number; sub?: string }[]; format: (n: number) => string; empty?: string }>()
const max = computed(() => Math.max(1, ...props.items.map((i) => i.value)))
const total = computed(() => props.items.reduce((a, i) => a + i.value, 0))
const pct = (v: number) => (total.value > 0 ? Math.round((v / total.value) * 100) : 0)
</script>

<template>
  <p v-if="!items.length" class="text-sm text-ink-3">{{ empty ?? 'Belum ada data' }}</p>
  <ul v-else class="space-y-3">
    <li v-for="it in items" :key="it.name" :title="`${it.name}: ${format(it.value)} (${pct(it.value)}%)${it.sub ? ` · ${it.sub}` : ''}`">
      <div class="flex items-baseline gap-2 text-sm mb-1">
        <span class="flex-1 min-w-0 truncate font-medium">{{ it.name }}</span>
        <span v-if="it.sub" class="text-xs text-ink-3">{{ it.sub }}</span>
        <span class="font-semibold tabular-nums">{{ format(it.value) }}</span>
      </div>
      <div class="h-2.5 rounded-full bg-surface-2" aria-hidden="true">
        <div class="h-full rounded-full bg-maroon" :style="{ width: `${(it.value / max) * 100}%` }" />
      </div>
    </li>
  </ul>
</template>
