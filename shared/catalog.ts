/** Tipe katalog & aturan harga channel (sama dengan CatalogSnapshot di Android). */
import { percentOf, roundUp } from './money'

export interface Category { id: string; name: string; sort_order: number; color: string; is_active: boolean }
export interface Product {
  id: string; category_id: string | null; name: string; description: string; price: number; sku: string; badge: string
  image_url: string | null; is_active: boolean; track_stock: boolean; low_stock_threshold: number; sort_order: number
  /** Nilai di cabang kerja: stok, habis, tampil. `price` = harga cabang bila diatur, selain itu harga pusat. */
  stock: number; sold_out: boolean; is_available?: boolean
  /** Sisa porsi dari stok bahan (menu dengan resep), null = tanpa resep. */
  portions?: number | null
  /** Harga pusat & harga khusus cabang (null = ikut pusat). */
  base_price?: number; branch_price?: number | null
}

/** Baris menu per cabang (tabel product_branches). */
export interface ProductBranch {
  product_id: string; branch_id: string; price: number | null; is_available: boolean; stock: number; sold_out: boolean
  portions?: number | null
}

/** Gabungkan menu pusat dengan nilai cabang. */
export function withBranch<P extends Omit<Product, 'stock' | 'sold_out'>>(p: P, b: ProductBranch | undefined): P & Product {
  const base = Number(p.base_price ?? p.price)
  const bp = b?.price == null ? null : Number(b.price)
  return { ...p, base_price: base, branch_price: bp, price: bp ?? base, stock: b?.stock ?? 0, sold_out: b?.sold_out ?? false,
    is_available: b?.is_available ?? true, portions: b?.portions ?? null } as P & Product
}
export interface Channel { id: string; name: string; markup_percent: number; round_to: number; is_active: boolean; sort_order: number }
export interface ModifierGroup { id: string; name: string; min_select: number; max_select: number; sort_order: number; is_active: boolean }
export interface ModifierOption { id: string; group_id: string; name: string; price: number; sort_order: number; is_active: boolean }
export interface GroupWithOptions extends ModifierGroup { options: ModifierOption[] }

export function applyMarkup(price: number, channel: Pick<Channel, 'markup_percent' | 'round_to'>): number {
  if (Number(channel.markup_percent) <= 0 || price === 0) return price
  const raised = price + percentOf(price, Number(channel.markup_percent))
  return roundUp(raised, Number(channel.round_to))
}

export interface CatalogData {
  categories: Category[]
  products: Product[]
  channels: Channel[]
  /** key `${productId}:${channelId}` -> harga khusus channel */
  channelPrices: Record<string, number>
  groups: GroupWithOptions[]
  /** productId -> daftar groupId berurutan */
  productGroups: Record<string, string[]>
}

export function priceFor(cat: CatalogData, product: Pick<Product, 'id' | 'price'>, channel: Channel | null | undefined): number {
  if (!channel) return product.price
  const special = cat.channelPrices[`${product.id}:${channel.id}`]
  if (special != null) return special
  return applyMarkup(product.price, channel)
}

export function modifierPrice(base: number, channel: Channel | null | undefined): number {
  return channel ? applyMarkup(base, channel) : base
}

/** Grup add-on aktif untuk menu (grup nonaktif disembunyikan dari semua menu). */
export function groupsFor(cat: CatalogData, productId: string): GroupWithOptions[] {
  const byId = new Map(cat.groups.map((g) => [g.id, g]))
  return (cat.productGroups[productId] ?? [])
    .map((id) => byId.get(id))
    .filter((g): g is GroupWithOptions => !!g && g.is_active)
    .map((g) => ({ ...g, options: g.options.filter((o) => o.is_active) }))
    .filter((g) => g.options.length > 0)
}
