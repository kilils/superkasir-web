import { describe, it, expect } from 'vitest'
import { priceCart, emptyCart, type CartLine } from '#shared/cart'
import { applyMarkup, groupsFor, type CatalogData } from '#shared/catalog'
import { localAt } from '#shared/schedule'

const cat: CatalogData = {
  categories: [{ id: 'c1', name: 'Paket', sort_order: 0, color: '#8B1E1E', is_active: true }],
  products: [
    { id: 'p1', category_id: 'c1', name: 'Paket Komplit', description: '', price: 22000, sku: '', badge: '', image_url: null, is_active: true, track_stock: false, stock: 0, low_stock_threshold: 5, sort_order: 0, sold_out: false },
    { id: 'p2', category_id: 'c1', name: 'Teh', description: '', price: 2000, sku: '', badge: '', image_url: null, is_active: true, track_stock: false, stock: 0, low_stock_threshold: 5, sort_order: 1, sold_out: false },
  ],
  channels: [
    { id: 'dine', name: 'Dine In', markup_percent: 0, round_to: 0, is_active: true, sort_order: 0 },
    { id: 'grab', name: 'GrabFood', markup_percent: 20, round_to: 500, is_active: true, sort_order: 1 },
  ],
  channelPrices: { 'p2:grab': 3000 },
  groups: [
    { id: 'g1', name: 'Extra', min_select: 0, max_select: 0, sort_order: 0, is_active: true, options: [{ id: 'o1', group_id: 'g1', name: 'Keju', price: 4000, sort_order: 0, is_active: true }] },
    { id: 'g2', name: 'Level Pedas', min_select: 0, max_select: 1, sort_order: 1, is_active: false, options: [{ id: 'o2', group_id: 'g2', name: 'Level 1', price: 0, sort_order: 0, is_active: true }] },
  ],
  productGroups: { p1: ['g1', 'g2'] },
}

const line = (over: Partial<CartLine>): CartLine => ({
  key: 'k', productId: 'p1', productName: 'Paket Komplit', categoryId: 'c1', categoryName: 'Paket', qty: 1, modifiers: [], note: '', sentQty: 0, ...over,
})

describe('keranjang', () => {
  it('markup channel & harga khusus channel', () => {
    expect(applyMarkup(22000, { markup_percent: 20, round_to: 500 })).toBe(26500)
    const cart = { ...emptyCart('grab'), lines: [
      line({ key: 'a', modifiers: [{ optionId: 'o1', groupName: 'Extra', optionName: 'Keju', basePrice: 4000 }] }),
      line({ key: 'b', productId: 'p2', productName: 'Teh', qty: 2 }),
    ] }
    const p = priceCart(cart, cat, [], null, {}, localAt('2026-12-04', 12))
    expect(p.lines[0].unitPrice).toBe(26500)
    expect(p.lines[0].modifiersPerUnit).toBe(5000) // 4000 + 20% = 4800 -> 5000
    expect(p.lines[1].unitPrice).toBe(3000)
    expect(p.result.total).toBe(26500 + 5000 + 6000)
  })

  it('grup add-on nonaktif disembunyikan dari menu', () => {
    expect(groupsFor(cat, 'p1').map((g) => g.name)).toEqual(['Extra'])
  })
})
