/** Membentuk data pesanan untuk RPC save_open_order / pay_order. */
import type { PricedCart } from '#shared/cart'
import { pendingKitchenLines } from '#shared/cart'
import { modifierPrice } from '#shared/catalog'
import { localNow } from '#shared/schedule'
import type { PaymentMethod } from './settings'

export interface PaymentInput { method: PaymentMethod; amount: number; reference: string }

/** Awalan nomor: INV{yyMMdd}-{kode perangkat}- (zona waktu toko). */
export function numberPrefix(deviceCode: string, timeZone: string) {
  const d = localNow(timeZone).date.replace(/-/g, '').slice(2)
  return `INV${d}-${deviceCode}-`
}

/** Nomor berikutnya. Online: max(lokal, server)+1. Disimpan di browser untuk mode offline. */
export async function nextOrderNumber(deviceCode: string, timeZone: string): Promise<string> {
  const prefix = numberPrefix(deviceCode, timeZone)
  const key = `sk-seq:${prefix}`
  let last = Number(localStorage.getItem(key) ?? 0)
  try {
    last = Math.max(last, await rpc<number>('last_order_seq', { p_prefix: prefix }))
  } catch { /* offline: pakai hitungan lokal */ }
  const next = last + 1
  localStorage.setItem(key, String(next))
  return prefix + String(next).padStart(4, '0')
}

/** Tiket dapur untuk baris yang belum dikirim. */
export function kitchenTicket(p: PricedCart) {
  const pending = pendingKitchenLines(p.cart.lines)
  if (!pending.length) return null
  return {
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    is_addition: p.cart.lines.some((l) => l.sentQty > 0),
    items: pending.map((l) => ({ name: l.productName, qty: l.qty - l.sentQty, modifiers: l.modifiers.map((m) => m.optionName), note: l.note })),
  }
}

function base(p: PricedCart, id: string, number: string, extra: { deviceId?: string; shiftId?: string | null }) {
  const c = p.cart
  return {
    id, number,
    device_id: extra.deviceId,
    shift_id: extra.shiftId ?? null,
    channel_id: p.channel?.id ?? null,
    channel_name: p.channel?.name ?? '-',
    customer_name: c.customerName,
    table_no: c.tableNo,
    note: c.note,
    created_at: c.createdAt ?? new Date().toISOString(),
  }
}

function items(p: PricedCart, withDiscount: boolean, sentQty: (i: number) => number) {
  return p.lines.map((pl, i) => ({
    product_id: pl.line.productId,
    product_name: pl.line.productName,
    category_id: pl.line.categoryId,
    category_name: pl.line.categoryName,
    unit_price: pl.unitPrice,
    qty: pl.line.qty,
    modifiers_total: pl.modifiersPerUnit,
    modifiers: pl.line.modifiers.map((m) => ({
      option_id: m.optionId, group_name: m.groupName, option_name: m.optionName, price: modifierPrice(m.basePrice, p.channel),
    })),
    discount: withDiscount ? pl.discount : 0,
    promo_name: withDiscount ? pl.promoName : null,
    line_total: pl.gross - (withDiscount ? pl.discount : 0),
    note: pl.line.note,
    sent_qty: sentQty(i),
  }))
}

type Extra = { deviceId?: string; shiftId?: string | null; kitchen?: object | null; sentAll?: boolean }

export function openOrderPayload(p: PricedCart, id: string, number: string, extra: Extra) {
  const sent = (i: number) => (extra.kitchen || extra.sentAll ? p.cart.lines[i]?.qty : p.cart.lines[i]?.sentQty) ?? 0
  return { ...base(p, id, number, extra), items: items(p, false, sent), kitchen: extra.kitchen ?? null }
}

export function payPayload(p: PricedCart, id: string, number: string, payments: PaymentInput[],
  extra: Extra) {
  const r = p.result
  const sent = (i: number) => (extra.kitchen || extra.sentAll ? p.cart.lines[i]?.qty : p.cart.lines[i]?.sentQty) ?? 0
  return {
    ...base(p, id, number, extra),
    items: items(p, true, sent),
    subtotal: r.subtotal,
    promo_discount: r.promoDiscount,
    voucher_id: r.voucherApplied ? p.voucher?.id ?? null : null,
    voucher_discount: r.voucherDiscount,
    service_charge: r.serviceCharge,
    tax: r.tax,
    total: r.total,
    discounts: r.discounts.map((d) => ({ source: d.source, ref_id: d.refId, name: d.name, amount: d.amount })),
    payments: payments.filter((x) => x.amount > 0).map((x) => ({ method: x.method, amount: x.amount, reference: x.reference.trim() })),
    paid_at: new Date().toISOString(),
    kitchen: extra.kitchen ?? null,
  }
}
