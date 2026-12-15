import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload, type Db } from './helpers'

async function rejects(db: Db, sql: string, params: unknown[], re: RegExp) {
  await db.q('savepoint t')
  await expect(db.q(sql, params)).rejects.toThrow(re)
  await db.q('rollback to savepoint t')
}
async function logs(db: Db, storeId: string, action?: string) {
  await db.asAdmin()
  return db.q(`select action, summary, staff_name, staff_role, device_id, details from audit_log
    where store_id = $1 ${action ? 'and action = $2' : ''} order by id`, action ? [storeId, action] : [storeId])
}

describe('Tahap 4A: log aktivitas', () => {
  it('data awal toko tidak membuat log; batal transaksi & pesanan terbuka tercatat', () => withTx(async (db) => {
    const a = await db.makeStore()
    expect(await logs(db, a.id)).toHaveLength(0)
    const teh = await db.product(a.id, 'Teh')
    const item = [{ product_id: teh.id, product_name: 'Teh', unit_price: 5000, qty: 3 }]

    await db.asUser(a.staff.CASHIER.auth)
    const p = paidPayload({ items: item, number: 'INV261215-K1-0001' })
    await db.q(`select public.pay_order($1)`, [p])
    const open = { id: randomUUID(), number: 'INV261215-K1-0002', channel_name: 'Dine In', items: item.map((i) => ({ ...i, line_total: 15000 })) }
    await db.q(`select public.save_open_order($1)`, [open])
    await db.q(`select public.cancel_open_order($1, 'Pelanggan batal')`, [open.id])
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`select public.void_order($1, 'Salah input')`, [p.id])

    const rows = await logs(db, a.id)
    expect(rows.map((r) => r.action)).toEqual(['ORDER_CANCEL', 'ORDER_VOID'])
    expect(rows[0]).toMatchObject({ staff_name: 'Cashier', staff_role: 'CASHIER' })
    expect(rows[0].summary).toBe('Membatalkan pesanan terbuka INV261215-K1-0002 (Rp15.000): Pelanggan batal')
    expect(rows[1]).toMatchObject({ staff_name: 'Admin', summary: 'Membatalkan transaksi INV261215-K1-0001 (Rp15.000): Salah input' })
  }))

  it('menu: harga & sembunyikan tercatat; stok dari penjualan dan tanda habis tidak', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`select public.save_product($1)`, [{ id: teh.id, name: 'Teh', price: Number(teh.price) + 1000, category_id: teh.category_id, track_stock: true }])
    await db.q(`select public.adjust_stock($1, 'RESTOCK', 10, 'Belanja')`, [teh.id])
    await db.q(`update products set is_active = false where id = $1`, [teh.id])
    await db.q(`update products set is_active = true where id = $1`, [teh.id])
    await db.asUser(a.staff.KITCHEN.auth)
    await db.q(`select public.set_sold_out($1, true)`, [teh.id])
    await db.asUser(a.staff.CASHIER.auth)
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: Number(teh.price) + 1000, qty: 2 }] })])

    const rows = await logs(db, a.id)
    expect(rows.map((r) => r.action)).toEqual(['MENU_PRICE', 'MENU_UPDATE', 'STOCK', 'MENU_UPDATE', 'MENU_UPDATE'])
    const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID')
    expect(rows[0].summary).toBe(`Harga Teh: ${rp(Number(teh.price))} → ${rp(Number(teh.price) + 1000)}`)
    expect(rows[1].summary).toBe('Menu diubah: Teh (lacak stok)')
    expect(rows[2].summary).toBe('Restock Teh +10 (stok 10) — Belanja')
    expect(rows[3].summary).toBe('Menu disembunyikan: Teh')
    expect(rows[4].summary).toBe('Menu ditampilkan: Teh')
  }))

  it('voucher: kuota terpakai tidak dicatat, dinonaktifkan dicatat; pengaturan menyimpan nilai lama/baru', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asAdmin()
    const v = await db.one(`update vouchers set is_active = true where code = 'HEMAT10' and store_id = $1 returning id`, [a.id])
    await db.asUser(a.staff.CASHIER.auth)
    await db.q(`select public.pay_order($1)`, [paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 50000, qty: 1 }], voucher: { id: v.id, amount: 5000 } })])
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`update vouchers set is_active = false where id = $1`, [v.id])
    await db.q(`update stores set settings = settings || '{"receiptFooter":"Terima kasih","logoUrl":"data:image/png;base64,AAAA"}'::jsonb, phone = '0812' where id = $1`, [a.id])

    const rows = await logs(db, a.id)
    expect(rows.map((r) => r.action)).toEqual(['VOUCHER', 'SETTINGS'])
    expect(rows[0].summary).toBe('Voucher dinonaktifkan: HEMAT10')
    expect(rows[1].summary).toBe('Pengaturan diubah: logo, teks bawah struk, telepon')
    expect(rows[1].details.new).toMatchObject({ receiptFooter: 'Terima kasih', phone: '0812' })
    expect(rows[1].details.new.logoUrl).toBeUndefined()
  }))

  it('shift: buka & tutup dengan selisih tercatat; riwayat shift menghitung kas', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.CASHIER.auth)
    const sid = randomUUID()
    await db.q(`select public.open_shift($1)`, [{ id: sid, device_id: a.deviceId, opening_cash: 100000 }])
    const item = (qty: number) => [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty }]
    await db.q(`select public.pay_order($1)`, [{ ...paidPayload({ items: item(5) }), shift_id: sid }])
    await db.q(`select public.pay_order($1)`, [{ ...paidPayload({ items: item(2), payments: [{ method: 'QRIS', amount: 4000 }] }), shift_id: sid }])
    await db.q(`select public.close_shift($1)`, [{ id: sid, closing_cash: 105000, note: 'kurang' }])

    const rows = await logs(db, a.id)
    expect(rows.map((r) => r.action)).toEqual(['SHIFT_OPEN', 'SHIFT_CLOSE'])
    expect(rows[0].summary).toBe('Buka shift K1 — modal Rp100.000')
    expect(rows[1].summary).toBe('Tutup shift K1 (Cashier): kas Rp105.000, selisih -Rp5.000')
    expect(rows[1].device_id).toBe(a.deviceId)

    await rejects(db, `select public.shift_history(current_date - 1, current_date + 1)`, [], /./) // admin db role: no session
    await db.asUser(a.staff.CASHIER.auth)
    await rejects(db, `select public.shift_history(current_date - 1, current_date + 1)`, [], /Akses ditolak/)
    await db.asUser(a.staff.ADMIN.auth)
    const h = (await db.one(`select public.shift_history(current_date - 1, current_date + 1) r`)).r
    expect(h).toHaveLength(1)
    expect(h[0]).toMatchObject({ device_code: 'K1', staff_name: 'Cashier', order_count: 2, sales: 14000, cash_sales: 10000,
      expected_cash: 110000, closing_cash: 105000, diff: -5000 })
    await rejects(db, `select public.shift_history(current_date, current_date - 1)`, [], /tidak valid/)
  }))

  it('hanya Owner yang membaca log; tidak ada yang bisa menulis, mengubah, atau menghapus', () => withTx(async (db) => {
    const a = await db.makeStore('A')
    const b = await db.makeStore('B')
    await db.asUser(a.staff.ADMIN.auth)
    await db.q(`update vouchers set is_active = not is_active where store_id = $1`, [a.id])
    await db.asUser(b.staff.ADMIN.auth)
    await db.q(`update vouchers set is_active = not is_active where store_id = $1`, [b.id])

    await db.asUser(a.staff.OWNER.auth)
    const own = await db.q(`select store_id from audit_log`)
    expect(own.length).toBeGreaterThan(0)
    expect(own.every((r) => r.store_id === a.id)).toBe(true)
    await db.asUser(a.staff.ADMIN.auth)
    expect(await db.q(`select id from audit_log`)).toHaveLength(0)

    await db.asUser(a.staff.OWNER.auth)
    await rejects(db, `insert into audit_log(store_id, action, summary) values ($1, 'X', 'palsu')`, [a.id], /permission denied/)
    await rejects(db, `update audit_log set summary = 'diubah'`, [], /permission denied/)
    await rejects(db, `delete from audit_log`, [], /permission denied/)
    await rejects(db, `select app.audit($1, 'X', 'palsu')`, [a.id], /permission denied/)
    await db.asAdmin()
    await db.q('set local role service_role')
    await rejects(db, `update audit_log set summary = 'diubah'`, [], /permission denied/)
    await rejects(db, `delete from audit_log`, [], /permission denied/)
    await db.q(`insert into audit_log(store_id, action, summary) values ($1, 'DEVICE_REVOKE', 'dari server')`, [a.id])
  }))

  it('PIN salah 5 kali tercatat sekali', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asAdmin()
    for (let i = 0; i < 7; i++) await db.q(`select public.login_record($1, $2, false)`, [a.deviceId, a.staff.CASHIER.id])
    const rows = await logs(db, a.id, 'LOGIN_LOCKED')
    expect(rows).toHaveLength(1)
    expect(rows[0].summary).toBe('PIN salah 5 kali: login Cashier dikunci sementara di perangkat Kasir 1 (K1)')
  }))
})
