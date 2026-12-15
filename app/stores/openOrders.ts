import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { kvGet, kvSet } from '~/utils/idb'
import { openOrderFromPayload, type OpenOrder, type OrderItemRow } from '~/utils/localOrder'

/** Pesanan terbuka (open bill) semua kasir, ditambah perubahan offline yang belum terkirim. */
export const useOpenOrders = defineStore('openOrders', {
  state: () => ({
    server: [] as OpenOrder[],
    list: [] as OpenOrder[],
    loaded: false,
    loading: false,
    fromCache: false,
  }),
  getters: {
    count: (s) => s.list.length,
  },
  actions: {
    async load() {
      this.loading = true
      try {
        // Pesanan terbuka cabang kerja saja (Owner/Admin pusat juga bisa melihat cabang lain lewat RLS).
        const branchId = useSession().branch?.id
        let q = useSupabase().from('orders')
          .select('id, number, status, channel_id, channel_name, customer_name, table_no, note, subtotal, total, created_at, cashier_name, device_id, shift_id, order_items(*)')
          .eq('status', 'OPEN')
        if (branchId) q = q.eq('branch_id', branchId)
        const rows = await sbQuery<(OpenOrder & { order_items: OrderItemRow[] })[]>(q.order('created_at').returns<(OpenOrder & { order_items: OrderItemRow[] })[]>())
        this.server = rows.map(({ order_items, ...o }) => ({
          ...o, subtotal: Number(o.subtotal), total: Number(o.total),
          items: [...order_items].sort((a, b) => ((a as { sort_order?: number }).sort_order ?? 0) - ((b as { sort_order?: number }).sort_order ?? 0))
            .map((i) => ({ ...i, unit_price: Number(i.unit_price), modifiers_total: Number(i.modifiers_total),
              discount: Number(i.discount), line_total: Number(i.line_total) })),
        }))
        this.fromCache = false
        await kvSet('openOrders', this.server)
      } catch (e) {
        if (!isNetworkError(e)) throw e
        this.server = (await kvGet<OpenOrder[]>('openOrders')) ?? []
        this.fromCache = true
      } finally {
        this.loading = false
      }
      await this.applyOutbox()
      this.loaded = true
    },
    /** Terapkan antrean offline di atas data server. */
    async applyOutbox() {
      const sync = useSync()
      await sync.reload()
      const map = new Map(this.server.map((o) => [o.id, o]))
      const session = useSession()
      for (const op of sync.ops) {
        if (op.kind === 'save_open_order') {
          const p = op.args.p as Record<string, unknown>
          const prev = map.get(p.id as string)
          map.set(p.id as string, { ...openOrderFromPayload(p, prev?.cashier_name ?? session.staff?.name ?? ''), number: prev?.number ?? (p.number as string) })
        } else if (op.kind === 'pay_order') {
          map.delete((op.args.p as { id: string }).id)
        } else if (op.kind === 'cancel_open_order') {
          map.delete(op.args.p_order as string)
        }
      }
      this.list = [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
    },
    find(id: string) { return this.list.find((o) => o.id === id) },
  },
})

let channel: RealtimeChannel | null = null
let timer: ReturnType<typeof setTimeout> | null = null

/** Perbarui daftar saat ada perubahan pesanan dari perangkat lain. */
export function watchOpenOrders() {
  if (channel) return
  const store = useOpenOrders()
  const reload = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { store.load().catch(() => {}) }, 400)
  }
  channel = useSupabase().channel('open-orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', ...branchFilter() }, reload)
    .subscribe((status) => { if (status === 'SUBSCRIBED') reload() })
}
export function unwatchOpenOrders() {
  if (channel) void useSupabase().removeChannel(channel)
  channel = null
}

