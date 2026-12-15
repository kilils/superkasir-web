import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'

export type TicketStatus = 'NEW' | 'COOKING' | 'READY' | 'SERVED' | 'CANCELLED' | 'CLOSED'
export interface TicketItem { name: string; qty: number; modifiers: string[]; note: string; done: boolean }
export interface Ticket {
  id: string; order_id: string | null; order_number: string; table_no: string; customer_name: string
  channel_name: string; cashier_name: string; note: string; items: TicketItem[]; is_addition: boolean
  status: TicketStatus; created_at: string; started_at: string | null; ready_at: string | null; served_at: string | null
}

export const ACTIVE: TicketStatus[] = ['NEW', 'COOKING', 'READY', 'CANCELLED']

/** "Meja 5 • Budi" / "Budi" / nomor pesanan (sama dengan Android). */
export const ticketTitle = (t: Pick<Ticket, 'table_no' | 'customer_name' | 'order_number'>) =>
  [t.table_no ? `Meja ${t.table_no}` : '', t.customer_name].filter(Boolean).join(' • ') || t.order_number
export const ticketItemCount = (t: Ticket) => t.items.reduce((a, i) => a + i.qty, 0)

/** Tiket dapur aktif, diperbarui seketika lewat Supabase Realtime (+ muat ulang berkala sebagai cadangan). */
export const useKitchen = defineStore('kitchen', {
  state: () => ({
    tickets: [] as Ticket[],
    loaded: false,
    connected: false,
    error: '' as string,
  }),
  getters: {
    active: (s) => s.tickets.filter((t) => ACTIVE.includes(t.status)),
    ready: (s) => s.tickets.filter((t) => t.status === 'READY')
      .sort((a, b) => (a.ready_at ?? a.created_at).localeCompare(b.ready_at ?? b.created_at)),
    /** Status dapur per pesanan (tiket yang paling belum selesai). */
    statusByOrder(s): Map<string, TicketStatus> {
      const rank: TicketStatus[] = ['NEW', 'COOKING', 'READY', 'SERVED']
      const out = new Map<string, TicketStatus>()
      for (const t of s.tickets) {
        if (!t.order_id || !rank.includes(t.status)) continue
        const prev = out.get(t.order_id)
        if (!prev || rank.indexOf(t.status) < rank.indexOf(prev)) out.set(t.order_id, t.status)
      }
      return out
    },
  },
  actions: {
    async load() {
      try {
        const since = new Date(Date.now() - 6 * 3600_000).toISOString()
        const branchId = useSession().branch?.id
        let q = useSupabase().from('kitchen_tickets').select('*')
        if (branchId) q = q.eq('branch_id', branchId)
        const rows = await sbQuery<Ticket[]>(q
          .or(`status.in.(NEW,COOKING,READY,CANCELLED),and(status.eq.SERVED,served_at.gte.${since})`)
          .order('created_at').limit(300))
        this.tickets = rows
        this.loaded = true
        this.error = ''
      } catch (e) {
        this.error = errorMessage(e)
        throw e
      }
    },
    upsert(t: Ticket) {
      const i = this.tickets.findIndex((x) => x.id === t.id)
      if (t.status === 'CLOSED') { if (i >= 0) this.tickets.splice(i, 1); return }
      if (i >= 0) this.tickets[i] = t
      else this.tickets.push(t)
    },
    async setStatus(id: string, status: TicketStatus) {
      const t = this.tickets.find((x) => x.id === id)
      const before = t ? { ...t } : null
      if (t) {
        t.status = status
        if (status === 'READY') t.ready_at = new Date().toISOString()
        if (status === 'SERVED') t.served_at = new Date().toISOString()
      }
      try {
        this.upsert(await rpc<Ticket>('set_ticket_status', { p_ticket: id, p_status: status }))
      } catch (e) {
        if (before) this.upsert(before)
        throw e
      }
    },
    async toggleItem(id: string, index: number) {
      const t = this.tickets.find((x) => x.id === id)
      const item = t?.items[index]
      if (item) item.done = !item.done
      try {
        this.upsert(await rpc<Ticket>('toggle_ticket_item', { p_ticket: id, p_index: index }))
      } catch (e) {
        if (item) item.done = !item.done
        throw e
      }
    },
  },
})

let channel: RealtimeChannel | null = null
let poll: ReturnType<typeof setInterval> | null = null
let users = 0

/** Mulai mendengarkan perubahan tiket. Kembalikan fungsi untuk berhenti. */
export function watchKitchen() {
  const store = useKitchen()
  users++
  if (!channel) {
    const sb = useSupabase()
    channel = sb.channel('kitchen-tickets')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kitchen_tickets', ...branchFilter() }, (payload) => {
        if (payload.new && 'id' in payload.new) store.upsert(payload.new as Ticket)
      })
      .subscribe((status) => {
        store.connected = status === 'SUBSCRIBED'
        if (status === 'SUBSCRIBED') void store.load().catch(() => {})
      })
    poll = setInterval(() => { void store.load().catch(() => {}) }, 45_000)
    void store.load().catch(() => {})
  }
  return () => {
    users--
    if (users > 0) return
    if (channel) void useSupabase().removeChannel(channel)
    if (poll) clearInterval(poll)
    channel = null
    poll = null
    store.connected = false
  }
}

/** Panggil onNew untuk tiket yang baru memenuhi filter (bukan saat pertama tampil). */
export function useNewTickets(filter: (t: Ticket) => boolean, onNew: (t: Ticket[]) => void) {
  const store = useKitchen()
  const seen = new Set<string>()
  let init = false
  watch(() => store.tickets.filter(filter).map((t) => `${t.id}:${t.status}`), (keys) => {
    if (!store.loaded) return
    const fresh = keys.filter((k) => !seen.has(k))
    keys.forEach((k) => seen.add(k))
    if (init && fresh.length) {
      const ids = new Set(fresh.map((k) => k.split(':')[0]))
      onNew(store.tickets.filter((t) => ids.has(t.id)))
    }
    init = true
  }, { immediate: true })
}
