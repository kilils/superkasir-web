import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload, type Db } from './helpers'

async function rejects(db: Db, sql: string, params: unknown[], re: RegExp) {
  await db.q('savepoint t')
  await expect(db.q(sql, params)).rejects.toThrow(re)
  await db.q('rollback to savepoint t')
}

/** Toko dengan cabang Utama (K1) dan cabang Bogor (K2), kasir per cabang, Admin khusus Bogor. */
async function twoBranches(db: Db) {
  const a = await db.makeStore()
  const main = await db.mainBranch(a.id)
  const bogor = await db.makeBranch(a.id, 'Bogor', 'K2')
  const kasirBogor = await db.staffAt(a.id, 'Kasir Bogor', 'CASHIER', [bogor.id])
  const dapurBogor = await db.staffAt(a.id, 'Dapur Bogor', 'KITCHEN', [bogor.id])
  const adminBogor = await db.staffAt(a.id, 'Admin Bogor', 'ADMIN', [bogor.id])
  const teh = await db.product(a.id, 'Teh')
  return { a, main, bogor, kasirBogor, dapurBogor, adminBogor, teh }
}

describe('Tahap 4C: multi-cabang', () => {
  it('toko baru punya cabang Utama; menu baru & cabang baru langsung punya baris menu cabang', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asAdmin()
    const branches = await db.q(`select name from branches where store_id = $1`, [a.id])
    expect(branches.map((b) => b.name)).toEqual(['Utama'])
    const n = (await db.one(`select count(*)::int n from products where store_id = $1`, [a.id])).n
    expect((await db.one(`select count(*)::int n from product_branches where store_id = $1`, [a.id])).n).toBe(n)
    await db.makeBranch(a.id, 'Bogor', 'K2')
    expect((await db.one(`select count(*)::int n from product_branches where store_id = $1`, [a.id])).n).toBe(n * 2)
    // Kasir & Dapur awal otomatis ditugaskan ke cabang utama (Admin tes: semua cabang)
    expect((await db.one(`select count(*)::int n from staff_branches where store_id = $1`, [a.id])).n).toBe(2)
  }))

  it('sesi PIN mengikuti cabang perangkat; pesanan, stok & tiket masuk cabang itu', () => withTx(async (db) => {
    const { a, main, bogor, kasirBogor, teh } = await twoBranches(db)
    await db.q(`with x as (update products set track_stock = true where id = $1) update product_branches set stock = 10 where product_id = $1`, [teh.id])

    const sOwner = await db.bindSession(a.staff.OWNER.id, bogor.deviceId)
    await db.asUser(a.staff.OWNER.auth, sOwner)
    const me = (await db.one(`select public.me() r`)).r
    expect(me.branch.name).toBe('Bogor')
    expect(me.branches.map((b: { name: string }) => b.name)).toEqual(['Utama', 'Bogor'])
    expect(me.branchCount).toBe(2)
    expect(me.staff.hq).toBe(true)

    const sKasir = await db.bindSession(kasirBogor.id, bogor.deviceId)
    await db.asUser(kasirBogor.auth, sKasir)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 3 }], number: 'INV261215-K2-0001' })
    await db.q(`select public.pay_order($1)`, [{ ...p, device_id: bogor.deviceId, kitchen: { id: randomUUID(), items: [{ name: 'Teh', qty: 3 }] } }])

    await db.asAdmin()
    const o = await db.one(`select branch_id from orders where id = $1`, [p.id])
    expect(o.branch_id).toBe(bogor.id)
    for (const t of ['order_items', 'payments', 'kitchen_tickets', 'stock_movements']) {
      expect((await db.one(`select distinct branch_id from ${t} where order_id = $1`, [p.id])).branch_id).toBe(bogor.id)
    }
    const stock = await db.q(`select branch_id, stock from product_branches where product_id = $1 order by stock`, [teh.id])
    expect(stock).toEqual([{ branch_id: bogor.id, stock: 7 }, { branch_id: main, stock: 10 }])

    // Payload yang menyebut perangkat cabang lain tidak memindahkan pesanan
    const p2 = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }], number: 'INV261215-K2-0002', deviceId: a.deviceId })
    await db.asUser(kasirBogor.auth, sKasir)
    await db.q(`select public.pay_order($1)`, [p2])
    await db.asAdmin()
    expect((await db.one(`select branch_id from orders where id = $1`, [p2.id])).branch_id).toBe(bogor.id)
  }))

  it('kasir & dapur hanya melihat cabangnya; Admin cabang hanya cabangnya', () => withTx(async (db) => {
    const { a, main, bogor, kasirBogor, dapurBogor, adminBogor, teh } = await twoBranches(db)
    const item = [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }]
    const kitchen = () => ({ id: randomUUID(), items: [{ name: 'Teh', qty: 1 }] })

    const sMain = await db.bindSession(a.staff.CASHIER.id, a.deviceId)
    await db.asUser(a.staff.CASHIER.auth, sMain)
    const pMain = paidPayload({ items: item, number: 'INV261215-K1-0001' })
    await db.q(`select public.pay_order($1)`, [{ ...pMain, kitchen: kitchen() }])

    const sBogor = await db.bindSession(kasirBogor.id, bogor.deviceId)
    await db.asUser(kasirBogor.auth, sBogor)
    const pBogor = paidPayload({ items: item, number: 'INV261215-K2-0001' })
    await db.q(`select public.pay_order($1)`, [{ ...pBogor, kitchen: kitchen() }])
    expect((await db.q(`select number from orders`)).map((r) => r.number)).toEqual(['INV261215-K2-0001'])
    // Tidak bisa membatalkan/mengubah pesanan cabang lain
    await rejects(db, `select public.cancel_open_order($1, 'x')`, [pMain.id], /tidak ditemukan/)

    await db.asUser(a.staff.CASHIER.auth, sMain)
    expect((await db.q(`select number from orders`)).map((r) => r.number)).toEqual(['INV261215-K1-0001'])
    expect(await db.q(`select 1 from payments where order_id = $1`, [pBogor.id])).toHaveLength(0)

    const sDapur = await db.bindSession(dapurBogor.id, bogor.deviceId)
    await db.asUser(dapurBogor.auth, sDapur)
    const tickets = await db.q(`select id, order_number from kitchen_tickets`)
    expect(tickets.map((t) => t.order_number)).toEqual(['INV261215-K2-0001'])
    await db.asAdmin()
    const tMain = await db.one(`select id from kitchen_tickets where order_id = $1`, [pMain.id])
    await db.asUser(dapurBogor.auth, sDapur)
    await rejects(db, `select public.set_ticket_status($1, 'COOKING')`, [tMain.id], /tidak ditemukan/)
    // Menu habis hanya di cabang Bogor
    await db.q(`select public.set_sold_out($1, true)`, [teh.id])
    await db.asAdmin()
    expect((await db.q(`select b.name, pb.sold_out from product_branches pb join branches b on b.id = pb.branch_id
      where pb.product_id = $1 order by b.sort_order`, [teh.id])).map((r) => [r.name, r.sold_out])).toEqual([['Utama', false], ['Bogor', true]])

    // Admin Bogor: laporan & riwayat hanya Bogor, tidak bisa melihat cabang Utama
    await db.asUser(adminBogor.auth)
    expect((await db.q(`select number from orders`)).map((r) => r.number)).toEqual(['INV261215-K2-0001'])
    const rep = (await db.one(`select public.sales_report(current_date - 1, current_date + 1) r`)).r
    expect(rep.order_count).toBe(1)
    await rejects(db, `select public.sales_report(current_date, current_date, $1)`, [main], /akses ke cabang/)
    await rejects(db, `select public.void_order($1, 'x')`, [pMain.id], /tidak ditemukan/)
    await db.q(`select public.void_order($1, 'Salah input')`, [pBogor.id])

    // Owner: semua cabang, atau satu cabang
    await db.asUser(a.staff.OWNER.auth)
    const all = (await db.one(`select public.sales_report(current_date - 1, current_date + 1) r`)).r
    expect(all.order_count).toBe(1)
    expect(all.void_count).toBe(1)
    expect(all.branches.map((b: { name: string; count: number }) => [b.name, b.count])).toEqual([['Utama', 1], ['Bogor', 0]])
    const one = (await db.one(`select public.sales_report(current_date - 1, current_date + 1, $1) r`, [bogor.id])).r
    expect(one.order_count).toBe(0)
    const dash = (await db.one(`select public.dashboard_live($1) r`, [bogor.id])).r
    expect(dash.today.void_count).toBe(1)
  }))

  it('menu pusat hanya diubah kantor pusat; harga & tampil per cabang oleh Admin cabang', () => withTx(async (db) => {
    const { a, main, bogor, adminBogor, teh } = await twoBranches(db)
    await db.asUser(adminBogor.auth)
    await rejects(db, `select public.save_product($1)`, [{ name: 'X', price: 1 }], /Owner atau Admin semua cabang/)
    await rejects(db, `update categories set name = 'X' where store_id = $1`, [a.id], /.*/).catch(() => {})
    expect(await db.q(`update categories set name = 'X' where store_id = $1 returning id`, [a.id])).toHaveLength(0)
    expect(await db.q(`update stores set name = 'X' where id = $1 returning id`, [a.id])).toHaveLength(0)

    expect((await db.one(`select public.save_branch_menu($1, $2) n`, [bogor.id, JSON.stringify([
      { product_id: teh.id, price: 3000, is_available: true }]),
    ])).n).toBe(1)
    await rejects(db, `select public.save_branch_menu($1, $2)`, [main, JSON.stringify([{ product_id: teh.id, price: 1 }])], /akses ke cabang/)
    // Admin cabang hanya melihat baris cabangnya
    expect((await db.q(`select distinct branch_id from product_branches`)).map((r) => r.branch_id)).toEqual([bogor.id])

    // Harga cabang dipakai sebagai harga dasar (markup channel dihitung dari harga cabang)
    await db.asAdmin()
    const grab = await db.one(`select id from channels where store_id = $1 and name = 'GrabFood'`, [a.id])
    const price = (ch: string | null, br: string) => db.one(`select app.catalog_price($1, $2, $3) p`, [teh.id, ch, br]).then((r) => Number(r.p))
    expect(await price(null, bogor.id)).toBe(3000)
    expect(await price(null, main)).toBe(2000)
    expect(await price(grab.id, bogor.id)).toBe(4000) // 3000 + 20% = 3600 -> dibulatkan 500
    expect(await price(grab.id, main)).toBe(2500)

    // Bayar di Bogor dengan harga pusat -> tercatat beda harga; dengan harga cabang -> tidak
    const kasirBogor = await db.one(`select id, auth_user_id from staff where name = 'Kasir Bogor'`)
    const s = await db.bindSession(kasirBogor.id, bogor.deviceId)
    await db.asUser(kasirBogor.auth_user_id, s)
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 3000, qty: 1 }], number: 'INV261215-K2-0005' })])
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }], number: 'INV261215-K2-0006' })])
    await db.asAdmin()
    const rev = await db.q(`select kind, branch_id from review_items where store_id = $1`, [a.id])
    expect(rev).toEqual([{ kind: 'PRICE_MISMATCH', branch_id: bogor.id }])

    // Kembali ikut harga pusat & sembunyikan: tercatat di log
    await db.asUser(adminBogor.auth)
    await db.q(`select public.save_branch_menu($1, $2)`, [bogor.id, JSON.stringify([{ product_id: teh.id, price: null, is_available: false }])])
    await db.asAdmin()
    const logs = await db.q(`select action, summary, branch_id from audit_log where store_id = $1 and action like 'MENU_%' order by id`, [a.id])
    expect(logs.map((l) => l.summary)).toEqual([
      'Harga Teh di cabang Bogor: ikut pusat → Rp3.000',
      'Harga Teh di cabang Bogor: Rp3.000 → ikut pusat (Rp2.000)',
      'Menu disembunyikan di cabang Bogor: Teh',
    ])
    expect(new Set(logs.map((l) => l.branch_id))).toEqual(new Set([bogor.id]))
  }))

  it('stok per cabang lewat adjust_stock; Kasir tidak bisa; Admin cabang hanya cabangnya', () => withTx(async (db) => {
    const { a, main, bogor, adminBogor, teh } = await twoBranches(db)
    await db.q(`update products set track_stock = true where id = $1`, [teh.id])
    await db.asUser(a.staff.OWNER.auth)
    expect((await db.one(`select public.adjust_stock($1, 'RESTOCK', 8, 'Belanja', $2) r`, [teh.id, bogor.id])).r.stock).toBe(8)
    expect((await db.one(`select public.adjust_stock($1, 'RESTOCK', 3, 'Belanja') r`, [teh.id])).r).toMatchObject({ stock: 3, branch_id: main })
    await db.asUser(adminBogor.auth)
    await rejects(db, `select public.adjust_stock($1, 'RESTOCK', 1, '', $2)`, [teh.id, main], /akses ke cabang/)
    expect((await db.q(`select delta from stock_movements`)).map((r) => r.delta)).toEqual([8])
    const dash = (await db.one(`select public.dashboard_live() r`)).r
    expect(dash.low_stock).toEqual([]) // stok 8 > batas 5
  }))

  it('sesi lama tanpa perangkat memakai cabang pertama; sesi di perangkat cabang tanpa akses ditolak', () => withTx(async (db) => {
    const { a, bogor, teh } = await twoBranches(db)
    await db.asUser(a.staff.CASHIER.auth)
    expect((await db.one(`select public.me() r`)).r.branch.name).toBe('Utama')
    // Kasir Utama masuk di perangkat Bogor (tidak ditugaskan ke sana): tidak punya cabang kerja
    const s = await db.bindSession(a.staff.CASHIER.id, bogor.deviceId)
    await db.asUser(a.staff.CASHIER.auth, s)
    expect((await db.one(`select public.me() r`)).r.branch).toBeNull()
    await rejects(db, `select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })], /akses ke cabang/)
  }))

  it('cabang hanya dikelola Owner; tabel sesi tertutup untuk klien', () => withTx(async (db) => {
    const { a, bogor, adminBogor } = await twoBranches(db)
    await db.asUser(adminBogor.auth)
    await rejects(db, `insert into branches(store_id, name) values ($1, 'Depok')`, [a.id], /row-level security/)
    expect(await db.q(`update branches set name = 'X' where id = $1 returning id`, [bogor.id])).toHaveLength(0)
    await rejects(db, `select * from staff_sessions`, [], /permission denied/)
    await rejects(db, `select public.bind_session($1, $2, $3)`, [randomUUID(), adminBogor.id, bogor.deviceId], /permission denied/)
    await db.asUser(a.staff.OWNER.auth)
    await db.q(`insert into branches(store_id, name, address) values ($1, 'Depok', 'Jl. Margonda')`, [a.id])
    await db.q(`update branches set phone = '0812' where id = $1`, [bogor.id])
    await db.asAdmin()
    const logs = await db.q(`select summary from audit_log where store_id = $1 and action = 'BRANCH' order by id`, [a.id])
    expect(logs.map((l) => l.summary)).toEqual(['Cabang dibuat: Depok', 'Cabang diubah: Bogor (telepon)'])
  }))
})
