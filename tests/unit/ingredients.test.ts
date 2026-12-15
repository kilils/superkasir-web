import { describe, it, expect } from 'vitest'
import { fmtQty, fmtStock, fmtUnitCost, marginPercent, portionsFrom, recipeCost, toBaseQty, weightedAvg } from '#shared/ingredients'
import { grossMargin } from '../../app/utils/report'

const norm = (s: string) => s.replace(/ /g, ' ')

describe('bahan baku', () => {
  it('format jumlah & stok dengan kemasan', () => {
    expect(norm(fmtQty(1250, 'g'))).toBe('1.250 g')
    expect(norm(fmtQty(0.5, 'ml'))).toBe('0,5 ml')
    const beras = { unit: 'g' as const, pack_name: 'karung', pack_size: 25000 }
    expect(norm(fmtStock(50000, beras))).toBe('50.000 g (2 karung)')
    expect(norm(fmtStock(12000, beras))).toBe('12.000 g')
    expect(norm(fmtStock(-30000, beras))).toBe('-30.000 g (-1,2 karung)')
    expect(norm(fmtUnitCost(12.5, 'g'))).toBe('Rp12,5/g')
  })

  it('rata-rata tertimbang sama dengan database', () => {
    expect(weightedAvg(0, 0, 1000, 20000)).toBe(20)
    expect(weightedAvg(1000, 20, 1000, 30000)).toBe(25)
    // stok minus dihitung 0: harga baru = harga beli
    expect(weightedAvg(-200, 20, 1000, 30000)).toBe(30)
    expect(weightedAvg(0, 7, 0, 0)).toBe(7)
  })

  it('HPP resep, sisa porsi, margin', () => {
    const lines = [{ ingredient_id: 'gula', qty: 15 }, { ingredient_id: 'kopi', qty: 10 }]
    const avg = new Map([['gula', 20], ['kopi', 100]])
    expect(recipeCost(lines, avg)).toBe(1300)
    expect(recipeCost([{ ingredient_id: 'baru', qty: 5 }], avg)).toBe(0)
    expect(portionsFrom(lines, new Map([['gula', 1000], ['kopi', 95]]))).toBe(9)
    expect(portionsFrom(lines, new Map([['gula', -10], ['kopi', 95]]))).toBe(0)
    expect(portionsFrom([], new Map())).toBeNull()
    expect(marginPercent(10000, 2300)).toBe(77)
    expect(marginPercent(0, 100)).toBeNull()
  })

  it('isian kemasan ke satuan dasar', () => {
    expect(toBaseQty(2, true, 25000)).toBe(50000)
    expect(toBaseQty(1.5, true, 1000)).toBe(1500)
    expect(toBaseQty(300, false, 25000)).toBe(300)
    expect(toBaseQty(2, true, null)).toBe(2)
  })

  it('margin laba kotor laporan', () => {
    expect(grossMargin({ cogs: 4600, gross_profit: 5400 })).toBe(54)
    expect(grossMargin({ cogs: 0, gross_profit: 0 })).toBeNull()
  })
})
