/** Bahan baku: satuan, tampilan jumlah, HPP resep & rata-rata tertimbang (sama dengan hitungan database). */

export type Unit = 'g' | 'ml' | 'pcs'
export const UNITS: { v: Unit; label: string; hint: string }[] = [
  { v: 'g', label: 'gram', hint: 'tepung, gula, ayam, bumbu' },
  { v: 'ml', label: 'ml', hint: 'minyak, susu, sirup' },
  { v: 'pcs', label: 'pcs', hint: 'telur, roti, kemasan' },
]

export interface Ingredient {
  id: string; name: string; unit: Unit; pack_name: string; pack_size: number | null; low_stock: number; is_active: boolean
}
/** Bahan + nilai di satu cabang. */
export interface IngredientStock extends Ingredient { stock: number; avg_cost: number }
export interface RecipeLine { ingredient_id: string; qty: number }

const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 })
const cf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 })

/** "1.250 g" */
export const fmtQty = (n: number, unit: string) => `${nf.format(Number(n) || 0)} ${unit}`

/** "2.500 g (2,5 kg)" bila bahan punya kemasan. */
export function fmtStock(n: number, ing: Pick<Ingredient, 'unit' | 'pack_name' | 'pack_size'>): string {
  const base = fmtQty(n, ing.unit)
  if (!ing.pack_size || !ing.pack_name || Math.abs(n) < ing.pack_size) return base
  return `${base} (${nf.format(Math.round((n / ing.pack_size) * 100) / 100)} ${ing.pack_name})`
}

/** Harga per satuan dasar: "Rp25/g", desimal bila kecil. */
export function fmtUnitCost(avg: number, unit: string): string {
  return `Rp${cf.format(Number(avg) || 0)}/${unit}`
}

/** Harga rata-rata tertimbang setelah pembelian (stok minus dihitung 0). */
export function weightedAvg(stock: number, avg: number, qty: number, cost: number): number {
  const base = Math.max(Number(stock) || 0, 0)
  if (base + qty <= 0) return Number(avg) || 0
  return Math.round(((base * (Number(avg) || 0) + cost) / (base + qty)) * 10000) / 10000
}

/** HPP 1 porsi dari resep (harga rata-rata cabang). */
export function recipeCost(lines: RecipeLine[], avgById: Map<string, number>): number {
  return lines.reduce((a, l) => a + Number(l.qty) * (avgById.get(l.ingredient_id) ?? 0), 0)
}

/** Sisa porsi dari stok bahan (null bila tanpa resep). */
export function portionsFrom(lines: RecipeLine[], stockById: Map<string, number>): number | null {
  if (!lines.length) return null
  return Math.max(0, Math.floor(Math.min(...lines.map((l) => (stockById.get(l.ingredient_id) ?? 0) / Number(l.qty)))))
}

/** Margin kotor dalam persen dari harga jual (null bila harga 0). */
export function marginPercent(price: number, cost: number): number | null {
  if (!price) return null
  return Math.round(((price - cost) / price) * 1000) / 10
}

/** Jumlah satuan dasar dari isian kemasan atau satuan dasar. */
export function toBaseQty(qty: number, usePack: boolean, packSize: number | null): number {
  const q = Number(qty) || 0
  return usePack && packSize ? Math.round(q * packSize * 1000) / 1000 : q
}
