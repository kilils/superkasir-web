import { pendingKitchenLines } from '#shared/cart'
import { kitchenTicket, nextOrderNumber, openOrderPayload, payPayload, type PaymentInput } from '~/utils/orders'

export interface PayResult { id: string; number: string; receipt_token: string | null }

/** Simpan / kirim ke dapur / bayar — sama dengan alur PosViewModel di Android. */
export function useOrderActions() {
  const cart = useCart()
  const session = useSession()
  const shift = useShift()
  const { device } = useDevice()

  /** Id & nomor pesanan: open bill yang dimuat, atau nomor baru per perangkat. */
  async function identity() {
    if (cart.cart.orderId && cart.cart.orderNumber) return { id: cart.cart.orderId, number: cart.cart.orderNumber }
    if (!cart.draft) {
      if (!device.value) throw new Error('Perangkat belum terdaftar')
      const number = await nextOrderNumber(device.value.code, session.timezone)
      cart.draft = { id: crypto.randomUUID(), number, createdAt: new Date().toISOString() }
      cart.cart.createdAt = cart.draft.createdAt
      cart.persist()
    }
    return { id: cart.draft.id, number: cart.draft.number }
  }

  const extra = () => ({ deviceId: device.value?.id, shiftId: shift.current?.id ?? null })

  async function saveOrder(): Promise<string> {
    if (cart.isEmpty) throw new Error('Keranjang masih kosong')
    const { id, number } = await identity()
    const p = cart.priced
    const kitchen = session.settings.kitchenDisplayEnabled ? kitchenTicket(p) : null
    const res = await rpc<{ number: string }>('save_open_order', { p: openOrderPayload(p, id, number, { ...extra(), kitchen }) })
    cart.clear()
    return `Pesanan ${res.number} disimpan` + (kitchen ? ' & dikirim ke dapur' : '')
  }

  async function sendToKitchen(): Promise<string> {
    if (!pendingKitchenLines(cart.cart.lines).length) throw new Error('Semua item sudah dikirim ke dapur')
    if (!session.settings.kitchenDisplayEnabled) throw new Error('Layar Dapur nonaktif. Aktifkan di Pengaturan › Layar Dapur.')
    const { id, number } = await identity()
    const p = cart.priced
    const res = await rpc<{ id: string; number: string }>('save_open_order', { p: openOrderPayload(p, id, number, { ...extra(), kitchen: kitchenTicket(p) }) })
    cart.setOrder(res.id, res.number, cart.cart.createdAt ?? new Date().toISOString())
    cart.draft = null
    cart.markSent()
    return 'Dikirim ke layar dapur'
  }

  async function pay(payments: PaymentInput[]): Promise<PayResult> {
    if (cart.isEmpty) throw new Error('Keranjang masih kosong')
    const { id, number } = await identity()
    const p = cart.priced
    const kitchen = session.settings.kitchenDisplayEnabled ? kitchenTicket(p) : null
    const res = await rpc<PayResult>('pay_order', { p: payPayload(p, id, number, payments, { ...extra(), kitchen }) })
    cart.clear()
    return res
  }

  /** Shift wajib dibuka sebelum transaksi (bila diatur). */
  const needsShift = computed(() => session.settings.requireShift && !shift.current)

  return { saveOrder, sendToKitchen, pay, needsShift }
}
