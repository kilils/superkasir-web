/**
 * Mesin perhitungan harga — port langsung dari PricingEngine.kt (Android) agar hasilnya identik.
 *
 *  1. Subtotal = Σ (harga menu + add-on) × qty
 *  2. Promo "Beli X Gratis Y" -> potongan pada item gratis.
 *  3. Promo per item (diskon %/nominal/harga spesial) -> tiap baris 1 promo terbaik; batas maks per promo.
 *  4. Promo seluruh transaksi -> 1 yang paling menguntungkan.
 *  5. Voucher. Jika tidak boleh digabung dan ada promo, dipilih yang paling hemat untuk pelanggan.
 *  6. Service dari (subtotal - diskon), pajak dari (subtotal - diskon + service).
 */
import { formatRp, percentOf } from './money'
import { describeSchedule, isScheduleActive, type LocalNow, type Schedule } from './schedule'

export type PromoType = 'PERCENT' | 'AMOUNT' | 'SPECIAL_PRICE' | 'BUY_X_GET_Y'
export type PromoScope = 'ORDER' | 'CATEGORY' | 'PRODUCT'
export type VoucherType = 'PERCENT' | 'AMOUNT'

export interface PriceLine {
  key: string
  productId: string
  categoryId: string | null
  /** Harga satuan menu sesuai channel (tanpa add-on). */
  unitPrice: number
  /** Total add-on per porsi. */
  modifiersPerUnit: number
  qty: number
}

export const lineGross = (l: PriceLine) => (l.unitPrice + l.modifiersPerUnit) * l.qty

export interface PromoRule {
  id: string
  name: string
  type: PromoType
  scope: PromoScope
  value?: number
  specialPrice?: number | null
  minPurchase?: number
  maxDiscount?: number | null
  schedule?: Schedule
  channelIds?: string[]
  targetIds?: string[]
  buyProductId?: string | null
  buyProductName?: string | null
  buyQty?: number
  getProductId?: string | null
  getProductName?: string | null
  getQty?: number
}

export interface VoucherRule {
  id: string
  code: string
  name: string
  type: VoucherType
  value: number
  minPurchase?: number
  maxDiscount?: number | null
  schedule?: Schedule
  quota?: number | null
  usedCount?: number
  stackable?: boolean
  isActive?: boolean
}

export interface TaxConfig {
  serviceEnabled?: boolean
  servicePercent?: number
  taxEnabled?: boolean
  taxPercent?: number
  taxName?: string
}

export interface LineResult {
  key: string
  gross: number
  discount: number
  promoName: string | null
}

export type DiscountSource = 'PROMO' | 'VOUCHER'
export interface AppliedDiscount {
  source: DiscountSource
  refId: string
  name: string
  amount: number
}

export interface PricingResult {
  lines: LineResult[]
  subtotal: number
  discounts: AppliedDiscount[]
  voucherApplied: boolean
  voucherMessage: string | null
  serviceCharge: number
  tax: number
  total: number
  hints: string[]
  promoDiscount: number
  voucherDiscount: number
  totalDiscount: number
}

export const EMPTY_RESULT: PricingResult = {
  lines: [], subtotal: 0, discounts: [], voucherApplied: false, voucherMessage: null,
  serviceCharge: 0, tax: 0, total: 0, hints: [], promoDiscount: 0, voucherDiscount: 0, totalDiscount: 0,
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const channelOk = (p: PromoRule, channelId: string | null) =>
  !p.channelIds?.length || (channelId != null && p.channelIds.includes(channelId))

export function calculate(
  lines: PriceLine[],
  channelId: string | null,
  promos: PromoRule[],
  voucher: VoucherRule | null,
  tax: TaxConfig,
  now: LocalNow,
): PricingResult {
  if (lines.length === 0) return EMPTY_RESULT
  const subtotal = sum(lines.map(lineGross))
  const scheduled = promos.filter((p) => isScheduleActive(p.schedule ?? {}, now) && channelOk(p, channelId))
  const active = scheduled.filter((p) => subtotal >= (p.minPurchase ?? 0))

  const promoCalc = applyPromos(lines, active, subtotal)
  const hints = buildHints(lines, scheduled, subtotal)

  let lineDiscounts = promoCalc.lineDiscounts
  let discounts = [...promoCalc.discounts]
  let voucherApplied = false
  let voucherMessage: string | null = null

  if (voucher) {
    const error = validateVoucher(voucher, subtotal, now)
    if (error) {
      voucherMessage = error
    } else {
      const promoTotal = sum(discounts.map((d) => d.amount))
      const vd = (amount: number): AppliedDiscount => ({ source: 'VOUCHER', refId: voucher.id, name: `Voucher ${voucher.code}`, amount })
      if ((voucher.stackable ?? true) || promoTotal === 0) {
        const amount = voucherAmount(voucher, subtotal - promoTotal)
        if (amount > 0) {
          discounts.push(vd(amount))
          voucherApplied = true
        } else voucherMessage = 'Voucher tidak memberi potongan'
      } else {
        const alone = voucherAmount(voucher, subtotal)
        if (alone > promoTotal) {
          lineDiscounts = new Map()
          discounts = [vd(alone)]
          voucherApplied = true
          voucherMessage = 'Voucher tidak bisa digabung promo, promo dinonaktifkan karena voucher lebih hemat'
        } else {
          voucherMessage = 'Voucher tidak bisa digabung promo, promo yang berjalan lebih hemat'
        }
      }
    }
  }

  const totalDiscount = Math.min(subtotal, sum(discounts.map((d) => d.amount)))
  const after = subtotal - totalDiscount
  const service = tax.serviceEnabled ? percentOf(after, tax.servicePercent ?? 0) : 0
  const taxAmount = tax.taxEnabled ? percentOf(after + service, tax.taxPercent ?? 0) : 0
  const promoDiscount = sum(discounts.filter((d) => d.source === 'PROMO').map((d) => d.amount))
  const voucherDiscount = sum(discounts.filter((d) => d.source === 'VOUCHER').map((d) => d.amount))

  return {
    lines: lines.map((l) => {
      const d = lineDiscounts.get(l.key)
      return { key: l.key, gross: lineGross(l), discount: d?.[0] ?? 0, promoName: d?.[1] ?? null }
    }),
    subtotal,
    discounts,
    voucherApplied,
    voucherMessage,
    serviceCharge: service,
    tax: taxAmount,
    total: after + service + taxAmount,
    hints,
    promoDiscount,
    voucherDiscount,
    totalDiscount: promoDiscount + voucherDiscount,
  }
}

export function validateVoucher(v: VoucherRule, subtotal: number, now: LocalNow): string | null {
  if (v.isActive === false) return 'Voucher tidak aktif'
  if (!isScheduleActive(v.schedule ?? {}, now)) return `Voucher tidak berlaku saat ini (${describeSchedule(v.schedule ?? {})})`
  if (v.quota != null && (v.usedCount ?? 0) >= v.quota) return 'Kuota voucher sudah habis'
  if (subtotal < (v.minPurchase ?? 0)) return `Minimal belanja ${formatRp(v.minPurchase ?? 0)}`
  return null
}

export function voucherAmount(v: VoucherRule, base: number): number {
  if (base <= 0) return 0
  let amt = v.type === 'PERCENT' ? percentOf(base, v.value) : Math.trunc(v.value)
  if (v.maxDiscount != null && v.maxDiscount > 0) amt = Math.min(amt, v.maxDiscount)
  return Math.min(amt, base)
}

function applyPromos(lines: PriceLine[], promos: PromoRule[], subtotal: number) {
  const assigned = new Map<string, [number, PromoRule]>()
  const locked = new Set<string>()

  // 1. Beli X Gratis Y
  for (const p of promos.filter((x) => x.type === 'BUY_X_GET_Y')) {
    const buyId = p.buyProductId, getId = p.getProductId
    const buyQty = p.buyQty ?? 1, getQty = p.getQty ?? 1
    if (!buyId || !getId || buyQty <= 0 || getQty <= 0) continue
    const getLines = lines.filter((l) => l.productId === getId && !locked.has(l.key))
    if (getLines.length === 0) continue
    let freeUnits: number
    if (buyId === getId) {
      const qty = sum(getLines.map((l) => l.qty))
      freeUnits = Math.floor(qty / (buyQty + getQty)) * getQty
    } else {
      const bought = sum(lines.filter((l) => l.productId === buyId).map((l) => l.qty))
      freeUnits = Math.min(sum(getLines.map((l) => l.qty)), Math.floor(bought / buyQty) * getQty)
    }
    if (freeUnits <= 0) continue
    let remaining = freeUnits
    for (const l of [...getLines].sort((a, b) => a.unitPrice - b.unitPrice)) {
      if (remaining <= 0) break
      const units = Math.min(remaining, l.qty)
      assigned.set(l.key, [units * l.unitPrice, p])
      locked.add(l.key)
      remaining -= units
    }
    if (buyId === getId) lines.filter((l) => l.productId === buyId).forEach((l) => locked.add(l.key))
  }

  // 2. Promo per item: tiap baris ambil yang terbaik
  const itemPromos = promos.filter((p) => p.type !== 'BUY_X_GET_Y' && p.scope !== 'ORDER')
  for (const l of lines) {
    if (locked.has(l.key)) continue
    let best: [number, PromoRule] | null = null
    for (const p of itemPromos) {
      const targets = p.targetIds ?? []
      const match = p.scope === 'PRODUCT' ? targets.includes(l.productId)
        : p.scope === 'CATEGORY' ? l.categoryId != null && targets.includes(l.categoryId) : false
      if (!match) continue
      const base = l.unitPrice * l.qty
      let d = 0
      if (p.type === 'PERCENT') d = percentOf(base, p.value ?? 0)
      else if (p.type === 'AMOUNT') d = Math.min(Math.trunc(p.value ?? 0), l.unitPrice) * l.qty
      else if (p.type === 'SPECIAL_PRICE') d = Math.max(0, l.unitPrice - (p.specialPrice ?? l.unitPrice)) * l.qty
      if (d > 0 && (best == null || d > best[0])) best = [d, p]
    }
    if (best) assigned.set(l.key, best)
  }

  // 3. Batas maksimal potongan per promo (dibagi proporsional)
  const byPromo = new Map<string, [string, [number, PromoRule]][]>()
  for (const e of assigned.entries()) {
    const id = e[1][1].id
    if (!byPromo.has(id)) byPromo.set(id, [])
    byPromo.get(id)!.push(e)
  }
  const finalLine = new Map<string, [number, string]>()
  const discounts: AppliedDiscount[] = []
  for (const entries of byPromo.values()) {
    const promo = entries[0]![1][1]
    const raw = sum(entries.map((e) => e[1][0]))
    const cap = promo.maxDiscount != null && promo.maxDiscount > 0 ? promo.maxDiscount : null
    const total = cap != null ? Math.min(raw, cap) : raw
    let allocated = 0
    entries.forEach((e, i) => {
      const share = i === entries.length - 1 ? total - allocated : raw === 0 ? 0 : Math.floor((e[1][0] * total) / raw)
      allocated += share
      finalLine.set(e[0], [share, promo.name])
    })
    if (total > 0) discounts.push({ source: 'PROMO', refId: promo.id, name: promo.name, amount: total })
  }

  // 4. Promo seluruh transaksi: pilih satu yang terbaik
  const afterLine = subtotal - sum([...finalLine.values()].map((v) => v[0]))
  let orderBest: [number, PromoRule] | null = null
  for (const p of promos.filter((x) => x.scope === 'ORDER' && (x.type === 'PERCENT' || x.type === 'AMOUNT'))) {
    let d = p.type === 'PERCENT' ? percentOf(afterLine, p.value ?? 0) : Math.trunc(p.value ?? 0)
    if (p.maxDiscount != null && p.maxDiscount > 0) d = Math.min(d, p.maxDiscount)
    d = Math.min(d, afterLine)
    if (d > 0 && (orderBest == null || d > orderBest[0])) orderBest = [d, p]
  }
  if (orderBest) discounts.push({ source: 'PROMO', refId: orderBest[1].id, name: orderBest[1].name, amount: orderBest[0] })
  return { lineDiscounts: finalLine, discounts }
}

function buildHints(lines: PriceLine[], promos: PromoRule[], subtotal: number): string[] {
  const hints: string[] = []
  for (const p of promos) {
    if (p.type === 'BUY_X_GET_Y') {
      const buyId = p.buyProductId, getId = p.getProductId
      const bq = p.buyQty ?? 1, gq = p.getQty ?? 1
      if (!buyId || !getId || subtotal < (p.minPurchase ?? 0)) continue
      const buyQty = sum(lines.filter((l) => l.productId === buyId).map((l) => l.qty))
      const getQty = sum(lines.filter((l) => l.productId === getId).map((l) => l.qty))
      if (buyId !== getId) {
        const entitled = Math.floor(buyQty / bq) * gq
        if (entitled > getQty) hints.push(`${p.name}: tambahkan ${entitled - getQty} ${p.getProductName ?? 'item'} (gratis)`)
        else if (buyQty >= 1 && buyQty < bq) hints.push(`${p.name}: beli ${bq - buyQty} ${p.buyProductName ?? 'item'} lagi untuk dapat gratis`)
      } else if (buyQty > 0) {
        const set = bq + gq
        const rem = buyQty % set
        if (rem >= bq) hints.push(`${p.name}: tambahkan ${set - rem} ${p.getProductName ?? 'item'} lagi (gratis)`)
      }
    } else if ((p.minPurchase ?? 0) > 0 && subtotal < (p.minPurchase ?? 0)) {
      const t = p.targetIds ?? []
      const relevant = p.scope === 'ORDER' ? true
        : p.scope === 'PRODUCT' ? lines.some((l) => t.includes(l.productId))
        : lines.some((l) => l.categoryId != null && t.includes(l.categoryId))
      if (relevant) hints.push(`${p.name}: belanja ${formatRp((p.minPurchase ?? 0) - subtotal)} lagi untuk dapat promo`)
    }
  }
  return hints
}
