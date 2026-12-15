import { defineStore } from 'pinia'
import type { CatalogData, Category, Channel, GroupWithOptions, ModifierOption, Product } from '#shared/catalog'
import type { PromoRule, VoucherRule } from '#shared/pricing'
import { kvGet, kvSet } from '~/utils/idb'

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
    vouchers: [] as VoucherRow[],
    /** Data dari salinan lokal (mode offline). */
    fromCache: false,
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
        const q = sbQuery
        const [categories, products, channels, prices, groups, options, links, promos, vouchers] = await Promise.all([
          q<Category[]>(sb.from('categories').select('id, name, sort_order, color, is_active').order('sort_order')),
          q<Product[]>(sb.from('products').select('id, category_id, name, description, price, sku, badge, image_url, is_active, track_stock, stock, low_stock_threshold, sort_order, sold_out').order('sort_order')),
          q<Channel[]>(sb.from('channels').select('id, name, markup_percent, round_to, is_active, sort_order').order('sort_order')),
          q<{ product_id: string; channel_id: string; price: number }[]>(sb.from('product_channel_prices').select('product_id, channel_id, price')),
          q<Omit<GroupWithOptions, 'options'>[]>(sb.from('modifier_groups').select('id, name, min_select, max_select, sort_order, is_active').order('sort_order')),
          q<ModifierOption[]>(sb.from('modifier_options').select('id, group_id, name, price, sort_order, is_active').order('sort_order')),
          q<{ product_id: string; group_id: string; sort_order: number }[]>(sb.from('product_modifier_groups').select('product_id, group_id, sort_order').order('sort_order')),
          q<PromoRow[]>(sb.from('promos').select('*')),
          q<VoucherRow[]>(sb.from('vouchers').select('*')),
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
        this.vouchers = vouchers
        this.loaded = true
        this.fromCache = false
        await kvSet('catalog', { data: this.data, promos, vouchers, savedAt: new Date().toISOString() })
      } catch (e) {
        // Offline: pakai salinan katalog terakhir di perangkat ini.
        const cached = isNetworkError(e) ? await kvGet<{ data: CatalogData; promos: PromoRow[]; vouchers: VoucherRow[] }>('catalog') : undefined
        if (!cached) throw e
        Object.assign(this, { data: cached.data, promos: cached.promos, vouchers: cached.vouchers, loaded: true, fromCache: true })
      } finally {
        this.loading = false
      }
    },
    /** Cari voucher berdasarkan kode (tidak peka huruf besar/kecil). */
    async findVoucher(code: string): Promise<VoucherRule | null> {
      const want = code.trim().toUpperCase()
      let data: VoucherRow | null
      try {
        data = await sbQuery<VoucherRow | null>(useSupabase().from('vouchers').select('*').eq('code', want).maybeSingle<VoucherRow>())
      } catch (e) {
        if (!isNetworkError(e)) throw e
        data = this.vouchers.find((v) => v.code === want) ?? null
      }
      if (!data) return null
      return {
        id: data.id, code: data.code, name: data.name, type: data.type, value: num(data.value), minPurchase: num(data.min_purchase),
        maxDiscount: num(data.max_discount), quota: data.quota, usedCount: data.used_count, stackable: data.stackable, isActive: data.is_active,
        schedule: { startDate: data.start_date, endDate: data.end_date, daysMask: data.days_mask },
      }
    },
  },
})

let productChannel: import('@supabase/supabase-js').RealtimeChannel | null = null
/** Menu habis/stok dari dapur langsung terlihat di kasir. */
export function watchCatalogProducts() {
  if (productChannel) return
  const store = useCatalog()
  productChannel = useSupabase().channel('products')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'products' }, (payload) => {
      const row = payload.new as Record<string, unknown>
      const p = store.data.products.find((x) => x.id === row.id)
      if (p) Object.assign(p, { sold_out: row.sold_out, stock: row.stock, is_active: row.is_active, price: Number(row.price), name: row.name })
    })
    .subscribe()
}
