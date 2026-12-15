import { buildReceipt, type ReceiptItem, type ReceiptOrder } from '#shared/receipt'

export interface OrderDetail {
  order: ReceiptOrder & { id: string; receipt_token: string | null; paid_amount: number; voucher_code: string | null }
  items: ReceiptItem[]
  discounts: { source: string; name: string; amount: number }[]
  payments: { method: string; amount: number; reference: string }[]
}

export async function fetchOrderDetail(id: string): Promise<OrderDetail> {
  const sb = useSupabase()
  const one = async <T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>) => {
    const r = await q
    if (r.error) throw new Error(r.error.message)
    return r.data as T
  }
  const [order, items, discounts, payments] = await Promise.all([
    one<OrderDetail['order']>(sb.from('orders').select('*').eq('id', id).single()),
    one<ReceiptItem[]>(sb.from('order_items').select('*').eq('order_id', id).order('sort_order')),
    one<OrderDetail['discounts']>(sb.from('order_discounts').select('source, name, amount').eq('order_id', id)),
    one<OrderDetail['payments']>(sb.from('payments').select('method, amount, reference').eq('order_id', id)),
  ])
  return { order, items, discounts, payments }
}

export function receiptFor(d: OrderDetail, reprint = false) {
  const session = useSession()
  const s = session.settings
  return buildReceipt(d.order, d.items, d.discounts, d.payments, {
    name: session.store?.name ?? '', address: session.store?.address ?? '', phone: session.store?.phone ?? '',
    receiptHeader: s.receiptHeader, receiptFooter: s.receiptFooter, servicePercent: s.servicePercent,
    taxName: s.taxName, taxPercent: s.taxPercent, paperWidthMm: s.paperWidthMm,
  }, { reprint, timeZone: session.timezone })
}
