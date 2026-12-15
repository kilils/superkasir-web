import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// PostgREST di Supabase memuat `safeupdate`: DELETE/UPDATE tanpa WHERE ditolak saat dipanggil dari aplikasi,
// padahal tes DB (sebagai postgres) tetap lolos. Pakai TRUNCATE untuk tabel sementara.
describe('migrasi', () => {
  it('tidak ada DELETE/UPDATE tanpa WHERE', () => {
    const dir = join(__dirname, '../../supabase/migrations')
    const bad: string[] = []
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
      // Hanya isi fungsi ($$ ... $$); pembaruan data satu kali saat migrasi berjalan sebagai superuser.
      const bodies = readFileSync(join(dir, f), 'utf8').replace(/--.*$/gm, '').split('$$').filter((_, i) => i % 2 === 1)
      for (const stmt of bodies.join(';').split(';')) {
        const s = stmt.replace(/\s+/g, ' ').trim()
        const m = /\b(delete from|update) [\w.]+( set\b|$)/i.exec(s)
        if (!m) continue
        const tail = s.slice(m.index)
        if (!/\bwhere\b/i.test(tail)) bad.push(`${f}: ${tail.slice(0, 80)}`)
      }
    }
    expect(bad).toEqual([])
  })
})
