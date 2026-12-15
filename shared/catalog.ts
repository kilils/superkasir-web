/** Tipe katalog & aturan harga channel (sama dengan CatalogSnapshot di Android). */
import { percentOf, roundUp } from './money'

export interface Category { id: string; name: string; sort_order: number; color: string; is_active: boolean }
export interface Product {
  id: string; category_id: string | null; name: string; description: string; price: number; sku: string; badge: string
  image_url: string | null; is_active: boolean; track_stock: boolean; stock: number; low_stock_threshold: number
  sort_order: number; sold_out: boolean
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
