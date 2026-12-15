import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload, type Db } from './helpers'

async function setup(db: Db) {
  const a = await db.makeStore()
  const teh = await db.product(a.id, 'Teh')
  const komplit = await db.product(a.id, 'Paket Komplit')
  return { a, teh, komplit }
}

describe('pay_order', () => {
  it('menyimpan pesanan, kembalian dari tunai, token struk 7 hari', () => withTx(async (db) => {
    const { a, teh, komplit } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({
      deviceId: a.deviceId,
      items: [
        { product_id: komplit.id, product_name: 'Paket Komplit', unit_price: 22000, qty: 2, modifiers_total: 4000 },
        { product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 },
      ],
      payments: [{ method: 'QRIS', amount: 20000 }, { method: 'CASH', amount: 50000 }],
    })
    const r = (await db.one(`select public.pay_order($1) r`, [p])).r
    expect(r.status).toBe('PAID')
    expect(r.receipt_token).toMatch(/^[A-Za-z0-9_-]{24}$/)
    const o = await db.one(`select * from orders where id = $1`, [p.id])
    expect(Number(o.total)).toBe(54000)
    expect(Number(o.paid_amount)).toBe(70000)
    expect(Number(o.change_amount)).toBe(16000)
    expect(o.cashier_name).toBe('Cashier')
    expect(o.device_id).toBe(a.deviceId)
    const days = (await db.one(`select extract(day from receipt_expires_at - paid_at) d from orders where id = $1`, [p.id])).d
    expect(Number(days)).toBe(7)
    const pays = await db.q(`select method, amount from payments where order_id = $1 order by method`, [p.id])
    expect(pays.map((x) => [x.method, Number(x.amount)])).toEqual([['CASH', 34000], ['QRIS', 20000]])
    const items = await db.q(`select product_name, line_total from order_items where order_id = $1 order by sort_order`, [p.id])
    expect(items.map((i) => Number(i.line_total))).toEqual([52000, 2000])
  }))

  it('dikirim ulang (sinkron offline) tidak dobel', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asAdmin()
    await db.q(`with a as (update products set track_stock = true where id = $1) update product_branches set stock = 10 where product_id = $1`, [teh.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 3 }] })
    await db.q(`select public.pay_order($1)`, [p])
    const r2 = (await db.one(`select public.pay_order($1) r`, [p])).r
    expect(r2.duplicate).toBe(true)
    await db.asAdmin()
    expect((await db.one(`select stock from product_branches where product_id = $1`, [teh.id])).stock).toBe(7)
    expect((await db.one(`select count(*)::int n from payments where order_id = $1`, [p.id])).n).toBe(1)
  }))

  it('menolak angka yang tidak konsisten', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    await db.q('savepoint s')
    await expect(db.q(`select public.pay_order($1)`, [{ ...p, total: 1000 }])).rejects.toThrow(/Total tagihan tidak sesuai/)
    await db.q('rollback to savepoint s')
    await expect(db.q(`select public.pay_order($1)`, [{ ...p, payments: [{ method: 'CASH', amount: 1000 }] }])).rejects.toThrow(/Pembayaran kurang/)
    await db.q('rollback to savepoint s')
    await expect(db.q(`select public.pay_order($1)`, [{ ...p, payments: [{ method: 'TRANSFER', amount: 2000 }] }])).rejects.toThrow(/referensi/)
    await db.q('rollback to savepoint s')
    await expect(db.q(`select public.pay_order($1)`, [{ ...p, items: [] }])).rejects.toThrow(/kosong/)
  }))

  it('stok minus tetap diterima & masuk daftar Perlu ditinjau', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asAdmin()
    await db.q(`with a as (update products set track_stock = true where id = $1) update product_branches set stock = 1 where product_id = $1`, [teh.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 3 }] })
    await db.q(`select public.pay_order($1)`, [p])
    await db.asUser(a.staff.OWNER.auth)
    const rev = await db.q(`select kind, message from review_items`)
    expect(rev.map((r) => r.kind)).toEqual(['STOCK_NEGATIVE'])
    expect(rev[0].message).toContain('-2')
    const mv = await db.one(`select delta, stock_after, reason from stock_movements`)
    expect(mv).toMatchObject({ delta: -3, stock_after: -2, reason: 'SALE' })
  }))

  it('voucher melewati kuota tetap diterima & dicatat', () => withTx(async (db) => {
    const { a, komplit } = await setup(db)
    await db.asAdmin()
    const v = await db.one(`update vouchers set is_active = true, quota = 1, used_count = 1 where code = 'HEMAT10' and store_id = $1 returning id`, [a.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({
      items: [{ product_id: komplit.id, product_name: 'Paket Komplit', unit_price: 22000, qty: 2 }],
      voucher: { id: v.id, amount: 4400 },
    })
    await db.q(`select public.pay_order($1)`, [p])
    await db.asAdmin()
    expect((await db.one(`select used_count from vouchers where id = $1`, [v.id])).used_count).toBe(2)
    expect((await db.one(`select voucher_code from orders where id = $1`, [p.id])).voucher_code).toBe('HEMAT10')
    expect((await db.q(`select kind from review_items where store_id = $1`, [a.id])).map((r) => r.kind)).toEqual(['VOUCHER_QUOTA'])
  }))

  it('nomor bentrok diberi akhiran', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const item = [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }]
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: item, number: 'INV261215-K1-0001' })])
    const r = (await db.one(`select public.pay_order($1) r`, [paidPayload({ items: item, number: 'INV261215-K1-0001' })])).r
    expect(r.number).toMatch(/^INV261215-K1-0001-[0-9A-F]{4}$/)
    await db.asAdmin()
    expect((await db.q(`select kind from review_items where store_id = $1`, [a.id])).map((x) => x.kind)).toEqual(['NUMBER_COLLISION'])
  }))

  it('harga berbeda dari katalog dicatat untuk ditinjau', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 1500, qty: 1 }] })])
    await db.asAdmin()
    expect((await db.q(`select kind from review_items where store_id = $1`, [a.id])).map((x) => x.kind)).toEqual(['PRICE_MISMATCH'])
  }))

  it('harga channel dengan markup tidak dianggap beda', () => withTx(async (db) => {
    const { a, komplit } = await setup(db)
    await db.asAdmin()
    const grab = await db.one(`select id from channels where store_id = $1 and name = 'GrabFood'`, [a.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = { ...paidPayload({ items: [{ product_id: komplit.id, product_name: 'Paket Komplit', unit_price: 26500, qty: 1 }] }), channel_id: grab.id }
    await db.q(`select public.pay_order($1)`, [p])
    await db.asAdmin()
    expect(await db.q(`select kind from review_items where store_id = $1`, [a.id])).toEqual([])
  }))
})

describe('open bill, batal, dapur', () => {
  it('simpan open bill lalu bayar, tiket dapur dibuat sekali', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const id = randomUUID()
    const ticket = { id: randomUUID(), items: [{ name: 'Teh', qty: 2, modifiers: ['Es'], note: 'manis' }] }
    const open = {
      id, number: 'INV261215-K1-0007', device_id: a.deviceId, channel_name: 'Dine In', table_no: '5', customer_name: 'Budi',
      items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 2, sent_qty: 2 }], kitchen: ticket,
    }
    const r = (await db.one(`select public.save_open_order($1) r`, [open])).r
    expect(r).toMatchObject({ id, status: 'OPEN', number: 'INV261215-K1-0007' })
    await db.q(`select public.save_open_order($1)`, [open]) // kirim ulang
    expect((await db.one(`select count(*)::int n from kitchen_tickets`)).n).toBe(1)
    const t = await db.one(`select * from kitchen_tickets`)
    expect(t).toMatchObject({ table_no: '5', customer_name: 'Budi', order_number: 'INV261215-K1-0007', status: 'NEW' })
    expect(t.items[0]).toMatchObject({ name: 'Teh', qty: 2, done: false })
    const o = await db.one(`select subtotal, total, status from orders where id = $1`, [id])
    expect(Number(o.total)).toBe(4000)

    const pay = paidPayload({ id, number: 'IGNORED', items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 2 }] })
    const pr = (await db.one(`select public.pay_order($1) r`, [pay])).r
    expect(pr.number).toBe('INV261215-K1-0007')
    await db.q('savepoint s')
    await expect(db.q(`select public.save_open_order($1)`, [open])).rejects.toThrow(/sudah lunas/)
  }))

  it('dapur mengubah status & mencoret item', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const open = { id: randomUUID(), number: 'INV261215-K1-0008', channel_name: 'Dine In',
      items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }],
      kitchen: { id: randomUUID(), items: [{ name: 'Teh', qty: 1 }] } }
    await db.q(`select public.save_open_order($1)`, [open])
    await db.asUser(a.staff.KITCHEN.auth)
    const t = await db.one(`select id from kitchen_tickets`)
    const c = (await db.one(`select to_jsonb(public.set_ticket_status($1, 'COOKING')) r`, [t.id])).r
    expect(c.started_at).not.toBeNull()
    const d = (await db.one(`select to_jsonb(public.toggle_ticket_item($1, 0)) r`, [t.id])).r
    expect(d.items[0].done).toBe(true)
    const rd = (await db.one(`select to_jsonb(public.set_ticket_status($1, 'READY')) r`, [t.id])).r
    expect(rd.ready_at).not.toBeNull()
    await db.q(`select public.set_sold_out($1, true)`, [teh.id])
    expect((await db.one(`select sold_out from product_branches where product_id = $1`, [teh.id])).sold_out).toBe(true)
  }))

  it('batal transaksi mengembalikan stok & kuota voucher; kasir tidak boleh', () => withTx(async (db) => {
    const { a, komplit } = await setup(db)
    await db.asAdmin()
    await db.q(`with a as (update products set track_stock = true where id = $1) update product_branches set stock = 5 where product_id = $1`, [komplit.id])
    const v = await db.one(`update vouchers set is_active = true where code = 'HEMAT10' and store_id = $1 returning id`, [a.id])
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: komplit.id, product_name: 'Paket Komplit', unit_price: 22000, qty: 2 }], voucher: { id: v.id, amount: 4400 } })
    await db.q(`select public.pay_order($1)`, [p])
    await db.q('savepoint s')
    await expect(db.q(`select public.void_order($1, 'salah input')`, [p.id])).rejects.toThrow(/Akses ditolak/)
    await db.q('rollback to savepoint s')
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`select public.void_order($1, 'salah input')`, [p.id])
    await db.asAdmin()
    expect((await db.one(`select stock from product_branches where product_id = $1`, [komplit.id])).stock).toBe(5)
    expect((await db.one(`select used_count from vouchers where id = $1`, [v.id])).used_count).toBe(0)
    expect((await db.one(`select status, voided_by from orders where id = $1`, [p.id]))).toMatchObject({ status: 'VOID', voided_by: 'Admin' })
  }))
})

describe('shift', () => {
  it('buka, transaksi, tutup: uang seharusnya = modal + tunai', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const sid = randomUUID()
    const s = (await db.one(`select (public.open_shift($1)).*`, [{ id: sid, device_id: a.deviceId, opening_cash: 100000 }]))
    expect(s.id).toBe(sid)
    // buka lagi dari perangkat yang sama -> shift yang sama
    const again = await db.one(`select (public.open_shift($1)).id`, [{ id: randomUUID(), device_id: a.deviceId, opening_cash: 5 }])
    expect(again.id).toBe(sid)
    const p1 = { ...paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 5 }], payments: [{ method: 'CASH', amount: 20000 }] }), shift_id: sid }
    const p2 = { ...paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 2 }], payments: [{ method: 'QRIS', amount: 4000 }] }), shift_id: sid }
    await db.q(`select public.pay_order($1)`, [p1])
    await db.q(`select public.pay_order($1)`, [p2])
    const sum = (await db.one(`select public.shift_summary($1) r`, [sid])).r
    expect(sum.order_count).toBe(2)
    expect(Number(sum.sales)).toBe(14000)
    expect(Number(sum.expected_cash)).toBe(110000)
    const closed = (await db.one(`select public.close_shift($1) r`, [{ id: sid, closing_cash: 109000, note: 'kurang seribu' }])).r
    expect(closed.shift.closed_at).not.toBeNull()
    expect(Number(closed.shift.closing_cash)).toBe(109000)
    expect(Number(closed.shift.expected_cash)).toBe(110000)
  }))

  it('shift butuh perangkat terdaftar', () => withTx(async (db) => {
    const { a } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    await expect(db.q(`select public.open_shift($1)`, [{ id: randomUUID(), opening_cash: 0 }])).rejects.toThrow(/Perangkat belum terdaftar/)
  }))

  it('nomor urut terakhir per awalan perangkat', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const item = [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }]
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: item, number: 'INV261215-K1-0009' })])
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: item, number: 'INV261215-K2-0042' })])
    expect((await db.one(`select public.last_order_seq('INV261215-K1-') n`)).n).toBe(9)
    expect((await db.one(`select public.last_order_seq('INV261215-K3-') n`)).n).toBe(0)
  }))
})
