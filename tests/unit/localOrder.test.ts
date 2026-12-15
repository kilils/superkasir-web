import { describe, it, expect } from 'vitest'
import { cartFromOpenOrder, detailFromPayPayload, netPayments, openOrderFromPayload } from '../../app/utils/localOrder'
import type { CatalogData } from '#shared/catalog'

const item = { product_id: 'p1', product_name: 'Ayam Geprek', category_id: 'c1', category_name: 'A La Carte', unit_price: 10000, qty: 2,
  modifiers_total: 4000, modifiers: [{ option_id: 'o1', group_name: 'Extra', option_name: 'Keju', price: 4000 }], discount: 3000,
  promo_name: 'Promo', note: 'pedas', sent_qty: 1 }

describe('salinan pesanan lokal', () => {
  it('kembalian diambil dari tunai lebih dulu', () => {
    expect(netPayments([{ method: 'QRIS', amount: 20000, reference: '' }, { method: 'CASH', amount: 50000, reference: '' }], 54000))
      .toEqual([{ method: 'CASH', amount: 34000, reference: '' }, { method: 'QRIS', amount: 20000, reference: '' }])
    expect(netPayments([{ method: 'CASH', amount: 10000, reference: '' }], 10000)).toEqual([{ method: 'CASH', amount: 10000, reference: '' }])
  })

  it('detail struk dari payload bayar sama dengan bentuk dari server', () => {
    const d = detailFromPayPayload({
      id: 'x', number: 'INV261215-K1-0001', created_at: '2026-12-15T05:00:00Z', paid_at: '2026-12-15T05:05:00Z', channel_name: 'Dine In',
      table_no: '7', customer_name: 'Budi', subtotal: 28000, service_charge: 0, tax: 0, total: 25000, items: [item],
      discounts: [{ source: 'PROMO', name: 'Promo', amount: 3000 }], payments: [{ method: 'CASH', amount: 30000, reference: '' }],
    }, 'Kasir', null)
    expect(d.order.change_amount).toBe(5000)
    expect(d.order.paid_amount).toBe(30000)
    expect(d.items[0]!.line_total).toBe(28000 - 3000)
    expect(d.payments).toEqual([{ method: 'CASH', amount: 25000, reference: '' }])
  })

  it('open bill -> keranjang memakai harga dasar opsi dari katalog', () => {
    const o = openOrderFromPayload({ id: 'o', number: 'N', created_at: '2026-12-15T05:00:00Z', channel_id: 'ch', items: [item] }, 'Kasir')
    expect(o.total).toBe(28000) // open bill tanpa diskon
    const catalog = { groups: [{ id: 'g', options: [{ id: 'o1', price: 3500 }] }] } as unknown as CatalogData
    const cart = cartFromOpenOrder(o, catalog)
    expect(cart.orderId).toBe('o')
    expect(cart.lines[0]).toMatchObject({ productId: 'p1', qty: 2, sentQty: 1, note: 'pedas' })
    expect(cart.lines[0]!.modifiers[0]).toEqual({ optionId: 'o1', groupName: 'Extra', optionName: 'Keju', basePrice: 3500 })
    const noCatalog = cartFromOpenOrder(o, { groups: [] } as unknown as CatalogData)
    expect(noCatalog.lines[0]!.modifiers[0]!.basePrice).toBe(4000)
  })
})
