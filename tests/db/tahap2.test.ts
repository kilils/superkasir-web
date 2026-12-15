import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload, type Db } from './helpers'

async function setup(db: Db) {
  const a = await db.makeStore()
  const teh = await db.product(a.id, 'Teh')
  return { a, teh }
}

const openPayload = (id: string, number: string, productId: string, extra: Record<string, unknown> = {}) => ({
  id, number, channel_name: 'Dine In', table_no: '5',
  items: [{ product_id: productId, product_name: 'Teh', unit_price: 2000, qty: 1, modifiers_total: 0, discount: 0, line_total: 2000 }],
  ...extra,
})

describe('Tahap 2: open bill & konflik offline', () => {
  it('bayar ganda dari perangkat lain dicatat untuk ditinjau, kiriman ulang tidak', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    const first = { ...p, paid_at: '2026-12-15T05:00:00Z' }
    await db.q(`select public.pay_order($1)`, [first])
    const again = (await db.one(`select public.pay_order($1) r`, [first])).r
    expect(again.duplicate).toBe(true)
    await db.asAdmin()
    expect((await db.one(`select count(*)::int n from review_items where order_id = $1`, [p.id])).n).toBe(0)

    await db.asUser(a.staff.ADMIN.auth)
    const other = (await db.one(`select public.pay_order($1) r`, [{ ...p, paid_at: '2026-12-15T05:10:00Z', offline: true }])).r
    expect(other.duplicate).toBe(true)
    await db.asAdmin()
    const rv = await db.q(`select kind, message from review_items where order_id = $1`, [p.id])
    expect(rv.map((r) => r.kind)).toEqual(['DOUBLE_PAYMENT'])
    expect(rv[0].message).toMatch(/dibayar lagi oleh Admin/)
    expect((await db.one(`select count(*)::int n from payments where order_id = $1`, [p.id])).n).toBe(1)
  }))

  it('perubahan offline untuk pesanan lunas tidak ditolak, tapi dicatat', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const id = randomUUID()
    await db.q(`select public.save_open_order($1)`, [openPayload(id, 'INV261215-K1-0100', teh.id)])
    await db.q(`select public.pay_order($1)`, [paidPayload({ id, number: 'INV261215-K1-0100',
      items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })])

    // Online: tetap ditolak dengan pesan jelas
    await db.q('savepoint s')
    await expect(db.q(`select public.save_open_order($1)`, [openPayload(id, 'INV261215-K1-0100', teh.id)]))
      .rejects.toThrow(/sudah lunas/)
    await db.q('rollback to savepoint s')

    // Offline: diterima sebagai konflik
    const r = (await db.one(`select public.save_open_order($1) r`, [openPayload(id, 'INV261215-K1-0100', teh.id, { offline: true })])).r
    expect(r.conflict).toBe(true)
    expect(r.status).toBe('PAID')
    await db.asAdmin()
    const rv = await db.one(`select kind from review_items where order_id = $1`, [id])
    expect(rv.kind).toBe('OPEN_ORDER_CONFLICT')
  }))

  it('kasir bisa membatalkan open bill, tiket dapur ikut batal; pesanan lunas tidak', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const id = randomUUID()
    const ticket = { id: randomUUID(), items: [{ name: 'Teh', qty: 1, modifiers: [], note: '' }] }
    await db.q(`select public.save_open_order($1)`, [openPayload(id, 'INV261215-K1-0200', teh.id, { kitchen: ticket })])
    await db.q('savepoint s')
    await expect(db.q(`select public.cancel_open_order($1, '')`, [id])).rejects.toThrow(/alasan/)
    await db.q('rollback to savepoint s')
    const r = (await db.one(`select public.cancel_open_order($1, 'Pelanggan batal') r`, [id])).r
    expect(r.status).toBe('VOID')
    expect((await db.one(`select status from kitchen_tickets where id = $1`, [ticket.id])).status).toBe('CANCELLED')

    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    await db.q(`select public.pay_order($1)`, [p])
    await db.q('savepoint s2')
    await expect(db.q(`select public.cancel_open_order($1, 'x')`, [p.id])).rejects.toThrow(/hanya oleh Admin/)
    await db.q('rollback to savepoint s2')

    await db.asUser(a.staff.KITCHEN.auth)
    await db.q('savepoint s3')
    await expect(db.q(`select public.cancel_open_order($1, 'x')`, [id])).rejects.toThrow(/Akses ditolak/)
    await db.q('rollback to savepoint s3')
  }))

  it('fungsi inti tidak bisa dipanggil langsung oleh klien', () => withTx(async (db) => {
    const { a, teh } = await setup(db)
    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    await db.q('savepoint s')
    await expect(db.q(`select app.pay_order_core($1)`, [p])).rejects.toThrow(/permission denied/)
    await db.q('rollback to savepoint s')
    await expect(db.q(`select app.save_open_order_core($1)`, [p])).rejects.toThrow(/permission denied/)
  }))

  it('pesanan & tiket dapur ada di publikasi realtime', () => withTx(async (db) => {
    await db.asAdmin()
    const rows = await db.q(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)
    expect(rows.map((r) => r.tablename)).toEqual(['kitchen_tickets', 'orders', 'product_branches', 'products'])
  }))
})
