/** Keranjang & penghargaan (CartPricer) — dipakai kasir online maupun offline. */
import { calculate, EMPTY_RESULT, type PricingResult, type PromoRule, type TaxConfig, type VoucherRule } from './pricing'
import { modifierPrice, priceFor, type CatalogData, type Channel } from './catalog'
import { isScheduleActive, type LocalNow } from './schedule'

export interface CartModifier { optionId: string; groupName: string; optionName: string; basePrice: number }

export interface CartLine {
  key: string
  productId: string
  productName: string
  categoryId: string | null
  categoryName: string
  qty: number
  modifiers: CartModifier[]
  note: string
  /** Jumlah yang sudah dikirim ke dapur. */
  sentQty: number
}

export interface CartState {
  orderId: string | null
  orderNumber: string | null
  channelId: string | null
  lines: CartLine[]
  customerName: string
  tableNo: string
  note: string
  voucherCode: string | null
  createdAt: string | null
}

export const emptyCart = (channelId: string | null = null): CartState => ({
  orderId: null, orderNumber: null, channelId, lines: [], customerName: '', tableNo: '', note: '', voucherCode: null, createdAt: null,
})

export function sameLine(a: Omit<CartLine, 'key' | 'qty' | 'sentQty'>, b: Omit<CartLine, 'key' | 'qty' | 'sentQty'>) {
  const ids = (l: typeof a) => l.modifiers.map((m) => m.optionId).sort().join(',')
  return a.productId === b.productId && a.note === b.note && ids(a) === ids(b)
}

export interface PricedLine {
  line: CartLine
  unitPrice: number
  modifiersPerUnit: number
  gross: number
  discount: number
  promoName: string | null
  net: number
}

export interface PricedCart {
  cart: CartState
  channel: Channel | null
  lines: PricedLine[]
  result: PricingResult
  voucher: VoucherRule | null
}

export function priceCart(
  cart: CartState, cat: CatalogData, promos: PromoRule[], voucher: VoucherRule | null, tax: TaxConfig, now: LocalNow,
): PricedCart {
  const channel = cat.channels.find((c) => c.id === cart.channelId) ?? null
  const byId = new Map(cat.products.map((p) => [p.id, p]))
  const priceLines = cart.lines.map((l) => {
    const product = byId.get(l.productId)
    const unit = product ? priceFor(cat, product, channel) : 0
    const mods = l.modifiers.reduce((a, m) => a + modifierPrice(m.basePrice, channel), 0)
    return { key: l.key, productId: l.productId, categoryId: l.categoryId, unitPrice: unit, modifiersPerUnit: mods, qty: l.qty }
  })
  const result = cart.lines.length ? calculate(priceLines, channel?.id ?? null, promos, voucher, tax, now) : EMPTY_RESULT
  const byKey = new Map(result.lines.map((r) => [r.key, r]))
  const lines = cart.lines.map((l, i) => {
    const p = priceLines[i]!
    const r = byKey.get(l.key)
    const gross = (p.unitPrice + p.modifiersPerUnit) * p.qty
    const discount = r?.discount ?? 0
    return { line: l, unitPrice: p.unitPrice, modifiersPerUnit: p.modifiersPerUnit, gross, discount, promoName: r?.promoName ?? null, net: gross - discount }
  })
  return { cart, channel, lines, result, voucher }
}

/** Baris yang belum dikirim ke dapur (untuk tiket dapur/tiket tambahan). */
export function pendingKitchenLines(lines: CartLine[]) {
  return lines.filter((l) => l.qty > l.sentQty)
}

/** Label promo aktif per menu (untuk kartu menu). */
export function promoLabels(cat: CatalogData, rules: PromoRule[], channelId: string | null, now: LocalNow): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rules) {
    if (!isScheduleActive(r.schedule ?? {}, now)) continue
    if (r.channelIds?.length && (channelId == null || !r.channelIds.includes(channelId))) continue
    let ids: string[] = []
    if (r.type === 'BUY_X_GET_Y') ids = r.buyProductId ? [r.buyProductId] : []
    else if (r.scope === 'PRODUCT') ids = r.targetIds ?? []
    else if (r.scope === 'CATEGORY') ids = cat.products.filter((p) => p.category_id && r.targetIds?.includes(p.category_id)).map((p) => p.id)
    for (const id of ids) if (!out.has(id)) out.set(id, r.name)
  }
  return out
}

/** Harga spesial yang berlaku untuk menu (promo harga spesial tanpa minimal belanja). */
export function specialPriceFor(product: { id: string; category_id: string | null }, base: number, rules: PromoRule[], channelId: string | null, now: LocalNow): number | null {
  const prices = rules.filter((r) => r.type === 'SPECIAL_PRICE' && isScheduleActive(r.schedule ?? {}, now)
    && (!r.channelIds?.length || (channelId != null && r.channelIds.includes(channelId))) && !(r.minPurchase ?? 0)
    && ((r.scope === 'PRODUCT' && r.targetIds?.includes(product.id)) || (r.scope === 'CATEGORY' && product.category_id != null && r.targetIds?.includes(product.category_id))))
    .map((r) => r.specialPrice).filter((p): p is number => p != null && p < base)
  return prices.length ? Math.min(...prices) : null
}
