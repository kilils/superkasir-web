<script setup lang="ts">
import { BellRing } from 'lucide-vue-next'
import { ticketItemCount, ticketTitle, useNewTickets, watchKitchen } from '~/stores/kitchen'
import { playAlert } from '~/utils/sound'

/** Pemberitahuan di kasir saat dapur menandai pesanan "Siap Diantar". */
const kitchen = useKitchen()
const toast = useToast()
let stop: (() => void) | undefined
onMounted(() => { stop = watchKitchen() })
onBeforeUnmount(() => stop?.())
useNewTickets((t) => t.status === 'READY', (fresh) => {
  playAlert('ready')
  toast.success(`Siap diantar: ${fresh.map(ticketTitle).join(', ')}`)
})
const first = computed(() => kitchen.ready[0])
async function served() {
  if (!first.value) return
  try { await kitchen.setStatus(first.value.id, 'SERVED') } catch (e) { toast.error(errorMessage(e)) }
}
</script>

<template>
  <div v-if="first" class="flex items-center gap-3 bg-success text-white pl-4 pr-2 py-2" role="status" data-testid="ready-banner">
    <BellRing class="h-5 w-5 shrink-0" />
    <div class="flex-1 min-w-0">
      <div class="font-bold truncate">Siap diantar: {{ ticketTitle(first) }}</div>
      <div class="text-xs truncate">
        {{ first.order_number }} • {{ ticketItemCount(first) }} item<template v-if="kitchen.ready.length > 1"> • +{{ kitchen.ready.length - 1 }} pesanan lain siap</template>
      </div>
    </div>
    <NuxtLink v-if="kitchen.ready.length > 1" to="/dapur" class="btn-ghost h-9 text-white hover:bg-white/10">Lihat</NuxtLink>
    <button class="btn h-9 bg-white text-success font-bold" @click="served">Sudah Diantar</button>
  </div>
</template>
