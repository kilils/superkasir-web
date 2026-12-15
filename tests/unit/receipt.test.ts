import { describe, it, expect } from 'vitest'
import { buildReceipt, receiptDateTime, ReceiptDoc } from '#shared/receipt'

const store = { name: 'Ayam Warkop Sofiah', address: 'Cibinong, Bogor', phone: 'WA 0878-2175-8085', receiptHeader: '', receiptFooter: 'Terima kasih', servicePercent: 5, taxName: 'PB1', taxPercent: 10, paperWidthMm: 58 }

describe('struk', () => {
  it('baris kiri-kanan pas 32 kolom', () => {
    const d = new ReceiptDoc(32)
    d.row('Subtotal (3 item)', '58.000')
    expect(d.lines[0].text).toHaveLength(32)
    expect(d.lines[0].text.endsWith('58.000')).toBe(true)
  })

  it('isi struk sama dengan Android', () => {
    const doc = buildReceipt(
      { number: 'INV261215-K1-0001', status: 'PAID', created_at: '2026-12-15T05:00:00Z', paid_at: '2026-12-15T05:01:00Z', cashier_name: 'Kasir', channel_name: 'Dine In', table_no: '5', customer_name: 'Budi', subtotal: 58000, service_charge: 0, tax: 0, total: 58000, change_amount: 2000, void_reason: null },
      [{ product_name: 'Paket Komplit', qty: 2, unit_price: 22000, modifiers_total: 6000, discount: 0, promo_name: null, note: 'pedas', modifiers: [{ option_name: 'Keju Mozzarella', price: 6000 }] },
       { product_name: 'Teh', qty: 1, unit_price: 2000, modifiers_total: 0, discount: 0, promo_name: null, note: '', modifiers: [] }],
      [], [{ method: 'CASH', amount: 58000, reference: '' }], store)
    const text = doc.lines.map((l) => l.text)
    expect(text).toContain('  + Keju Mozzarella (6.000)')
    expect(text.some((l) => l.startsWith('Tunai') && l.endsWith('60.000'))).toBe(true)
    expect(text.some((l) => l.startsWith('Kembali') && l.endsWith('2.000'))).toBe(true)
    expect(text.some((l) => l.includes('MEJA 5'))).toBe(true)
    for (const l of doc.lines) expect(l.text.length).toBeLessThanOrEqual(l.big ? 16 : 32)
  })

  it('nama cabang dicetak di bawah nama toko bila ada', () => {
    const order = { number: 'INV1', status: 'PAID', created_at: '2026-12-15T05:00:00Z', paid_at: '2026-12-15T05:01:00Z', cashier_name: 'Kasir', channel_name: 'Dine In', table_no: '', customer_name: '', subtotal: 2000, service_charge: 0, tax: 0, total: 2000, change_amount: 0, void_reason: null }
    const items = [{ product_name: 'Teh', qty: 1, unit_price: 2000, modifiers_total: 0, discount: 0, promo_name: null, note: '', modifiers: [] }]
    const pay = [{ method: 'CASH', amount: 2000, reference: '' }]
    const multi = buildReceipt(order, items, [], pay, { ...store, branchName: 'Bogor Kota' }).lines.map((l) => l.text.trim())
    const at = multi.indexOf('Cabang Bogor Kota')
    expect(at).toBeGreaterThan(multi.findIndex((l) => l.includes('Sofiah')))
    expect(multi[at + 1]).toBe('Cibinong, Bogor')
    const single = buildReceipt(order, items, [], pay, store).lines.map((l) => l.text)
    expect(single.some((l) => l.includes('Cabang'))).toBe(false)
  })

  it('tanggal struk di zona WIB', () => {
    expect(receiptDateTime('2026-12-15T17:30:00Z')).toBe('16/12/26 00:30')
  })
})
