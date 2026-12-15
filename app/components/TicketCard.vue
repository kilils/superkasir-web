<script setup lang="ts">
import { CheckSquare, Square } from 'lucide-vue-next'
import { ticketTitle, type Ticket, type TicketStatus } from '~/stores/kitchen'

const props = defineProps<{ ticket: Ticket; mode: 'kitchen' | 'cashier' | 'tv'; now: number }>()
const emit = defineEmits<{ status: [TicketStatus]; toggle: [number] }>()

const ACCENT: Record<TicketStatus, string> = {
  NEW: 'bg-maroon', COOKING: 'bg-warning', READY: 'bg-success', CANCELLED: 'bg-danger', SERVED: 'bg-ink-3', CLOSED: 'bg-ink-3',
}
const mins = (iso: string | null) => Math.max(0, Math.floor((props.now - Date.parse(iso ?? new Date(props.now).toISOString())) / 60_000))
const late = computed(() => ['NEW', 'COOKING'].includes(props.ticket.status) && mins(props.ticket.created_at) >= 15)
const timeText = computed(() => {
  const t = props.ticket
  if (t.status === 'CANCELLED') return 'BATAL'
  if (t.status === 'READY') return `siap ${mins(t.ready_at) < 1 ? 'baru saja' : mins(t.ready_at) + ' mnt'}`
  const m = mins(t.created_at)
  return m < 1 ? 'baru saja' : `${m} mnt`
})
const canToggle = computed(() => props.mode === 'kitchen' && ['NEW', 'COOKING'].includes(props.ticket.status))

const primary = computed<[string, TicketStatus] | null>(() => {
  const k = props.mode === 'kitchen'
  switch (props.ticket.status) {
    case 'NEW': return k ? ['Mulai Masak', 'COOKING'] : null
    case 'COOKING': return k ? ['Siap Diantar', 'READY'] : null
    case 'READY': return props.mode === 'tv' ? null : ['Sudah Diantar', 'SERVED']
    case 'CANCELLED': return k ? ['Hapus dari Layar', 'CLOSED'] : null
    default: return null
  }
})
const back = computed<TicketStatus | null>(() => {
  if (props.mode !== 'kitchen') return null
  return props.ticket.status === 'COOKING' ? 'NEW' : props.ticket.status === 'READY' ? 'COOKING' : null
})
const waitingText = computed(() => ({
  NEW: 'Menunggu dapur…', COOKING: 'Sedang dimasak…', CANCELLED: 'Dibatalkan — dapur sudah diberi tahu',
  READY: 'Siap diantar', SERVED: 'Sudah diantar', CLOSED: '',
}[props.ticket.status]))
const btnColor = (s: TicketStatus) => ({ COOKING: 'bg-warning', READY: 'bg-success', SERVED: 'bg-ink-2', CLOSED: 'bg-danger', NEW: 'bg-maroon', CANCELLED: 'bg-danger' }[s])
</script>

<template>
  <article class="card overflow-hidden" :class="mode === 'tv' ? 'text-lg' : ''" :data-ticket="ticket.order_number">
    <header class="flex items-center gap-3 px-4 py-3 text-white" :class="ACCENT[ticket.status]">
      <div class="flex-1 min-w-0">
        <h3 class="font-bold leading-tight truncate" :class="mode === 'tv' ? 'text-3xl' : 'text-xl'">{{ ticketTitle(ticket) }}</h3>
        <p class="text-xs text-white/85 truncate">
          {{ [ticket.order_number, ticket.channel_name, ticket.cashier_name ? `Kasir: ${ticket.cashier_name}` : ''].filter(Boolean).join(' • ') }}
        </p>
      </div>
      <span class="shrink-0 rounded-full px-2.5 py-1 text-sm font-bold" :class="late ? 'bg-white text-danger' : 'bg-white/20'">{{ timeText }}</span>
    </header>
    <div class="px-4 py-3 space-y-2">
      <div v-if="ticket.is_addition || ticket.status === 'CANCELLED'" class="flex flex-wrap gap-1.5">
        <span v-if="ticket.is_addition" class="rounded-full bg-warning text-white text-xs font-bold px-2.5 py-0.5">TAMBAHAN</span>
        <span v-if="ticket.status === 'CANCELLED'" class="rounded-full bg-danger text-white text-xs font-bold px-2.5 py-0.5">DIBATALKAN KASIR — JANGAN DIBUAT</span>
      </div>
      <ul class="space-y-1.5">
        <li v-for="(it, i) in ticket.items" :key="i">
          <component :is="canToggle ? 'button' : 'div'" class="w-full flex items-start gap-2 text-left" :type="canToggle ? 'button' : undefined"
            :aria-pressed="canToggle ? it.done : undefined" @click="canToggle && emit('toggle', i)">
            <template v-if="mode === 'kitchen' && ticket.status !== 'CANCELLED'">
              <CheckSquare v-if="it.done" class="h-5 w-5 mt-0.5 text-success shrink-0" />
              <Square v-else class="h-5 w-5 mt-0.5 text-line shrink-0" />
            </template>
            <div class="min-w-0" :class="{ 'line-through text-ink-3': it.done || ticket.status === 'CANCELLED' }">
              <div class="font-bold" :class="mode === 'tv' ? 'text-2xl' : 'text-base'">{{ it.qty }}× {{ it.name }}</div>
              <div v-if="it.modifiers.length" class="text-sm text-ink-2">+ {{ it.modifiers.join(', ') }}</div>
              <div v-if="it.note" class="text-sm italic font-semibold text-danger">* {{ it.note }}</div>
            </div>
          </component>
        </li>
      </ul>
      <p v-if="ticket.note" class="rounded-lg bg-warning/10 px-3 py-2 text-sm font-semibold">Catatan: {{ ticket.note }}</p>
      <div v-if="primary || back" class="flex items-center gap-2 pt-1">
        <button v-if="back" class="btn-ghost h-11" @click="emit('status', back)">Kembalikan</button>
        <button v-if="primary" class="btn ml-auto h-12 px-5 text-white font-bold" :class="btnColor(primary[1])" @click="emit('status', primary[1])">{{ primary[0] }}</button>
      </div>
      <p v-else-if="mode === 'cashier'" class="text-sm font-semibold text-ink-2">{{ waitingText }}</p>
    </div>
  </article>
</template>
