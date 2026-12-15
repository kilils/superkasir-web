<script setup lang="ts">
import { Printer, Link2 } from 'lucide-vue-next'
import { printerMessage } from '~/utils/printer'

/** Status printer thermal + tombol sambungkan (muncul hanya bila perangkat memakai printer langsung). */
const printer = usePrinter()
const toast = useToast()
const busy = ref(false)
async function connect() {
  busy.value = true
  try {
    await printer.restore()
    if (printer.status !== 'ready' && printer.config.kind !== 'browser') await printer.pair(printer.config.kind)
  } catch (e) { toast.error(printerMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <div v-if="printer.direct" class="flex items-center gap-2 text-sm" data-testid="printer-chip">
    <Printer class="h-4 w-4" :class="printer.status === 'ready' || printer.status === 'printing' ? 'text-success' : 'text-gold-ink'" />
    <span class="text-ink-2 truncate">{{ printer.config.name || 'Printer' }} · {{ printer.status === 'ready' ? 'siap' : printer.status === 'printing' ? 'mencetak…' : 'belum tersambung' }}</span>
    <button v-if="printer.status === 'disconnected'" class="btn-ghost h-8 px-2 text-sm" :disabled="busy" @click="connect">
      <Link2 class="h-4 w-4" /> Sambungkan
    </button>
  </div>
</template>
