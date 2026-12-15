// Port dari PricingEngineTest.kt (Android) — hasil harus identik.
import { describe, it, expect } from 'vitest'
import { calculate, type PriceLine, type PromoRule, type VoucherRule, type TaxConfig } from '#shared/pricing'
import { localAt, isScheduleActive, localNow, describeSchedule } from '#shared/schedule'
import { formatRp, formatNumber, parseRp, roundUp, percentOf, shortRp } from '#shared/money'

const friday = localAt('2026-12-04', 15) // Jumat 15:00
const saturday = localAt('2026-12-05', 10)
const at = (h: number) => localAt('2026-12-04', h)

const komplit: PriceLine = { key: 'a', productId: '1', categoryId: '10', unitPrice: 22000, modifiersPerUnit: 6000, qty: 2 }
const teh: PriceLine = { key: 'b', productId: '2', categoryId: '20', unitPrice: 2000, modifiersPerUnit: 0, qty: 1 }
const noTax: TaxConfig = {}

function calc(lines: PriceLine[], promos: PromoRule[] = [], voucher: VoucherRule | null = null, tax = noTax, now = friday, channel: string | null = '1') {
  return calculate(lines, channel, promos, voucher, tax, now)
}

describe('PricingEngine (paritas Android)', () => {
  it('subtotal termasuk add-on', () => {
    const r = calc([komplit, teh])
    expect(r.subtotal).toBe(58000)
    expect(r.total).toBe(58000)
  })

  it('harga spesial hanya di hari terjadwal', () => {
    const p: PromoRule = { id: '1', name: 'Jumat Berkah', type: 'SPECIAL_PRICE', scope: 'PRODUCT', specialPrice: 18000, targetIds: ['1'], schedule: { daysMask: 0b0010000 } }
    expect(calc([komplit], [p]).promoDiscount).toBe(8000)
    expect(calc([komplit], [p], null, noTax, saturday).promoDiscount).toBe(0)
  })

  it('happy hour persen per kategori', () => {
    const p: PromoRule = { id: '2', name: 'Happy Hour', type: 'PERCENT', scope: 'CATEGORY', value: 50, targetIds: ['20'], schedule: { startMinute: 840, endMinute: 960 } }
    expect(calc([komplit, teh], [p]).promoDiscount).toBe(1000)
    expect(calc([komplit, teh], [p], null, noTax, at(17)).promoDiscount).toBe(0)
  })

  it('rentang tanggal', () => {
    const p: PromoRule = { id: '3', name: 'Desember', type: 'AMOUNT', scope: 'ORDER', value: 5000, schedule: { startDate: '2026-12-04', endDate: '2026-12-04' } }
    expect(calc([komplit], [p]).promoDiscount).toBe(5000)
    expect(calc([komplit], [p], null, noTax, saturday).promoDiscount).toBe(0)
  })

  it('beli X gratis Y beda menu', () => {
    const p: PromoRule = { id: '4', name: 'Beli 2 gratis teh', type: 'BUY_X_GET_Y', scope: 'PRODUCT', buyProductId: '1', buyQty: 2, getProductId: '2', getQty: 1 }
    expect(calc([komplit, { ...teh, qty: 2 }], [p]).promoDiscount).toBe(2000)
    expect(calc([{ ...komplit, qty: 1 }, teh], [p]).promoDiscount).toBe(0)
  })

  it('beli X gratis Y menu sama', () => {
    const p: PromoRule = { id: '5', name: 'Beli 2 gratis 1', type: 'BUY_X_GET_Y', scope: 'PRODUCT', buyProductId: '2', buyQty: 2, getProductId: '2', getQty: 1 }
    expect(calc([{ ...teh, qty: 3 }], [p]).promoDiscount).toBe(2000)
    expect(calc([{ ...teh, qty: 6 }], [p]).promoDiscount).toBe(4000)
    expect(calc([{ ...teh, qty: 2 }], [p]).promoDiscount).toBe(0)
  })

  it('promo transaksi: minimal belanja & batas maksimal', () => {
    const p: PromoRule = { id: '6', name: 'Weekend 10%', type: 'PERCENT', scope: 'ORDER', value: 10, minPurchase: 50000, maxDiscount: 5000 }
    expect(calc([komplit, teh], [p]).promoDiscount).toBe(5000)
    expect(calc([teh], [p]).promoDiscount).toBe(0)
  })

  it('tiap baris hanya dapat promo terbaik', () => {
    const p1: PromoRule = { id: '7', name: '10%', type: 'PERCENT', scope: 'PRODUCT', value: 10, targetIds: ['1'] }
    const p2: PromoRule = { id: '8', name: 'Potong 3rb', type: 'AMOUNT', scope: 'PRODUCT', value: 3000, targetIds: ['1'] }
    const r = calc([komplit], [p1, p2])
    expect(r.promoDiscount).toBe(6000)
    expect(r.lines[0].promoName).toBe('Potong 3rb')
  })

  it('pembatasan channel', () => {
    const p: PromoRule = { id: '9', name: 'Dine in only', type: 'AMOUNT', scope: 'ORDER', value: 1000, channelIds: ['1'] }
    expect(calc([teh], [p], null, noTax, friday, '1').promoDiscount).toBe(1000)
    expect(calc([teh], [p], null, noTax, friday, '3').promoDiscount).toBe(0)
  })

  it('voucher boleh digabung dihitung setelah promo', () => {
    const p: PromoRule = { id: '10', name: 'Potong 8rb', type: 'AMOUNT', scope: 'ORDER', value: 8000 }
    const v: VoucherRule = { id: '1', code: 'HEMAT10', name: 'Hemat', type: 'PERCENT', value: 10, stackable: true }
    const r = calc([komplit, teh], [p], v)
    expect(r.promoDiscount).toBe(8000)
    expect(r.voucherDiscount).toBe(5000)
    expect(r.total).toBe(45000)
  })

  it('voucher tidak boleh digabung: pilih yang paling hemat', () => {
    const p: PromoRule = { id: '11', name: 'Potong 2rb', type: 'AMOUNT', scope: 'ORDER', value: 2000 }
    const better: VoucherRule = { id: '2', code: 'BIG', name: 'Big', type: 'AMOUNT', value: 10000, stackable: false }
    const r1 = calc([komplit, teh], [p], better)
    expect(r1.voucherApplied).toBe(true); expect(r1.promoDiscount).toBe(0); expect(r1.voucherDiscount).toBe(10000)
    const worse: VoucherRule = { id: '3', code: 'SMALL', name: 'Small', type: 'AMOUNT', value: 1000, stackable: false }
    const r2 = calc([komplit, teh], [p], worse)
    expect(r2.voucherApplied).toBe(false); expect(r2.promoDiscount).toBe(2000); expect(r2.voucherMessage).not.toBeNull()
  })

  it('validasi voucher', () => {
    expect(calc([teh], [], { id: '4', code: 'X', name: 'X', type: 'AMOUNT', value: 1000, quota: 5, usedCount: 5 }).voucherApplied).toBe(false)
    expect(calc([teh], [], { id: '5', code: 'Y', name: 'Y', type: 'AMOUNT', value: 1000, minPurchase: 100000 }).voucherApplied).toBe(false)
    expect(calc([teh], [], { id: '6', code: 'Z', name: 'Z', type: 'AMOUNT', value: 1000, schedule: { endDate: '2026-12-03' } }).voucherApplied).toBe(false)
  })

  it('service & pajak', () => {
    const r = calc([komplit, teh], [], null, { serviceEnabled: true, servicePercent: 5, taxEnabled: true, taxPercent: 10 })
    expect(r.serviceCharge).toBe(2900)
    expect(r.tax).toBe(6090)
    expect(r.total).toBe(66990)
  })

  it('jendela waktu lewat tengah malam', () => {
    const s = { startMinute: 22 * 60, endMinute: 2 * 60 }
    expect(isScheduleActive(s, at(23))).toBe(true)
    expect(isScheduleActive(s, at(1))).toBe(true)
    expect(isScheduleActive(s, at(12))).toBe(false)
  })

  it('format uang', () => {
    expect(formatRp(17000)).toBe('Rp17.000')
    expect(formatRp(-5500)).toBe('-Rp5.500')
    expect(formatNumber(1250000)).toBe('1.250.000')
    expect(parseRp('Rp 17.500')).toBe(17500)
    expect(roundUp(26400, 500)).toBe(26500)
    expect(shortRp(17500)).toBe('17,5K')
  })
})

describe('tambahan web', () => {
  it('persen dibulatkan half-up tanpa galat floating point', () => {
    expect(percentOf(1005, 10)).toBe(101) // 100,5 -> 101
    expect(percentOf(58000, 5)).toBe(2900)
    expect(percentOf(333, 2.5)).toBe(8) // 8,325 -> 8
    expect(percentOf(60900, 10)).toBe(6090)
  })

  it('waktu lokal Asia/Jakarta', () => {
    // 2026-12-04 08:30 UTC = 15:30 WIB, Jumat
    const n = localNow('Asia/Jakarta', new Date('2026-12-04T08:30:00Z'))
    expect(n).toEqual({ date: '2026-12-04', dow: 5, minute: 15 * 60 + 30 })
    // 2026-12-04 18:00 UTC = 01:00 WIB Sabtu
    expect(localNow('Asia/Jakarta', new Date('2026-12-04T18:00:00Z')).dow).toBe(6)
  })

  it('deskripsi jadwal', () => {
    expect(describeSchedule({})).toBe('Berlaku setiap saat')
    expect(describeSchedule({ daysMask: 16, startMinute: 840, endMinute: 960 })).toBe('Setiap Jumat • 14:00–16:00')
  })

  it('hint beli X gratis Y', () => {
    const p: PromoRule = { id: '4', name: 'Beli 2 gratis teh', type: 'BUY_X_GET_Y', scope: 'PRODUCT', buyProductId: '1', buyQty: 2, getProductId: '2', getQty: 1, getProductName: 'Teh' }
    expect(calc([komplit], [p]).hints).toEqual(['Beli 2 gratis teh: tambahkan 1 Teh (gratis)'])
  })
})
