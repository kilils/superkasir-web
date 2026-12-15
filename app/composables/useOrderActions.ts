import { pendingKitchenLines } from '#shared/cart'
import { kitchenTicket, nextOrderNumber, openOrderPayload, payPayload, type PaymentInput } from '~/utils/orders'
import { detailFromPayPayload, type OpenOrder } from '~/utils/localOrder'
import { receiptSave } from '~/utils/idb'

export interface PayResult { id: string; number: string; queued: boolean }

/**
 * Simpan / kirim ke dapur / bayar / batalkan — sama dengan alur PosViewModel di Android.
 * Semua lewat antrean sinkron: tetap jalan saat offline dan terkirim otomatis saat tersambung.
 */
export function useOrderActions() {
  const cart = useCart()
  const session = useSession()
  const shift = useShift()
  const sync = useSync()
  const openOrders = useOpenOrders()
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
  const kitchenOn = () => session.settings.kitchenDisplayEnabled

  async function submitOpen(withKitchen: boolean) {
    const { id, number } = await identity()
    const p = cart.priced
    const kitchen = withKitchen ? kitchenTicket(p) : null
    const payload = openOrderPayload(p, id, number, { ...extra(), kitchen })
    const res = await sync.run<{ id: string; number: string; status: string; conflict?: boolean }>(
      'save_open_order', { p: payload }, `Simpan ${number}`, id)
    await openOrders.applyOutbox()
    if (!res.queued && res.data.conflict) throw new Error(`Pesanan ${number} sudah ${res.data.status === 'PAID' ? 'lunas' : 'dibatalkan'} di perangkat lain`)
    return { id, number: res.queued ? number : res.data.number, queued: res.queued, kitchen }
  }

  async function saveOrder(): Promise<string> {
    if (cart.isEmpty) throw new Error('Keranjang masih kosong')
    const r = await submitOpen(kitchenOn())
    cart.clear()
    if (r.queued) return `Offline: pesanan ${r.number} disimpan di perangkat` + (r.kitchen ? ', dikirim ke dapur saat tersambung' : '')
    return `Pesanan ${r.number} disimpan` + (r.kitchen ? ' & dikirim ke dapur' : '')
  }

  async function sendToKitchen(): Promise<string> {
    if (!pendingKitchenLines(cart.cart.lines).length) throw new Error('Semua item sudah dikirim ke dapur')
    if (!kitchenOn()) throw new Error('Layar Dapur nonaktif. Aktifkan di Pengaturan › Layar Dapur.')
    const r = await submitOpen(true)
    cart.setOrder(r.id, r.number, cart.cart.createdAt ?? new Date().toISOString())
    cart.draft = null
    cart.markSent()
    return r.queued ? 'Offline: tiket dapur dikirim saat tersambung' : 'Dikirim ke layar dapur'
  }

  async function pay(payments: PaymentInput[]): Promise<PayResult> {
    if (cart.isEmpty) throw new Error('Keranjang masih kosong')
    const { id, number } = await identity()
    const p = cart.priced
    const kitchen = kitchenOn() ? kitchenTicket(p) : null
    const payload = payPayload(p, id, number, payments, { ...extra(), kitchen })
    // Salinan struk di perangkat: bisa dicetak walau offline.
    await receiptSave(id, detailFromPayPayload(payload, session.staff?.name ?? '', p.result.voucherApplied ? p.voucher?.code ?? null : null))
    const res = await sync.run<{ id: string; number: string }>('pay_order', { p: payload }, `Bayar ${number}`, id)
    await openOrders.applyOutbox()
    cart.clear()
    return { id, number: res.queued ? number : res.data.number, queued: res.queued }
  }

  async function cancelOpen(o: OpenOrder, reason: string): Promise<string> {
    const res = await sync.run('cancel_open_order', { p_order: o.id, p_reason: reason }, `Batalkan ${o.number}`, o.id)
    await openOrders.applyOutbox()
    if (cart.cart.orderId === o.id) cart.clear()
    return res.queued ? `Offline: pembatalan ${o.number} dikirim saat tersambung` : `Pesanan ${o.number} dibatalkan`
  }

  /** Shift wajib dibuka sebelum transaksi (bila diatur). */
  const needsShift = computed(() => session.settings.requireShift && !shift.current)

  return { saveOrder, sendToKitchen, pay, cancelOpen, needsShift }
}
