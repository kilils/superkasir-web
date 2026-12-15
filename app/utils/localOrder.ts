/** Salinan pesanan di perangkat: struk & open bill tetap tersedia saat offline. */
import type { CartModifier, CartState } from '#shared/cart'
import type { CatalogData } from '#shared/catalog'

export interface OrderItemRow {
  product_id: string | null; product_name: string; category_id: string | null; category_name: string
  unit_price: number; qty: number; modifiers_total: number
  modifiers: { option_id?: string; group_name?: string; option_name: string; price: number }[]
  discount: number; promo_name: string | null; line_total: number; note: string; sent_qty: number
}

export interface OpenOrder {
  id: string; number: string; status: 'OPEN'; channel_id: string | null; channel_name: string
  customer_name: string; table_no: string; note: string; subtotal: number; total: number
  created_at: string; cashier_name: string; device_id: string | null; shift_id: string | null
  items: OrderItemRow[]
  /** Belum terkirim ke server. */
  local?: boolean
}

type Payload = Record<string, any>

const n = (v: unknown) => Number(v ?? 0)

export function itemsFromPayload(items: Payload[], withDiscount: boolean): OrderItemRow[] {
  return items.map((x) => {
    const discount = withDiscount ? n(x.discount) : 0
    return {
      product_id: x.product_id ?? null, product_name: x.product_name, category_id: x.category_id ?? null,
      category_name: x.category_name ?? '', unit_price: n(x.unit_price), qty: n(x.qty), modifiers_total: n(x.modifiers_total),
      modifiers: x.modifiers ?? [], discount, promo_name: withDiscount ? x.promo_name ?? null : null,
      line_total: (n(x.unit_price) + n(x.modifiers_total)) * n(x.qty) - discount, note: x.note ?? '', sent_qty: n(x.sent_qty),
    }
  })
}

export function openOrderFromPayload(p: Payload, cashierName: string): OpenOrder {
  const items = itemsFromPayload(p.items, false)
  const subtotal = items.reduce((a, i) => a + i.line_total, 0)
  return {
    id: p.id, number: p.number, status: 'OPEN', channel_id: p.channel_id ?? null, channel_name: p.channel_name ?? '-',
    customer_name: p.customer_name ?? '', table_no: p.table_no ?? '', note: p.note ?? '', subtotal, total: subtotal,
    created_at: p.created_at, cashier_name: cashierName, device_id: p.device_id ?? null, shift_id: p.shift_id ?? null,
    items, local: true,
  }
}

/** Kembalian diambil dari tunai lebih dulu (sama dengan server). */
export function netPayments(payments: { method: string; amount: number; reference: string }[], total: number) {
  let change = payments.reduce((a, x) => a + x.amount, 0) - total
  const ordered = [...payments].sort((a, b) => (a.method === 'CASH' ? 0 : 1) - (b.method === 'CASH' ? 0 : 1))
  const out = [] as typeof payments
  for (const x of ordered) {
    const reduce = Math.max(0, Math.min(change, x.amount))
    change -= reduce
    if (x.amount - reduce > 0) out.push({ ...x, amount: x.amount - reduce })
  }
  return out
}

/** Detail struk dari payload bayar (bentuk sama dengan fetchOrderDetail). */
export function detailFromPayPayload(p: Payload, cashierName: string, voucherCode: string | null) {
  const paid = (p.payments as { amount: number }[]).reduce((a, x) => a + n(x.amount), 0)
  return {
    order: {
      id: p.id, number: p.number, status: 'PAID', created_at: p.created_at, paid_at: p.paid_at, cashier_name: cashierName,
      channel_name: p.channel_name, table_no: p.table_no ?? '', customer_name: p.customer_name ?? '',
      subtotal: n(p.subtotal), service_charge: n(p.service_charge), tax: n(p.tax), total: n(p.total),
      paid_amount: paid, change_amount: paid - n(p.total), void_reason: null, receipt_token: null, voucher_code: voucherCode,
    },
    items: itemsFromPayload(p.items, true),
    discounts: (p.discounts as Payload[]).map((d) => ({ source: d.source, name: d.name, amount: n(d.amount) })),
    payments: netPayments(p.payments, n(p.total)),
  }
}

/** Ubah open bill menjadi isi keranjang (harga dasar opsi diambil dari katalog). */
export function cartFromOpenOrder(o: OpenOrder, catalog: CatalogData): CartState {
  const optionPrice = new Map(catalog.groups.flatMap((g) => g.options.map((x) => [x.id, x.price] as const)))
  return {
    orderId: o.id, orderNumber: o.number, channelId: o.channel_id, customerName: o.customer_name, tableNo: o.table_no,
    note: o.note, voucherCode: null, createdAt: o.created_at,
    lines: o.items.map((i) => ({
      key: crypto.randomUUID(), productId: i.product_id ?? '', productName: i.product_name, categoryId: i.category_id,
      categoryName: i.category_name, qty: i.qty, note: i.note, sentQty: Math.min(i.sent_qty, i.qty),
      modifiers: i.modifiers.map((m): CartModifier => ({
        optionId: m.option_id ?? '', groupName: m.group_name ?? '', optionName: m.option_name,
        basePrice: m.option_id && optionPrice.has(m.option_id) ? optionPrice.get(m.option_id)! : n(m.price),
      })),
    })),
  }
}
