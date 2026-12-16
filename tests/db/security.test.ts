import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withTx, paidPayload } from './helpers'

const PUBLIC_TABLES = ['stores', 'staff', 'devices', 'login_attempts', 'categories', 'products', 'channels',
  'product_channel_prices', 'modifier_groups', 'modifier_options', 'product_modifier_groups', 'promos', 'vouchers',
  'shifts', 'orders', 'order_items', 'order_discounts', 'payments', 'stock_movements', 'kitchen_tickets', 'review_items', 'audit_log',
  'branches', 'staff_branches', 'staff_sessions', 'product_branches',
  'ingredients', 'ingredient_branches', 'recipe_items', 'product_costs', 'ingredient_movements', 'purchases', 'purchase_items',
  'stock_opnames', 'stock_opname_items', 'order_item_costs', 'ip_attempts']

describe('RLS & hak akses', () => {
  it('semua tabel publik memakai RLS', () => withTx(async (db) => {
    const rows = await db.q(`select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`)
    expect(rows.length).toBe(PUBLIC_TABLES.length)
    for (const r of rows) expect(r.relrowsecurity, r.relname).toBe(true)
  }))

  it('server (service_role) punya hak tabel eksplisit; log audit hanya-tambah', () => withTx(async (db) => {
    const rows = await db.q(`select c.relname,
        has_table_privilege('service_role', c.oid, 'SELECT') s, has_table_privilege('service_role', c.oid, 'INSERT') i,
        has_table_privilege('service_role', c.oid, 'UPDATE') u, has_table_privilege('service_role', c.oid, 'DELETE') d
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`)
    for (const r of rows) {
      expect([r.s, r.i], r.relname).toEqual([true, true])
      if (r.relname === 'audit_log') expect([r.u, r.d], r.relname).toEqual([false, false])
    }
  }))

  it('anon tidak bisa membaca tabel apa pun', () => withTx(async (db) => {
    await db.makeStore()
    await db.asAnon()
    for (const t of PUBLIC_TABLES) {
      await db.q('savepoint s')
      await expect(db.q(`select * from public.${t} limit 1`), t).rejects.toThrow(/permission denied/)
      await db.q('rollback to savepoint s')
    }
  }))

  it('anon tidak bisa memanggil RPC', () => withTx(async (db) => {
    await db.asAnon()
    await expect(db.q(`select public.pay_order('{}')`)).rejects.toThrow(/permission denied/)
  }))

  it('staf hanya melihat data tokonya sendiri', () => withTx(async (db) => {
    const a = await db.makeStore('Toko A')
    const b = await db.makeStore('Toko B')
    await db.asUser(a.staff.CASHIER.auth)
    const stores = await db.q(`select id from stores`)
    expect(stores.map((s) => s.id)).toEqual([a.id])
    const prods = await db.q(`select distinct store_id from products`)
    expect(prods.map((p) => p.store_id)).toEqual([a.id])
    const staff = await db.q(`select id, store_id from staff`)
    expect(staff.every((s) => s.store_id === a.id)).toBe(true)
    expect(b.id).not.toBe(a.id)
  }))

  it('hash PIN dan perangkat tidak bisa dibaca klien', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asUser(a.staff.OWNER.auth)
    await db.q('savepoint s')
    await expect(db.q(`select pin_hash from staff`)).rejects.toThrow(/permission denied/)
    await db.q('rollback to savepoint s')
    await expect(db.q(`select * from devices`)).rejects.toThrow(/permission denied/)
  }))

  it('pengguna auth yang bukan staf tidak melihat apa pun', () => withTx(async (db) => {
    await db.makeStore()
    const stranger = randomUUID()
    await db.q(`insert into auth.users(id, email, aud, role) values ($1, 'x@test.invalid', 'authenticated', 'authenticated')`, [stranger])
    await db.asUser(stranger)
    expect(await db.q(`select * from products`)).toEqual([])
    expect(await db.q(`select * from stores`)).toEqual([])
    await expect(db.q(`select public.pay_order('{}')`)).rejects.toThrow(/Sesi tidak valid/)
  }))

  it('staf nonaktif kehilangan akses', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.q(`update staff set is_active = false where id = $1`, [a.staff.CASHIER.id])
    await db.asUser(a.staff.CASHIER.auth)
    expect(await db.q(`select * from products`)).toEqual([])
  }))

  it('kasir tidak bisa mengubah katalog, admin bisa', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asUser(a.staff.CASHIER.auth)
    const r = await db.q(`update products set price = 1 returning id`)
    expect(r).toEqual([])
    await db.q('savepoint s')
    await expect(db.q(`insert into categories(store_id, name) values ($1, 'X')`, [a.id])).rejects.toThrow(/row-level security/)
    await db.q('rollback to savepoint s')
    await db.asUser(a.staff.ADMIN.auth)
    const r2 = await db.q(`update products set price = price where name = 'Teh' returning id`)
    expect(r2.length).toBe(1)
  }))

  it('admin toko lain tidak bisa menyisipkan data ke toko ini', () => withTx(async (db) => {
    const a = await db.makeStore('A')
    const b = await db.makeStore('B')
    await db.asUser(b.staff.ADMIN.auth)
    await expect(db.q(`insert into categories(store_id, name) values ($1, 'Susupan')`, [a.id])).rejects.toThrow(/row-level security/)
  }))

  it('pesanan tidak bisa ditulis langsung (harus lewat RPC)', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asUser(a.staff.OWNER.auth)
    await expect(db.q(`insert into orders(id, store_id, number, status, created_at, cashier_name)
      values (gen_random_uuid(), $1, 'X1', 'PAID', now(), 'x')`, [a.id])).rejects.toThrow(/permission denied/)
  }))

  it('dapur tidak bisa membaca pesanan & tidak bisa bayar', () => withTx(async (db) => {
    const a = await db.makeStore()
    const teh = await db.product(a.id, 'Teh')
    await db.asUser(a.staff.KITCHEN.auth)
    expect(await db.q(`select * from orders`)).toEqual([])
    const p = paidPayload({ items: [{ product_id: teh.id, product_name: 'Teh', unit_price: 2000, qty: 1 }] })
    await expect(db.q(`select public.pay_order($1)`, [p])).rejects.toThrow(/Akses ditolak/)
  }))

  it('fungsi login hanya untuk server', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asUser(a.staff.OWNER.auth)
    await expect(db.q(`select public.login_record($1, $2, false)`, [a.deviceId, a.staff.CASHIER.id])).rejects.toThrow(/permission denied/)
  }))

  it('fungsi internal app.* tidak bisa dipanggil klien', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asUser(a.staff.OWNER.auth)
    await expect(db.q(`select app.add_review($1, 'OTHER', null, 'x')`, [a.id])).rejects.toThrow(/permission denied/)
  }))
})

describe('perlindungan tebak PIN', () => {
  it('5 kali salah dikunci 30 detik, lalu berlipat, maks 15 menit, reset saat benar', () => withTx(async (db) => {
    const a = await db.makeStore()
    await db.asAdmin()
    const dev = a.deviceId, st = a.staff.CASHIER.id
    let r: any
    for (let i = 1; i <= 4; i++) {
      r = (await db.one(`select public.login_record($1, $2, false) r`, [dev, st])).r
      expect(r.attempts_left).toBe(5 - i)
      expect(r.locked_until).toBeNull()
    }
    r = (await db.one(`select public.login_record($1, $2, false) r`, [dev, st])).r
    const lock1 = (await db.one(`select extract(epoch from (locked_until - now())) s from login_attempts`)).s
    expect(Number(lock1)).toBeCloseTo(30, 0)
    await db.q(`select public.login_record($1, $2, false)`, [dev, st])
    const lock2 = (await db.one(`select extract(epoch from (locked_until - now())) s from login_attempts`)).s
    expect(Number(lock2)).toBeCloseTo(60, 0)
    expect((await db.one(`select public.login_locked_until($1, $2) t`, [dev, st])).t).not.toBeNull()
    for (let i = 0; i < 20; i++) await db.q(`select public.login_record($1, $2, false)`, [dev, st])
    const lockMax = (await db.one(`select extract(epoch from (locked_until - now())) s from login_attempts`)).s
    expect(Number(lockMax)).toBeCloseTo(900, 0)
    await db.q(`select public.login_record($1, $2, true)`, [dev, st])
    expect(await db.q(`select * from login_attempts`)).toEqual([])
  }))
})
