import { formatPercent, formatRp } from '#shared/money'
import type { CatalogData } from '#shared/catalog'

export const PROMO_TYPES = {
  PERCENT: { label: 'Diskon Persen', description: 'Potongan % dari harga' },
  AMOUNT: { label: 'Diskon Nominal', description: 'Potongan Rupiah tetap' },
  SPECIAL_PRICE: { label: 'Harga Spesial', description: 'Item jadi harga tertentu' },
  BUY_X_GET_Y: { label: 'Beli X Gratis Y', description: 'Gratis item jika beli sejumlah item' },
} as const
export type PromoType = keyof typeof PROMO_TYPES
export const PROMO_SCOPES = { ORDER: 'Seluruh transaksi', CATEGORY: 'Kategori tertentu', PRODUCT: 'Menu tertentu' } as const
export type PromoScope = keyof typeof PROMO_SCOPES

export interface PromoForm {
  id?: string; name: string; description: string; type: PromoType; scope: PromoScope; value: number; special_price: number | null
  min_purchase: number; max_discount: number | null; start_date: string | null; end_date: string | null; days_mask: number
  start_minute: number | null; end_minute: number | null; channel_ids: string[]; target_ids: string[]
  buy_product_id: string | null; buy_qty: number; get_product_id: string | null; get_qty: number; is_active: boolean
  /** Cabang tempat promo berlaku; kosong = semua cabang. */
  branch_ids?: string[]
}

export function describePromo(p: PromoForm, cat: CatalogData): string {
  const pn = (id: string | null) => cat.products.find((x) => x.id === id)?.name ?? '?'
  let target = 'seluruh transaksi'
  if (p.scope === 'CATEGORY') target = p.target_ids.map((id) => cat.categories.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || 'kategori -'
  if (p.scope === 'PRODUCT') {
    const names = p.target_ids.map((id) => cat.products.find((x) => x.id === id)?.name).filter(Boolean) as string[]
    target = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2} menu` : names.join(', ') || 'menu -'
  }
  const base = p.type === 'PERCENT' ? `Diskon ${formatPercent(Number(p.value))} ${target}`
    : p.type === 'AMOUNT' ? `Potongan ${formatRp(Number(p.value))}${p.scope === 'ORDER' ? '' : `/item ${target}`}`
      : p.type === 'SPECIAL_PRICE' ? `${target} jadi ${formatRp(Number(p.special_price ?? 0))}`
        : `Beli ${p.buy_qty} ${pn(p.buy_product_id)}, gratis ${p.get_qty} ${pn(p.get_product_id)}`
  const extra = [p.min_purchase > 0 ? `min. ${formatRp(Number(p.min_purchase))}` : '', p.max_discount ? `maks. ${formatRp(Number(p.max_discount))}` : ''].filter(Boolean)
  return extra.length ? `${base} (${extra.join(', ')})` : base
}

export function validatePromo(p: PromoForm): string | null {
  if (!p.name.trim()) return 'Nama promo wajib diisi'
  if (p.type === 'PERCENT' && (p.value <= 0 || p.value > 100)) return 'Persentase diskon harus 1-100'
  if (p.type === 'AMOUNT' && p.value <= 0) return 'Nominal potongan wajib diisi'
  if (p.type === 'SPECIAL_PRICE' && !(Number(p.special_price) > 0)) return 'Harga spesial wajib diisi'
  if (p.type === 'BUY_X_GET_Y' && (!p.buy_product_id || !p.get_product_id)) return 'Pilih menu yang dibeli & yang gratis'
  if (p.type !== 'BUY_X_GET_Y' && p.scope !== 'ORDER' && !p.target_ids.length) return 'Pilih minimal satu target'
  if (p.start_date && p.end_date && p.end_date < p.start_date) return 'Tanggal berakhir sebelum tanggal mulai'
  if (p.days_mask === 0) return 'Pilih minimal satu hari'
  return null
}

export const minuteToTime = (m: number | null) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
export const timeToMinute = (t: string) => { const [h, m] = t.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0) }
