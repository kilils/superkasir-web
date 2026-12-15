import pg from 'pg'
import { randomUUID } from 'node:crypto'

export const DB_URL = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

export type Role = 'OWNER' | 'ADMIN' | 'CASHIER' | 'KITCHEN'

/** Satu koneksi per tes, semua dalam transaksi yang di-rollback. */
export async function withTx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: DB_URL })
  await client.connect()
  try {
    await client.query('begin')
    return await fn(new Db(client))
  } finally {
    await client.query('rollback').catch(() => {})
    await client.end()
  }
}

export class Db {
  constructor(readonly c: pg.Client) {}

  async q<R = any>(sql: string, params: unknown[] = []): Promise<R[]> {
    return (await this.c.query(sql, params)).rows as R[]
  }
  async one<R = any>(sql: string, params: unknown[] = []): Promise<R> {
    const rows = await this.q<R>(sql, params)
    return rows[0]
  }

  /** Kembali ke postgres (bypass RLS) untuk menyiapkan data. */
  async asAdmin() {
    await this.c.query('reset role')
    await this.c.query(`select set_config('request.jwt.claims', '', true)`)
  }

  async asAnon() {
    await this.asAdmin()
    await this.c.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`)
    await this.c.query('set local role anon')
  }

  /** Masuk sebagai staf; sessionId = sesi PIN yang terikat perangkat (lihat bindSession). */
  async asUser(authUserId: string, sessionId?: string) {
    await this.asAdmin()
    await this.c.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: authUserId, role: 'authenticated', ...(sessionId ? { session_id: sessionId } : {}) }),
    ])
    await this.c.query('set local role authenticated')
  }

  /** Buat toko + data katalog + staf (dengan akun auth). */
  async makeStore(name = 'Toko Tes') {
    await this.asAdmin()
    const { id } = await this.one(`insert into stores(name) values ($1) returning id`, [name])
    await this.q(`select app.seed_catalog($1)`, [id])
    const staff: Record<Role, { id: string; auth: string }> = {} as any
    for (const role of ['OWNER', 'ADMIN', 'CASHIER', 'KITCHEN'] as Role[]) {
      const auth = randomUUID()
      await this.q(`insert into auth.users(id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')`, [
        auth, `${auth}@test.invalid`,
      ])
      const s = await this.one(
        `insert into staff(store_id, name, role, pin_hash, auth_user_id, all_branches) values ($1, $2, $3, 'x', $4, $5) returning id`,
        [id, role[0] + role.slice(1).toLowerCase(), role, auth, role === 'ADMIN'],
      )
      staff[role] = { id: s.id, auth }
    }
    const device = await this.one(
      `insert into devices(store_id, name, code, token_hash) values ($1, 'Kasir 1', 'K1', $2) returning id`,
      [id, randomUUID()],
    )
    return { id: id as string, staff, deviceId: device.id as string }
  }

  /** Sesi PIN staf di perangkat tertentu (seperti /api/auth/pin). */
  async bindSession(staffId: string, deviceId: string) {
    await this.asAdmin()
    const sid = randomUUID()
    await this.q(`select public.bind_session($1, $2, $3)`, [sid, staffId, deviceId])
    return sid
  }

  /** Cabang baru + perangkat kasir di cabang itu. */
  async makeBranch(storeId: string, name: string, code: string) {
    await this.asAdmin()
    const b = await this.one(`insert into branches(store_id, name, sort_order) values ($1, $2, 1) returning id`, [storeId, name])
    const d = await this.one(
      `insert into devices(store_id, branch_id, name, code, token_hash) values ($1, $2, $3, $4, $5) returning id`,
      [storeId, b.id, `Kasir ${name}`, code, randomUUID()],
    )
    return { id: b.id as string, deviceId: d.id as string }
  }

  async staffAt(storeId: string, name: string, role: Role, branchIds: string[], allBranches = false) {
    await this.asAdmin()
    const auth = randomUUID()
    await this.q(`insert into auth.users(id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')`, [auth, `${auth}@test.invalid`])
    const s = await this.one(`insert into staff(store_id, name, role, pin_hash, auth_user_id, all_branches) values ($1, $2, $3, 'x', $4, $5) returning id`,
      [storeId, name, role, auth, allBranches])
    await this.q(`delete from staff_branches where staff_id = $1`, [s.id])
    for (const b of branchIds) await this.q(`insert into staff_branches(staff_id, branch_id, store_id) values ($1, $2, $3)`, [s.id, b, storeId])
    return { id: s.id as string, auth }
  }

  async mainBranch(storeId: string): Promise<string> {
    await this.asAdmin()
    return (await this.one(`select app.main_branch($1) id`, [storeId])).id
  }

  async product(storeId: string, name: string) {
    await this.asAdmin()
    return this.one(`select * from products where store_id = $1 and name = $2`, [storeId, name])
  }
}

export interface ItemIn {
  product_id: string
  product_name: string
  unit_price: number
  qty: number
  modifiers_total?: number
  discount?: number
}

/** Payload bayar yang konsisten (tanpa pajak kecuali diberikan). */
export function paidPayload(opts: {
  items: ItemIn[]
  number?: string
  deviceId?: string
  promoDiscount?: number
  voucher?: { id: string; amount: number }
  service?: number
  tax?: number
  payments?: { method: string; amount: number; reference?: string }[]
  id?: string
}) {
  const items = opts.items.map((i) => {
    const gross = (i.unit_price + (i.modifiers_total ?? 0)) * i.qty
    return { ...i, modifiers_total: i.modifiers_total ?? 0, discount: i.discount ?? 0, line_total: gross - (i.discount ?? 0) }
  })
  const subtotal = items.reduce((a, i) => a + (i.unit_price + i.modifiers_total) * i.qty, 0)
  const promo = opts.promoDiscount ?? items.reduce((a, i) => a + i.discount, 0)
  const voucher = opts.voucher?.amount ?? 0
  const svc = opts.service ?? 0
  const tax = opts.tax ?? 0
  const total = subtotal - Math.min(subtotal, promo + voucher) + svc + tax
  const discounts = [] as any[]
  if (promo > 0) discounts.push({ source: 'PROMO', name: 'Promo', amount: promo })
  if (opts.voucher) discounts.push({ source: 'VOUCHER', ref_id: opts.voucher.id, name: 'Voucher', amount: voucher })
  return {
    id: opts.id ?? randomUUID(),
    number: opts.number ?? `INV261215-K1-${Math.floor(Math.random() * 9000 + 1000)}`,
    device_id: opts.deviceId,
    channel_name: 'Dine In',
    items,
    subtotal,
    promo_discount: promo,
    voucher_id: opts.voucher?.id,
    voucher_discount: voucher,
    service_charge: svc,
    tax,
    total,
    discounts,
    payments: opts.payments ?? [{ method: 'CASH', amount: total }],
  }
}
