<script setup lang="ts">
import { RefreshCw, Trash2, CloudOff, AlertTriangle, Clock } from 'lucide-vue-next'
const emit = defineEmits<{ close: [] }>()
const sync = useSync()
const toast = useToast()
const time = (iso: string) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' }).format(new Date(iso))

async function now() {
  await sync.flush()
  if (!sync.count) { toast.success('Semua transaksi sudah terkirim'); emit('close') }
  else if (!sync.online) toast.error('Masih offline. Transaksi tetap aman di perangkat ini.')
}
async function discard(seq: number, label: string) {
  if (!confirm(`Hapus "${label}" dari antrean? Transaksi ini tidak akan tercatat di server.`)) return
  await sync.discard(seq)
}
</script>

<template>
  <UiModal title="Sinkronisasi" wide @close="emit('close')">
    <div class="space-y-3">
      <p class="flex items-center gap-2 text-sm" :class="sync.online ? 'text-success' : 'text-danger'" role="status">
        <CloudOff v-if="!sync.online" class="h-4 w-4" />
        {{ sync.online ? 'Tersambung ke internet' : 'Offline — transaksi disimpan di perangkat ini dan dikirim otomatis saat tersambung' }}
      </p>
      <p v-if="!sync.count" class="text-ink-2 py-6 text-center">Tidak ada transaksi yang menunggu.</p>
      <ul v-else class="divide-y divide-line/60 rounded-xl border border-line">
        <li v-for="op in sync.ops" :key="op.seq" class="flex items-start gap-3 p-3">
          <AlertTriangle v-if="op.status === 'failed'" class="h-5 w-5 text-danger shrink-0 mt-0.5" />
          <Clock v-else class="h-5 w-5 text-ink-3 shrink-0 mt-0.5" />
          <div class="flex-1 min-w-0">
            <div class="font-medium">{{ op.label }}</div>
            <div class="text-xs text-ink-3">{{ time(op.createdAt) }}{{ op.attempts ? ` · dicoba ${op.attempts}×` : '' }}</div>
            <div v-if="op.status === 'failed'" class="text-sm text-danger mt-0.5">Ditolak server: {{ op.error }}</div>
          </div>
          <template v-if="op.status === 'failed'">
            <button class="btn-ghost h-9 px-2" :aria-label="`Coba lagi ${op.label}`" @click="sync.retry(op.seq!)"><RefreshCw class="h-4 w-4" /></button>
            <button class="btn-ghost h-9 px-2 text-danger" :aria-label="`Hapus ${op.label}`" @click="discard(op.seq!, op.label)"><Trash2 class="h-4 w-4" /></button>
          </template>
        </li>
      </ul>
      <p v-if="sync.failed.length" class="text-xs text-ink-2">Transaksi yang ditolak tidak dikirim ulang otomatis. Coba lagi setelah masalahnya diperbaiki, atau hubungi Owner.</p>
    </div>
    <template #footer>
      <button class="btn-outline" @click="emit('close')">Tutup</button>
      <button class="btn-primary" :disabled="sync.syncing" @click="now"><RefreshCw class="h-4 w-4" :class="{ 'animate-spin': sync.syncing }" /> Sinkronkan sekarang</button>
    </template>
  </UiModal>
</template>
