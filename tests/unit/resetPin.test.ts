import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifyPin } from '../../server/utils/crypto'
import { DEFAULT_PINS } from '../../server/utils/recovery'

// Skrip darurat scripts/reset-pin memakai hash PIN bawaan yang ditulis langsung di SQL.
describe('skrip reset PIN', () => {
  const sql = readFileSync(join(__dirname, '../../scripts/reset-pin/reset-pin.sql'), 'utf8')

  it('hash di SQL cocok dengan PIN bawaan aplikasi', async () => {
    for (const [role, pin] of Object.entries(DEFAULT_PINS)) {
      const m = new RegExp(`when '${role}'\\s+then '(scrypt\\$[^']+)'`).exec(sql)
      expect(m, role).not.toBeNull()
      expect(await verifyPin(pin, m![1]!), role).toBe(true)
      expect(await verifyPin('0000', m![1]!), role).toBe(false)
      expect(sql).toContain(`when '${role}' then '${pin}'`) // tabel hasil menampilkan PIN yang sama
    }
  })

  it('berjalan dalam satu transaksi dan berhenti saat ada error', () => {
    expect(sql).toMatch(/\\set ON_ERROR_STOP on/)
    expect(sql).toMatch(/^begin;/m)
    expect(sql).toMatch(/^commit;/m)
  })
})
