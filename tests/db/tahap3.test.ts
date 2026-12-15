import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload, type Db } from './helpers'

async function rejects(db: Db, sql: string, params: unknown[], re: RegExp) {
  await db.q('savepoint t')
  await expect(db.q(sql, params)).rejects.toThrow(re)
  await db.q('rollback to savepoint t')
}

describe('Tahap 3: kelola menu & stok', () => {
  it('Admin menyimpan menu baru lengkap dengan harga channel, add-on & stok awal', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asAdmin()
    const cat = await db.one(`select id from categories where store_id = $1 limit 1`, [a.id])
    const ch = await db.one(`select id from channels where store_id = $1 order by sort_order limit 1`, [a.id])
    const g = await db.one(`select id from modifier_groups where store_id = $1 limit 1`, [a.id])

    await db.asUser(a.staff.ADMIN.auth)
    const p = await db.one(`select (public.save_product($1)).*`, [{
      category_id: cat.id, name: 'Es Kopi Susu', price: 15000, track_stock: true, initial_stock: 20,
      channel_prices: [{ channel_id: ch.id, price: 16000 }], group_ids: [g.id],
    }])
    const stockOf = async (id: string) => (await db.one(`select stock from product_branches where product_id = $1`, [id])).stock
    expect(await stockOf(p.id)).toBe(20)
    expect((await db.one(`select price from product_channel_prices where product_id = $1`, [p.id])).price).toBe('16000')
    expect((await db.one(`select count(*)::int n from product_modifier_groups where product_id = $1`, [p.id])).n).toBe(1)
    const mv = await db.one(`select delta, reason, note from stock_movements where product_id = $1`, [p.id])
    expect(mv).toMatchObject({ delta: 20, reason: 'ADJUST', note: 'Stok awal' })

    // Ubah: stok tidak ikut berubah lewat save_product, harga channel dikosongkan
    const p2 = await db.one(`select (public.save_product($1)).*`, [{ id: p.id, name: 'Es Kopi Susu Aren', price: 17000,
      track_stock: true, initial_stock: 999, channel_prices: [], group_ids: [] }])
    expect(p2).toMatchObject({ name: 'Es Kopi Susu Aren' })
    expect(await stockOf(p.id)).toBe(20)
    expect((await db.one(`select count(*)::int n from product_channel_prices where product_id = $1`, [p.id])).n).toBe(0)
  }))

  it('Kasir tidak bisa mengubah menu; stok tidak bisa diubah langsung', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `select public.save_product($1)`, [{ name: 'X', price: 1 }], /Akses ditolak/)
    await db.asUser(a.staff.ADMIN.auth)
    await rejects(db, `update product_branches set stock = 99 where product_id = $1`, [teh.id], /permission denied/)
    // Kolom lain tetap boleh diubah Admin secara langsung
    await db.q(`update products set is_active = false where id = $1`, [teh.id])
  }))

  it('Admin tidak bisa menyimpan menu ke toko lain', () => withTx(async (db) => {
    const a = await db.makeStore('A')
    const b = await db.makeStore('B')
    const tehB = await db.product(b.id, 'Teh')
    await db.asUser(a.staff.ADMIN.auth)
    await rejects(db, `select public.save_product($1)`, [{ id: tehB.id, name: 'Dibajak', price: 1 }], /tidak ditemukan/)
    await db.asAdmin()
    expect((await db.one(`select name from products where id = $1`, [tehB.id])).name).toBe('Teh')
  }))

  it('penyesuaian stok: tambah, buang, hitung ulang — tercatat di riwayat', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.ADMIN.auth)
    await rejects(db, `select public.adjust_stock($1, 'RESTOCK', 5, '')`, [teh.id], /tidak dilacak/)
    await db.q(`update products set track_stock = true where id = $1`, [teh.id])
    expect((await db.one(`select public.adjust_stock($1, 'RESTOCK', 10, 'Belanja pagi')->>'stock' as stock`, [teh.id])).stock).toBe('10')
    expect((await db.one(`select public.adjust_stock($1, 'WASTE', 3, 'Tumpah')->>'stock' as stock`, [teh.id])).stock).toBe('7')
    expect((await db.one(`select public.adjust_stock($1, 'ADJUST', 4, 'Stock opname')->>'stock' as stock`, [teh.id])).stock).toBe('4')
    const mv = await db.q(`select delta, reason, stock_after from stock_movements where product_id = $1 order by created_at, stock_after desc`, [teh.id])
    expect(mv.map((m) => [m.reason, m.delta, m.stock_after])).toEqual([['RESTOCK', 10, 10], ['WASTE', -3, 7], ['ADJUST', -3, 4]])
    await rejects(db, `select public.adjust_stock($1, 'WASTE', 0, '')`, [teh.id], /lebih dari 0/)
    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `select public.adjust_stock($1, 'RESTOCK', 1, '')`, [teh.id], /Akses ditolak/)
  }))

  it('grup add-on: simpan pilihan, hapus pilihan yang dibuang, pasang ke menu', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.ADMIN.auth)
    const g = await db.one(`select (public.save_modifier_group($1)).*`, [{
      name: 'Level Gula', min_select: 1, max_select: 1,
      options: [{ name: 'Normal', price: 0 }, { name: 'Kurang', price: 0 }, { name: 'Tanpa', price: 0 }],
      product_ids: [teh.id],
    }])
    const opts = await db.q(`select id, name from modifier_options where group_id = $1 order by sort_order`, [g.id])
    expect(opts.map((o) => o.name)).toEqual(['Normal', 'Kurang', 'Tanpa'])
    await db.q(`select public.save_modifier_group($1)`, [{ id: g.id, name: 'Level Gula', min_select: 0, max_select: 1,
      options: [{ id: opts[0].id, name: 'Normal' }, { name: 'Extra', price: 1000 }], product_ids: [] }])
    const after = await db.q(`select name, price from modifier_options where group_id = $1 order by sort_order`, [g.id])
    expect(after.map((o) => o.name)).toEqual(['Normal', 'Extra'])
    expect((await db.one(`select count(*)::int n from product_modifier_groups where group_id = $1`, [g.id])).n).toBe(0)
    await rejects(db, `select public.save_modifier_group($1)`, [{ name: 'Kosong', options: [] }], /minimal 1 pilihan/)
  }))
})

describe('Tahap 3: laporan, dasbor, tinjauan, struk digital', () => {
  it('laporan penjualan menghitung transaksi lunas & batal', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.CASHIER.auth)
    const p1 = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 5000, qty: 2 }] })
    const p2 = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 5000, qty: 1 }],
      payments: [{ method: 'QRIS', amount: 5000 }] })
    await db.q(`select public.pay_order($1)`, [p1])
    await db.q(`select public.pay_order($1)`, [p2])
    await rejects(db, `select public.sales_report(current_date, current_date)`, [], /Akses ditolak/)

    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`select public.void_order($1, 'Salah input')`, [p2.id])
    const today = (await db.one(`select (now() at time zone 'Asia/Jakarta')::date::text d`)).d
    const r = (await db.one(`select public.sales_report($1::date, $1::date) r`, [today])).r
    expect(r).toMatchObject({ order_count: 1, net_sales: 10000, item_count: 2, void_count: 1, void_total: 5000 })
    expect(r.payments).toEqual([{ method: 'CASH', total: 10000, count: 1 }])
    expect(r.products[0]).toMatchObject({ name: 'Teh', qty: 2, total: 10000 })
    expect(r.hourly).toHaveLength(24)
    expect(r.daily).toHaveLength(1)
    await rejects(db, `select public.sales_report('2026-01-10', '2026-01-01')`, [], /tidak valid/)

    const d = (await db.one(`select public.dashboard_live() r`)).r
    expect(d.today.net_sales).toBe(10000)
    expect(d.open_orders.count).toBe(0)
    expect(Array.isArray(d.shifts)).toBe(true)
  }))

  it('tinjauan diselesaikan Admin, tidak bisa oleh Kasir atau toko lain', () => withTx(async (db) => {
    const a = await db.makeStore('A')
    const b = await db.makeStore('B')
    await db.asAdmin()
    const r = await db.one(`insert into review_items(store_id, kind, message) values ($1, 'OTHER', 'Cek') returning id`, [a.id])
    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `select public.resolve_review($1, '')`, [r.id], /Akses ditolak/)
    await db.asUser(b.staff.OWNER.auth)
    await rejects(db, `select public.resolve_review($1, '')`, [r.id], /tidak ditemukan/)
    await db.asUser(a.staff.OWNER.auth)
    const done = await db.one(`select (public.resolve_review($1, 'Sudah dicek')).*`, [r.id])
    expect(done.resolved_by).toBe('Owner')
    expect(done.details.resolution_note).toBe('Sudah dicek')
  }))

  it('struk digital hanya lewat token yang masih berlaku, dan hanya untuk server', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 5000, qty: 1 }] })
    const res = (await db.one(`select public.pay_order($1) r`, [p])).r
    expect(res.receipt_token).toMatch(/^[A-Za-z0-9_-]{20,}$/)
    await rejects(db, `select public.receipt_by_token($1)`, [res.receipt_token], /permission denied/)
    await db.asAnon()
    await rejects(db, `select public.receipt_by_token($1)`, [res.receipt_token], /permission denied/)

    await db.asAdmin()
    await db.q(`set local role service_role`)
    const r = (await db.one(`select public.receipt_by_token($1) r`, [res.receipt_token])).r
    expect(r.order.total).toBe(5000)
    expect(r.items[0].product_name).toBe('Teh')
    expect(r.store.name).toBe('Toko Tes')
    expect(r.order.id).toBeUndefined()
    expect((await db.one(`select public.receipt_by_token($1) r`, ['x'.repeat(24)])).r).toBeNull()
    await db.asAdmin()
    await db.q(`update orders set receipt_expires_at = now() - interval '1 minute' where id = $1`, [p.id])
    await db.q(`set local role service_role`)
    expect((await db.one(`select public.receipt_by_token($1) r`, [res.receipt_token])).r).toBeNull()
  }))

  it('foto menu: Admin hanya boleh menulis di folder tokonya', () => withTx(async (db) => {
    const a = await db.makeStore('A')
    const b = await db.makeStore('B')
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`insert into storage.objects(bucket_id, name, owner_id) values ('media', $1, $2)`, [`${a.id}/${randomUUID()}.webp`, a.staff.ADMIN.auth])
    await rejects(db, `insert into storage.objects(bucket_id, name) values ('media', $1)`, [`${b.id}/x.webp`], /row-level security/)
    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `insert into storage.objects(bucket_id, name) values ('media', $1)`, [`${a.id}/y.webp`], /row-level security/)
  }))
})
