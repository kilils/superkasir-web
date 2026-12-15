import { defineStore } from 'pinia'
import type { CatalogData, Category, Channel, GroupWithOptions, ModifierOption, Product } from '#shared/catalog'
import type { PromoRule, VoucherRule } from '#shared/pricing'

interface PromoRow {
  id: string; name: string; type: PromoRule['type']; scope: PromoRule['scope']; value: number; special_price: number | null
  min_purchase: number; max_discount: number | null; start_date: string | null; end_date: string | null; days_mask: number
  start_minute: number | null; end_minute: number | null; channel_ids: string[]; target_ids: string[]
  buy_product_id: string | null; buy_qty: number; get_product_id: string | null; get_qty: number; is_active: boolean
}
interface VoucherRow {
  id: string; code: string; name: string; type: VoucherRule['type']; value: number; min_purchase: number; max_discount: number | null
  start_date: string | null; end_date: string | null; days_mask: number; quota: number | null; used_count: number
  stackable: boolean; is_active: boolean
}

const num = (v: unknown) => (v == null ? v : Number(v)) as number

export const useCatalog = defineStore('catalog', {
  state: () => ({
    data: { categories: [], products: [], channels: [], channelPrices: {}, groups: [], productGroups: {} } as CatalogData,
    promos: [] as PromoRow[],
    loaded: false,
    loading: false,
  }),
  getters: {
    activeChannels: (s) => s.data.channels.filter((c) => c.is_active),
    activeCategories: (s) => s.data.categories.filter((c) => c.is_active),
    productById: (s) => new Map(s.data.products.map((p) => [p.id, p])),
    categoryById: (s) => new Map(s.data.categories.map((c) => [c.id, c])),
    promoRules(s): PromoRule[] {
      const names = new Map(s.data.products.map((p) => [p.id, p.name]))
      return s.promos.filter((p) => p.is_active).map((p) => ({
        id: p.id, name: p.name, type: p.type, scope: p.scope, value: num(p.value), specialPrice: num(p.special_price),
        minPurchase: num(p.min_purchase), maxDiscount: num(p.max_discount),
        schedule: { startDate: p.start_date, endDate: p.end_date, daysMask: p.days_mask, startMinute: p.start_minute, endMinute: p.end_minute },
        channelIds: p.channel_ids ?? [], targetIds: p.target_ids ?? [],
        buyProductId: p.buy_product_id, buyProductName: p.buy_product_id ? names.get(p.buy_product_id) : null, buyQty: p.buy_qty,
        getProductId: p.get_product_id, getProductName: p.get_product_id ? names.get(p.get_product_id) : null, getQty: p.get_qty,
      }))
    },
  },
  actions: {
    async load() {
      const sb = useSupabase()
      this.loading = true
      try {
        const q = <T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>) =>
          Promise.resolve(p).then((r) => { if (r.error) throw new Error(r.error.message); return r.data as T })
        const [categories, products, channels, prices, groups, options, links, promos] = await Promise.all([
          q<Category[]>(sb.from('categories').select('id, name, sort_order, color, is_active').order('sort_order')),
          q<Product[]>(sb.from('products').select('id, category_id, name, description, price, sku, badge, image_url, is_active, track_stock, stock, low_stock_threshold, sort_order, sold_out').order('sort_order')),
          q<Channel[]>(sb.from('channels').select('id, name, markup_percent, round_to, is_active, sort_order').order('sort_order')),
          q<{ product_id: string; channel_id: string; price: number }[]>(sb.from('product_channel_prices').select('product_id, channel_id, price')),
          q<Omit<GroupWithOptions, 'options'>[]>(sb.from('modifier_groups').select('id, name, min_select, max_select, sort_order, is_active').order('sort_order')),
          q<ModifierOption[]>(sb.from('modifier_options').select('id, group_id, name, price, sort_order, is_active').order('sort_order')),
          q<{ product_id: string; group_id: string; sort_order: number }[]>(sb.from('product_modifier_groups').select('product_id, group_id, sort_order').order('sort_order')),
          q<PromoRow[]>(sb.from('promos').select('*')),
        ])
        const productGroups: Record<string, string[]> = {}
        for (const l of links) (productGroups[l.product_id] ??= []).push(l.group_id)
        this.data = {
          categories,
          products: products.map((p) => ({ ...p, price: num(p.price) })),
          channels: channels.map((c) => ({ ...c, markup_percent: num(c.markup_percent), round_to: num(c.round_to) })),
          channelPrices: Object.fromEntries(prices.map((p) => [`${p.product_id}:${p.channel_id}`, num(p.price)])),
          groups: groups.map((g) => ({ ...g, options: options.filter((o) => o.group_id === g.id).map((o) => ({ ...o, price: num(o.price) })) })),
          productGroups,
        }
        this.promos = promos
        this.loaded = true
      } finally {
        this.loading = false
      }
    },
    /** Cari voucher berdasarkan kode (tidak peka huruf besar/kecil). */
    async findVoucher(code: string): Promise<VoucherRule | null> {
      const { data, error } = await useSupabase().from('vouchers').select('*').eq('code', code.trim().toUpperCase()).maybeSingle<VoucherRow>()
      if (error) throw new Error(error.message)
      if (!data) return null
      return {
        id: data.id, code: data.code, name: data.name, type: data.type, value: num(data.value), minPurchase: num(data.min_purchase),
        maxDiscount: num(data.max_discount), quota: data.quota, usedCount: data.used_count, stackable: data.stackable, isActive: data.is_active,
        schedule: { startDate: data.start_date, endDate: data.end_date, daysMask: data.days_mask },
      }
    },
  },
})
