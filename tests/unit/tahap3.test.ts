import { describe, it, expect } from 'vitest'
import { scheduleStatus } from '#shared/schedule'
import { addDays, dayRange } from '../../app/utils/dates'
import { minuteToTime, timeToMinute, validatePromo, type PromoForm } from '../../app/utils/promo'
import { avgTicket, reportCsv, type SalesReport } from '../../app/utils/report'

const now = { date: '2026-12-15', dow: 2, minute: 10 * 60 }

describe('status jadwal promo/voucher', () => {
  it('nonaktif, berakhir, akan datang', () => {
    expect(scheduleStatus(false, {}, now)).toBe('INACTIVE')
    expect(scheduleStatus(true, { endDate: '2026-12-14' }, now)).toBe('ENDED')
    expect(scheduleStatus(true, { startDate: '2026-12-16' }, now)).toBe('UPCOMING')
  })
  it('berjalan vs di luar jadwal (hari & jam)', () => {
    expect(scheduleStatus(true, { daysMask: 0b1111111 }, now)).toBe('RUNNING')
    expect(scheduleStatus(true, { daysMask: 0b0000001 }, now)).toBe('WAITING') // hanya Senin, sekarang Selasa
    expect(scheduleStatus(true, { startMinute: 14 * 60, endMinute: 16 * 60 }, now)).toBe('WAITING')
    expect(scheduleStatus(true, { startMinute: 22 * 60, endMinute: 11 * 60 }, now)).toBe('RUNNING') // lewat tengah malam
  })
})

describe('tanggal', () => {
  it('addDays melewati akhir bulan & tahun', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('dayRange = tengah malam WIB', () => {
    expect(dayRange('2026-12-15', 'Asia/Jakarta')).toEqual(['2026-12-14T17:00:00.000Z', '2026-12-15T17:00:00.000Z'])
    expect(dayRange('2026-12-15', 'Asia/Makassar')[0]).toBe('2026-12-14T16:00:00.000Z')
  })
})

const promo = (o: Partial<PromoForm> = {}): PromoForm => ({
  name: 'Promo', description: '', type: 'PERCENT', scope: 'ORDER', value: 10, special_price: null, min_purchase: 0, max_discount: null,
  start_date: null, end_date: null, days_mask: 0b1111111, start_minute: null, end_minute: null, channel_ids: [], target_ids: [],
  buy_product_id: null, buy_qty: 1, get_product_id: null, get_qty: 1, is_active: true, ...o,
})

describe('validasi promo', () => {
  it('menolak input tidak lengkap', () => {
    expect(validatePromo(promo())).toBeNull()
    expect(validatePromo(promo({ name: ' ' }))).toMatch(/Nama/)
    expect(validatePromo(promo({ value: 120 }))).toMatch(/1-100/)
    expect(validatePromo(promo({ scope: 'CATEGORY' }))).toMatch(/target/)
    expect(validatePromo(promo({ type: 'BUY_X_GET_Y' }))).toMatch(/gratis/)
    expect(validatePromo(promo({ start_date: '2026-12-20', end_date: '2026-12-10' }))).toMatch(/berakhir/)
    expect(validatePromo(promo({ days_mask: 0 }))).toMatch(/hari/)
  })
  it('konversi jam', () => {
    expect(minuteToTime(14 * 60 + 5)).toBe('14:05')
    expect(minuteToTime(null)).toBe('')
    expect(timeToMinute('09:30')).toBe(570)
  })
})

describe('laporan', () => {
  const r: SalesReport = {
    from: '2026-12-01', to: '2026-12-15', timezone: 'Asia/Jakarta', order_count: 3, item_count: 5, gross_sales: 90000, discounts: 7000,
    service_charge: 0, tax: 0, net_sales: 83000, void_count: 1, void_total: 15000, offline_count: 0,
    daily: [{ date: '2026-12-15', total: 83000, count: 3 }], hourly: [{ hour: 9, total: 83000, count: 3 }],
    payments: [{ method: 'CASH', total: 83000, count: 3 }], channels: [{ name: 'Dine In', total: 83000, count: 3 }],
    categories: [], cashiers: [{ name: 'Kasir "A"', total: 83000, count: 3 }], products: [{ name: 'Es Kopi Susu', qty: 2, total: 30000 }],
  }
  it('rata-rata per transaksi', () => {
    expect(avgTicket(r)).toBe(27667)
    expect(avgTicket({ net_sales: 0, order_count: 0 })).toBe(0)
  })
  it('CSV: BOM, titik koma, tanda kutip di-escape', () => {
    const csv = reportCsv(r, 'Ayam Warkop Sofiah')
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('"Periode";"2026-12-01 s.d. 2026-12-15"')
    expect(csv).toContain('"Tunai";"83000";"3"')
    expect(csv).toContain('"09:00";"83000";"3"')
    expect(csv).toContain('"Kasir ""A""";"83000";"3"')
  })
})
