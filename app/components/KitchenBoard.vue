<script setup lang="ts">
import { ChefHat } from 'lucide-vue-next'
import type { Ticket, TicketStatus } from '~/stores/kitchen'

const props = defineProps<{ tickets: Ticket[]; mode: 'kitchen' | 'cashier' | 'tv' }>()
const emit = defineEmits<{ status: [Ticket, TicketStatus]; toggle: [Ticket, number] }>()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => (now.value = Date.now()), 15_000) })
onBeforeUnmount(() => clearInterval(timer))

const by = (k: 'created_at' | 'started_at' | 'ready_at') => (a: Ticket, b: Ticket) => (a[k] ?? a.created_at).localeCompare(b[k] ?? b.created_at)
const columns = computed(() => [
  { key: 'new', title: 'Baru', dot: 'bg-maroon', head: 'bg-maroon/10',
    items: props.tickets.filter((t) => t.status === 'NEW' || t.status === 'CANCELLED')
      .sort((a, b) => Number(a.status !== 'CANCELLED') - Number(b.status !== 'CANCELLED') || by('created_at')(a, b)) },
  { key: 'cooking', title: 'Dimasak', dot: 'bg-warning', head: 'bg-warning/10', items: props.tickets.filter((t) => t.status === 'COOKING').sort(by('started_at')) },
  { key: 'ready', title: 'Siap Diantar', dot: 'bg-success', head: 'bg-success/10', items: props.tickets.filter((t) => t.status === 'READY').sort(by('ready_at')) },
])
const tab = ref(0)
const empty = computed(() => !props.tickets.some((t) => ['NEW', 'COOKING', 'READY', 'CANCELLED'].includes(t.status)))
</script>

<template>
  <div v-if="empty" class="flex-1 grid place-items-center p-10 text-center">
    <div>
      <ChefHat class="h-14 w-14 mx-auto text-ink-3 mb-3" />
      <p class="text-lg font-semibold">Belum ada pesanan</p>
      <p class="text-ink-2">{{ mode === 'cashier' ? 'Pesanan yang dikirim ke dapur akan muncul di sini' : 'Pesanan dari kasir akan muncul di sini secara otomatis' }}</p>
    </div>
  </div>
  <template v-else>
    <!-- HP: tab per kolom -->
    <div class="lg:hidden flex border-b border-line bg-surface" role="tablist">
      <button v-for="(c, i) in columns" :key="c.key" role="tab" :aria-selected="tab === i" class="flex-1 py-3 text-sm font-semibold border-b-2"
        :class="tab === i ? 'border-maroon text-maroon' : 'border-transparent text-ink-2'" @click="tab = i">
        {{ c.title }} ({{ c.items.length }})
      </button>
    </div>
    <div class="flex-1 min-h-0 flex">
      <section v-for="(c, i) in columns" :key="c.key" class="flex-1 min-w-0 flex-col lg:flex border-line" :class="[tab === i ? 'flex' : 'hidden', i ? 'lg:border-l' : '']"
        :aria-label="c.title">
        <div class="hidden lg:flex items-center gap-2 px-4 py-2.5" :class="c.head">
          <span class="h-2.5 w-2.5 rounded-full" :class="c.dot" />
          <h2 class="font-bold flex-1" :class="mode === 'tv' ? 'text-2xl' : ''">{{ c.title }}</h2>
          <span class="font-bold" :class="mode === 'tv' ? 'text-2xl' : ''">{{ c.items.length }}</span>
        </div>
        <div class="flex-1 overflow-y-auto p-3 space-y-3">
          <p v-if="!c.items.length" class="text-center text-ink-3 py-8">Tidak ada pesanan</p>
          <TicketCard v-for="t in c.items" :key="t.id" :ticket="t" :mode="mode" :now="now"
            @status="(s) => emit('status', t, s)" @toggle="(i) => emit('toggle', t, i)" />
        </div>
      </section>
    </div>
  </template>
</template>
