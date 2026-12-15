<script setup lang="ts">
import { CloudOff, RefreshCw, AlertTriangle, CloudUpload, Download } from 'lucide-vue-next'
defineProps<{ compact?: boolean }>()
const sync = useSync()
const update = useAppUpdate()
const open = ref(false)
const state = computed(() => {
  if (sync.failed.length) return { icon: AlertTriangle, text: `${sync.failed.length} gagal terkirim`, cls: 'bg-danger text-white' }
  if (!sync.online) return { icon: CloudOff, text: sync.count ? `Offline · ${sync.count} menunggu` : 'Offline', cls: 'bg-ink text-white' }
  if (sync.syncing && sync.count) return { icon: RefreshCw, text: 'Menyinkronkan…', cls: 'bg-gold-100 text-gold-ink', spin: true }
  if (sync.count) return { icon: CloudUpload, text: `${sync.count} menunggu kirim`, cls: 'bg-gold-100 text-gold-ink' }
  return null
})
</script>

<template>
  <div v-if="state || update" class="flex flex-col gap-1.5" :class="compact ? 'items-center' : 'sm:flex-row'">
    <button v-if="state" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold" :class="state.cls"
      data-testid="sync-status" @click="open = true">
      <component :is="state.icon" class="h-4 w-4 shrink-0" :class="{ 'animate-spin': state.spin }" />
      <span :class="compact ? 'sr-only' : ''">{{ state.text }}</span>
    </button>
    <button v-if="update" class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold bg-success text-white" @click="applyAppUpdate()">
      <Download class="h-4 w-4" /><span :class="compact ? 'sr-only' : ''">Versi baru — Perbarui</span>
    </button>
    <SyncPanel v-if="open" @close="open = false" />
  </div>
</template>
