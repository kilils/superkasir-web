/** Penyimpanan lokal (IndexedDB) untuk mode offline kasir. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

export type OpKind = 'open_shift' | 'save_open_order' | 'pay_order' | 'cancel_open_order'

export interface OutboxOp {
  seq?: number
  kind: OpKind
  args: Record<string, unknown>
  /** Teks singkat untuk daftar sinkron, mis. "Bayar INV…-K1-0003". */
  label: string
  /** Akun auth yang membuat transaksi ini; hanya dikirim dengan sesi akun yang sama. */
  authUserId: string
  orderId: string | null
  createdAt: string
  attempts: number
  /** Pernah gagal karena jaringan -> dikirim dengan penanda offline. */
  offline: boolean
  status: 'pending' | 'failed'
  error: string | null
}

interface SkDB extends DBSchema {
  kv: { key: string; value: unknown }
  outbox: { key: number; value: OutboxOp }
  receipts: { key: string; value: { id: string; savedAt: string; detail: unknown } }
}

let dbp: Promise<IDBPDatabase<SkDB>> | null = null
export function db() {
  dbp ??= openDB<SkDB>('superkasir', 1, {
    upgrade(d) {
      d.createObjectStore('kv')
      d.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
      d.createObjectStore('receipts', { keyPath: 'id' })
    },
  })
  return dbp
}

export const kvGet = async <T>(key: string) => (await (await db()).get('kv', key)) as T | undefined
export const kvSet = async (key: string, value: unknown) => { await (await db()).put('kv', JSON.parse(JSON.stringify(value)), key) }
export const kvDel = async (key: string) => { await (await db()).delete('kv', key) }

export async function outboxAll(): Promise<OutboxOp[]> {
  return (await db()).getAll('outbox')
}
export async function outboxAdd(op: OutboxOp): Promise<number> {
  return (await db()).add('outbox', JSON.parse(JSON.stringify(op)))
}
export async function outboxPut(op: OutboxOp) { await (await db()).put('outbox', JSON.parse(JSON.stringify(op))) }
export async function outboxDelete(seq: number) { await (await db()).delete('outbox', seq) }

export async function receiptSave(id: string, detail: unknown) {
  await (await db()).put('receipts', { id, savedAt: new Date().toISOString(), detail: JSON.parse(JSON.stringify(detail)) })
}
export async function receiptGet<T>(id: string): Promise<T | undefined> {
  return (await (await db()).get('receipts', id))?.detail as T | undefined
}
/** Hapus salinan struk lokal yang lebih tua dari 7 hari. */
export async function receiptPrune(days = 7) {
  const d = await db()
  const limit = Date.now() - days * 86_400_000
  for (const r of await d.getAll('receipts')) if (Date.parse(r.savedAt) < limit) await d.delete('receipts', r.id)
}
