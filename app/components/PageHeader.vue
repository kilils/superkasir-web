<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
withDefaults(defineProps<{ title: string; subtitle?: string; back?: string | false }>(), { back: '/lainnya', subtitle: '' })
</script>

<template>
  <header class="flex flex-wrap items-center gap-3 mb-5">
    <NuxtLink v-if="back" :to="back" class="btn-ghost h-10 w-10 px-0 -ml-2" aria-label="Kembali"><ArrowLeft class="h-5 w-5" /></NuxtLink>
    <div class="flex-1 min-w-[14rem]">
      <h1 class="text-xl lg:text-2xl font-bold leading-tight">{{ title }}</h1>
      <p v-if="subtitle" class="text-sm text-ink-2">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot /></div>
  </header>
</template>
