import { defineStore } from 'pinia'
import { formatRp } from '#shared/money'
import { kvGet, kvSet } from '~/utils/idb'

export interface Shift {
  id: string; device_id: string; staff_name: string; opened_at: string; opening_cash: number
  closed_at: string | null; closed_by: string | null; expected_cash: number | null; closing_cash: number | null; note: string
}
export interface ShiftSummary {
  shift: Shift; order_count: number; sales: number; discounts: number; void_count: number; open_orders: number
  payments: { method: string; total: number; count: number }[]; expected_cash: number
}

/** Shift kasir per perangkat (laci kasir masing-masing). */
export const useShift = defineStore('shift', {
  state: () => ({ current: null as Shift | null, loaded: false }),
  actions: {
    async load() {
      const { device } = useDevice()
      if (!device.value) return
      const sync = useSync()
      await sync.reload()
      // Shift yang dibuka offline & belum terkirim tetap dianggap aktif.
      const queued = sync.ops.find((o) => o.kind === 'open_shift')
      try {
        const data = await sbQuery<Shift | null>(useSupabase().from('shifts').select('*')
          .eq('device_id', device.value.id).is('closed_at', null).maybeSingle<Shift>())
        this.current = data ? { ...data, opening_cash: Number(data.opening_cash) } : queued ? localShift(queued.args.p as LocalShiftInput) : null
      } catch (e) {
        if (!isNetworkError(e)) throw e
        this.current = (await kvGet<Shift | null>(`shift:${device.value.id}`)) ?? (queued ? localShift(queued.args.p as LocalShiftInput) : null)
      }
      await kvSet(`shift:${device.value.id}`, this.current)
      this.loaded = true
    },
    async open(openingCash: number) {
      const { device } = useDevice()
      if (!device.value) throw new Error('Perangkat belum terdaftar')
      const p: LocalShiftInput = { id: crypto.randomUUID(), device_id: device.value.id, opening_cash: openingCash, opened_at: new Date().toISOString() }
      const res = await useSync().run<Shift>('open_shift', { p }, `Buka shift ${formatRp(openingCash)}`)
      this.current = res.queued ? localShift(p) : { ...res.data, opening_cash: Number(res.data.opening_cash) }
      await kvSet(`shift:${device.value.id}`, this.current)
      return this.current
    },
    async summary(shiftId?: string): Promise<ShiftSummary> {
      const id = shiftId ?? this.current?.id
      if (!id) throw new Error('Belum ada shift')
      return normalize(await rpc<ShiftSummary>('shift_summary', { p_shift: id }))
    },
    async close(closingCash: number, note: string) {
      if (!this.current) throw new Error('Belum ada shift')
      const sync = useSync()
      await sync.flush()
      if (sync.count) throw new Error(`Masih ada ${sync.count} transaksi yang belum terkirim. Tutup shift setelah semua tersinkron.`)
      const res = normalize(await rpc<ShiftSummary>('close_shift', {
        p: { id: this.current.id, closing_cash: closingCash, note, closed_at: new Date().toISOString() },
      }))
      this.current = null
      const { device } = useDevice()
      if (device.value) await kvSet(`shift:${device.value.id}`, null)
      return res
    },
  },
})

interface LocalShiftInput { id: string; device_id: string; opening_cash: number; opened_at: string }
function localShift(p: LocalShiftInput): Shift {
  const session = useSession()
  return { ...p, staff_name: session.staff?.name ?? '', closed_at: null, closed_by: null, expected_cash: null, closing_cash: null, note: '' }
}

function normalize(s: ShiftSummary): ShiftSummary {
  return {
    ...s,
    sales: Number(s.sales), discounts: Number(s.discounts), expected_cash: Number(s.expected_cash),
    payments: (s.payments ?? []).map((p) => ({ ...p, total: Number(p.total) })),
    shift: { ...s.shift, opening_cash: Number(s.shift.opening_cash) },
  }
}
