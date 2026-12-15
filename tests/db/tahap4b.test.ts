import { describe, it, expect } from 'vitest'
import { withTx, paidPayload, type Db } from './helpers'

async function rejects(db: Db, sql: string, params: unknown[], re: RegExp) {
  await db.q('savepoint t')
  await expect(db.q(sql, params)).rejects.toThrow(re)
  await db.q('rollback to savepoint t')
}

/** Toko + bahan Gula (g) & Keju (g), resep Teh = 15 g gula, add-on pertama = 20 g keju. */
async function setup(db: Db) {
  const a = await db.makeStore()
  const main = await db.mainBranch(a.id)
  const teh = await db.product(a.id, 'Teh')
  await db.asAdmin()
  const opt = await db.one(`select o.id, o.name from modifier_options o where o.store_id = $1 order by o.name limit 1`, [a.id])
  await db.asUser(a.staff.OWNER.auth)
  const gula = await db.one(`insert into ingredients(store_id, name, unit, pack_name, pack_size, low_stock) values ($1, 'Gula', 'g', 'kg', 1000, 200) returning id`, [a.id])
  const keju = await db.one(`insert into ingredients(store_id, name, unit) values ($1, 'Keju', 'g') returning id`, [a.id])
  await db.q(`select public.save_recipe($1, null, $2)`, [teh.id, JSON.stringify([{ ingredient_id: gula.id, qty: 10 }, { ingredient_id: gula.id, qty: 5 }])])
  await db.q(`select public.save_recipe(null, $1, $2)`, [opt.id, JSON.stringify([{ ingredient_id: keju.id, qty: 20 }])])
  return { a, main, teh, opt, gula, keju }
}

const stockOf = async (db: Db, ing: string, branch: string) =>
  db.one(`select stock::float8 stock, avg_cost::float8 avg from ingredient_branches where ingredient_id = $1 and branch_id = $2`, [ing, branch])

describe('Tahap 4B: bahan baku, resep, HPP', () => {
  it('pembelian menghitung harga rata-rata tertimbang per cabang; pembatalan menghitung balik', () => withTx(async (db) => {
    const { a, main, gula } = await setup(db)
    const buy = async (qty: number, cost: number) => (await db.one(`select public.save_purchase($1) r`, [{
      branch_id: main, supplier: 'Toko Sembako', items: [{ ingredient_id: gula.id, qty, pack_qty: qty / 1000, pack_name: 'kg', cost }],
    }])).r
    await buy(1000, 20000)
    expect(await stockOf(db, gula.id, main)).toEqual({ stock: 1000, avg: 20 })
    const second = await buy(1000, 30000)
    expect(second.total).toBe(30000)
    expect(await stockOf(db, gula.id, main)).toEqual({ stock: 2000, avg: 25 })
    // Cabang lain tidak terpengaruh
    const bogor = await db.makeBranch(a.id, 'Bogor', 'K2')
    await db.asUser(a.staff.OWNER.auth)
    expect(await stockOf(db, gula.id, bogor.id)).toEqual({ stock: 0, avg: 0 })
    // Batalkan pembelian kedua: stok 1000, rata-rata kembali 20
    await db.q(`select public.void_purchase($1, 'Salah input')`, [second.id])
    expect(await stockOf(db, gula.id, main)).toEqual({ stock: 1000, avg: 20 })
    expect((await db.one(`select status from purchases where id = $1`, [second.id])).status).toBe('VOID')
    const log = await db.q(`select summary from audit_log where action = 'PURCHASE' order by id`)
    expect(log.map((l) => l.summary)).toEqual([
      'Pembelian Rp20.000 dari Toko Sembako: Gula', 'Pembelian Rp30.000 dari Toko Sembako: Gula',
      'Pembelian Rp30.000 dari Toko Sembako dibatalkan: Salah input'])
  }))

  it('penjualan memotong bahan resep menu & add-on, mencatat HPP, dan menghitung sisa porsi', () => withTx(async (db) => {
    const { a, main, teh, opt, gula, keju } = await setup(db)
    expect((await db.one(`select portions from product_branches where product_id = $1 and branch_id = $2`, [teh.id, main])).portions).toBe(0)
    // Menu tanpa resep: porsi null (bukan 0 = "bahan habis"), juga untuk baris cabang baru.
    expect((await db.one(`select count(*)::int n from product_branches pb where pb.store_id = $1 and pb.portions is not null
      and not exists (select 1 from recipe_items r where r.product_id = pb.product_id)`, [a.id])).n).toBe(0)
    await db.asAdmin()
    await db.q(`insert into branches(store_id, name) values ($1, 'Cabang Baru')`, [a.id])
    expect((await db.one(`select count(*)::int n from product_branches pb join branches b on b.id = pb.branch_id
      where b.name = 'Cabang Baru' and b.store_id = $1 and pb.portions is not null and pb.product_id <> $2`, [a.id, teh.id])).n).toBe(0)
    await db.asUser(a.staff.OWNER.auth)
    expect((await db.one(`select qty::float8 q from recipe_items where product_id = $1`, [teh.id])).q).toBe(15) // 10 + 5 digabung
    await db.q(`select public.save_purchase($1)`, [{ branch_id: main, items: [
      { ingredient_id: gula.id, qty: 1000, cost: 20000 }, { ingredient_id: keju.id, qty: 500, cost: 50000 }] }])
    expect((await db.one(`select portions from product_branches where product_id = $1 and branch_id = $2`, [teh.id, main])).portions).toBe(66)

    await db.asUser(a.staff.CASHIER.auth)
    // Kasir tidak bisa membaca modal & bahan, tapi bisa membaca sisa porsi
    expect(await db.q(`select * from ingredients`)).toEqual([])
    expect(await db.q(`select * from order_item_costs`)).toEqual([])
    expect((await db.one(`select portions from product_branches where product_id = $1`, [teh.id])).portions).toBe(66)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 2, modifiers_total: 3000 }] })
    ;(p.items[0] as any).modifiers = [{ option_id: opt.id, group_name: 'Topping', option_name: opt.name, price: 3000 }]
    await db.q(`select public.pay_order($1)`, [p])
    // Sinkron ulang (duplikat) tidak memotong dua kali
    await db.q(`select public.pay_order($1)`, [p])

    await db.asUser(a.staff.OWNER.auth)
    expect((await stockOf(db, gula.id, main)).stock).toBe(970)
    expect((await stockOf(db, keju.id, main)).stock).toBe(460)
    const c = await db.one(`select unit_cost::float8 u, cost::int c, has_cost from order_item_costs where order_id = $1`, [p.id])
    expect(c).toEqual({ u: 15 * 20 + 20 * 100, c: 4600, has_cost: true })
    expect((await db.one(`select portions from product_branches where product_id = $1 and branch_id = $2`, [teh.id, main])).portions).toBe(64)
    const mv = await db.q(`select ingredient_name, delta::float8 d, reason from ingredient_movements where order_id = $1 order by ingredient_name`, [p.id])
    expect(mv).toEqual([{ ingredient_name: 'Gula', d: -30, reason: 'SALE' }, { ingredient_name: 'Keju', d: -40, reason: 'SALE' }])

    // Laporan: HPP & laba kotor
    const r = (await db.one(`select public.sales_report(current_date - 1, current_date + 1) r`)).r
    expect(r.cogs).toBe(4600)
    expect(r.gross_profit).toBe(10000 - 4600)
    expect(r.products[0]).toMatchObject({ name: 'Teh', cost: 4600, profit: 5400, has_cost: true, uncosted_qty: 0 })

    // Batal: bahan kembali
    await db.q(`select public.void_order($1, 'Salah pesan')`, [p.id])
    expect((await stockOf(db, gula.id, main)).stock).toBe(1000)
    expect((await stockOf(db, keju.id, main)).stock).toBe(500)
    expect((await db.one(`select costs_applied from orders where id = $1`, [p.id])).costs_applied).toBe(false)
  }))

  it('menu tanpa resep memakai harga modal manual; bahan minus masuk tinjauan', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    const kopi = await db.product(a.id, 'Aneka Kopi')
    await db.asUser(a.staff.OWNER.auth)
    await db.q(`select public.set_product_cost($1, 1200)`, [kopi.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [
      { product_id: kopi.id, product_name: 'Aneka Kopi', unit_price: 3000, qty: 3 },
      { product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    await db.q(`select public.pay_order($1)`, [p])
    await db.asUser(a.staff.OWNER.auth)
    const costs = await db.q(`select i.product_name n, c.cost::int c from order_item_costs c join order_items i on i.id = c.order_item_id
      where c.order_id = $1 order by 1`, [p.id])
    expect(costs).toEqual([{ n: 'Aneka Kopi', c: 3600 }, { n: 'Teh', c: 0 }]) // gula belum pernah dibeli: rata-rata 0
    const rev = await db.q(`select message from review_items where order_id = $1`, [p.id])
    expect(rev.map((x) => x.message)).toEqual([expect.stringMatching(/^Stok bahan Gula menjadi -15 g setelah pesanan/)])
    expect((await db.one(`select summary from audit_log where action = 'MENU_COST'`)).summary).toBe('Harga modal Aneka Kopi: — → Rp1.200')
  }))

  it('stock opname & bahan terbuang mencatat selisih dan nilainya', () => withTx(async (db) => {
    const { main, gula, keju } = await setup(db)
    await db.q(`select public.save_purchase($1)`, [{ branch_id: main, items: [{ ingredient_id: gula.id, qty: 1000, cost: 20000 }] }])
    await db.q(`select public.adjust_ingredient($1, 'WASTE', 100, 'Tumpah')`, [gula.id])
    expect((await stockOf(db, gula.id, main)).stock).toBe(900)
    const r = (await db.one(`select public.save_opname($1) r`, [{ branch_id: main, note: 'Akhir bulan',
      items: [{ ingredient_id: gula.id, counted: 850 }, { ingredient_id: keju.id, counted: 0 }] }])).r
    expect(r).toMatchObject({ items: 2, diffs: 1, value_diff: -1000 })
    expect((await stockOf(db, gula.id, main)).stock).toBe(850)
    const it = await db.one(`select system_qty::float8 s, counted_qty::float8 c, diff::float8 d from stock_opname_items where opname_id = $1 and ingredient_id = $2`, [r.id, gula.id])
    expect(it).toEqual({ s: 900, c: 850, d: -50 })
    const log = await db.q(`select summary from audit_log where action in ('INGREDIENT','OPNAME') and summary not like 'Bahan dibuat%' order by id`)
    expect(log.map((l) => l.summary)).toEqual(['Bahan terbuang Gula -100 g (stok 900 g) — Tumpah', 'Stock opname 2 bahan, 1 selisih (nilai -Rp1.000)'])
  }))

  it('hak akses: resep & harga modal hanya pusat; Admin cabang hanya cabangnya; satuan terkunci setelah dipakai', () => withTx(async (db) => {
    const { a, main, teh, gula } = await setup(db)
    const bogor = await db.makeBranch(a.id, 'Bogor', 'K2')
    const adminBogor = await db.staffAt(a.id, 'Admin Bogor', 'ADMIN', [bogor.id])
    await db.asUser(adminBogor.auth)
    await rejects(db, `select public.save_recipe($1, null, '[]')`, [teh.id], /kantor pusat/)
    await rejects(db, `select public.set_product_cost($1, 100)`, [teh.id], /kantor pusat/)
    await rejects(db, `select public.save_purchase($1)`, [{ branch_id: main, items: [{ ingredient_id: gula.id, qty: 1, cost: 1 }] }], /akses ke cabang/)
    await db.q(`select public.save_purchase($1)`, [{ branch_id: bogor.id, items: [{ ingredient_id: gula.id, qty: 500, cost: 7500 }] }])
    const seen = await db.q(`select branch_id from ingredient_branches where ingredient_id = $1`, [gula.id])
    expect(seen.map((s) => s.branch_id)).toEqual([bogor.id])
    expect((await db.q(`select id from ingredients`)).length).toBe(2) // daftar bahan pusat terlihat
    await db.q('savepoint t')
    expect(await db.q(`update ingredients set name = 'Gula Pasir' where id = $1 returning id`, [gula.id])).toEqual([])
    await db.q('rollback to savepoint t')

    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `select public.adjust_ingredient($1, 'WASTE', 1)`, [gula.id], /Akses|izin|peran|ditolak/i)

    await db.asUser(a.staff.OWNER.auth)
    await rejects(db, `update ingredients set unit = 'ml' where id = $1`, [gula.id], /Satuan bahan tidak bisa diganti/)
    const fresh = await db.one(`insert into ingredients(store_id, name, unit) values ($1, 'Minyak', 'g') returning id`, [a.id])
    await db.q(`update ingredients set unit = 'ml' where id = $1`, [fresh.id])
    await rejects(db, `insert into ingredients(store_id, name) values ($1, ' gula ')`, [a.id], /duplicate|unique/)
  }))
})
