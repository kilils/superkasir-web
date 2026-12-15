import { defineStore } from 'pinia'
import { outboxAdd, outboxAll, outboxDelete, outboxPut, kvGet, kvSet, type OpKind, type OutboxOp } from '~/utils/idb'

export type RunResult<T> = { queued: false; data: T } | { queued: true; seq: number }

type Hook = (op: OutboxOp, data: unknown) => void | Promise<void>

/**
 * Antrean transaksi kasir. Setiap aksi (buka shift, simpan, bayar, batal) masuk antrean dulu,
 * lalu langsung dikirim bila tersambung. Bila jaringan putus, transaksi tetap tersimpan di
 * perangkat dan dikirim berurutan saat tersambung lagi. Semua RPC di server idempoten.
 */
export const useSync = defineStore('sync', {
  state: () => ({
    online: true,
    ops: [] as OutboxOp[],
    syncing: false,
    lastSyncAt: null as string | null,
    started: false,
  }),
  getters: {
    pending: (s) => s.ops.filter((o) => o.status === 'pending'),
    failed: (s) => s.ops.filter((o) => o.status === 'failed'),
    count: (s) => s.ops.length,
  },
  actions: {
    async start() {
      if (this.started || !import.meta.client) return
      this.started = true
      this.online = navigator.onLine
      window.addEventListener('online', () => { this.online = true; void this.flush() })
      window.addEventListener('offline', () => { this.online = false })
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void this.flush() })
      setInterval(() => { if (this.pending.length) void this.flush() }, 20_000)
      await this.reload()
      void this.flush()
    },
    async reload() {
      this.ops = (await outboxAll()).sort((a, b) => a.seq! - b.seq!)
    },

    /**
     * Masukkan aksi ke antrean lalu coba kirim. Hasil:
     * - terkirim -> { queued: false, data }
     * - tidak tersambung -> { queued: true } (akan dikirim otomatis)
     * - ditolak server -> dilempar sebagai Error, aksi dihapus dari antrean
     */
    async run<T>(kind: OpKind, args: Record<string, unknown>, label: string, orderId: string | null = null): Promise<RunResult<T>> {
      const authUserId = await currentAuthId()
      if (!authUserId) throw new Error('Sesi tidak valid. Silakan masuk lagi.')
      const op: OutboxOp = {
        kind, args, label, authUserId, orderId, createdAt: new Date().toISOString(),
        attempts: 0, offline: !this.online, status: 'pending', error: null,
      }
      const seq = await outboxAdd(op)
      op.seq = seq
      this.ops.push(op)
      const results = await this.flush()
      if (results.has(seq)) return { queued: false, data: results.get(seq) as T }
      const after = this.ops.find((o) => o.seq === seq)
      if (after?.status === 'failed') {
        await this.discard(seq)
        throw new Error(after.error ?? 'Transaksi ditolak')
      }
      return { queued: true, seq }
    },

    /** Kirim antrean berurutan. Berhenti saat jaringan putus; aksi yang ditolak ditandai gagal. */
    async flush(): Promise<Map<number, unknown>> {
      // Tunggu putaran yang sedang jalan, lalu kirim lagi (aksi baru mungkin belum ikut).
      while (flushing) await flushing.catch(() => {})
      const results = new Map<number, unknown>()
      const work = async () => {
        this.syncing = true
        try {
          await this.reload()
          const me = await currentAuthId()
          const remap = (await kvGet<Record<string, string>>('shiftRemap')) ?? {}
          for (const op of this.ops) {
            if (op.status !== 'pending' || op.authUserId !== me) continue
            try {
              const data = await rpc(op.kind, prepare(op, remap))
              await outboxDelete(op.seq!)
              results.set(op.seq!, data)
              this.online = true
              if (op.kind === 'open_shift') {
                const id = (data as { id: string }).id
                if (id !== (op.args.p as { id: string }).id) { remap[(op.args.p as { id: string }).id] = id; await kvSet('shiftRemap', remap) }
              }
              for (const h of hooks) await h(op, data)
            } catch (e) {
              op.attempts++
              if (isNetworkError(e)) {
                op.offline = true
                op.error = errorMessage(e)
                await outboxPut(op)
                this.online = false
                // Token kedaluwarsa: coba segarkan lalu biarkan putaran berikutnya mengirim ulang.
                if (/JWT/i.test(op.error)) await useSupabase().auth.refreshSession().catch(() => {})
                break
              }
              op.status = 'failed'
              op.error = errorMessage(e)
              await outboxPut(op)
            }
          }
          this.lastSyncAt = new Date().toISOString()
        } finally {
          this.syncing = false
          await this.reload()
        }
      }
      flushing = acquire(work).finally(() => { flushing = null })
      await flushing
      return results
    },

    async retry(seq: number) {
      const op = this.ops.find((o) => o.seq === seq)
      if (!op) return
      op.status = 'pending'
      op.error = null
      await outboxPut(op)
      await this.flush()
    },
    async discard(seq: number) {
      await outboxDelete(seq)
      this.ops = this.ops.filter((o) => o.seq !== seq)
      for (const h of discardHooks) await h(seq)
    },
  },
})

let flushing: Promise<void> | null = null
const hooks: Hook[] = []
const discardHooks: ((seq: number) => void | Promise<void>)[] = []
/** Dipanggil setelah aksi antrean berhasil terkirim (mis. perbarui nomor struk lokal). */
export const onSynced = (h: Hook) => { hooks.push(h) }
export const onDiscarded = (h: (seq: number) => void | Promise<void>) => { discardHooks.push(h) }

async function currentAuthId() {
  const { data } = await useSupabase().auth.getSession()
  return data.session?.user.id ?? null
}

/** Satu tab saja yang mengirim antrean pada satu waktu. */
function acquire(fn: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: { request: (n: string, f: () => Promise<void>) => Promise<void> } }).locks
  return locks ? locks.request('sk-sync', fn) : fn()
}

/** Tambahkan penanda offline & ganti id shift lokal yang sudah dipetakan server. */
function prepare(op: OutboxOp, remap: Record<string, string>) {
  const args = JSON.parse(JSON.stringify(op.args)) as Record<string, unknown>
  const p = args.p as Record<string, unknown> | undefined
  if (p && (op.kind === 'pay_order' || op.kind === 'save_open_order')) {
    if (op.offline) p.offline = true
    if (typeof p.shift_id === 'string' && remap[p.shift_id]) p.shift_id = remap[p.shift_id]
  }
  return args
}
