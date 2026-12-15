import { defineStore } from 'pinia'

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
      const { data, error } = await useSupabase().from('shifts').select('*')
        .eq('device_id', device.value.id).is('closed_at', null).maybeSingle<Shift>()
      if (error) throw new Error(error.message)
      this.current = data
      this.loaded = true
    },
    async open(openingCash: number) {
      const { device } = useDevice()
      const s = await rpc<Shift>('open_shift', {
        p: { id: crypto.randomUUID(), device_id: device.value?.id, opening_cash: openingCash, opened_at: new Date().toISOString() },
      })
      this.current = s
      return s
    },
    async summary(shiftId?: string): Promise<ShiftSummary> {
      const id = shiftId ?? this.current?.id
      if (!id) throw new Error('Belum ada shift')
      return normalize(await rpc<ShiftSummary>('shift_summary', { p_shift: id }))
    },
    async close(closingCash: number, note: string) {
      if (!this.current) throw new Error('Belum ada shift')
      const res = normalize(await rpc<ShiftSummary>('close_shift', {
        p: { id: this.current.id, closing_cash: closingCash, note, closed_at: new Date().toISOString() },
      }))
      this.current = null
      return res
    },
  },
})

function normalize(s: ShiftSummary): ShiftSummary {
  return {
    ...s,
    sales: Number(s.sales), discounts: Number(s.discounts), expected_cash: Number(s.expected_cash),
    payments: (s.payments ?? []).map((p) => ({ ...p, total: Number(p.total) })),
    shift: { ...s.shift, opening_cash: Number(s.shift.opening_cash) },
  }
}
