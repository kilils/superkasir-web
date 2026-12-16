import { describe, expect, it } from 'vitest'
import { describeSecretKeyProblem as d, secretKeyFormatProblem as f } from '../../server/utils/keyCheck'

const URL_OK = 'https://nwwudkpvqcofesulcjdb.supabase.co'
const jwt = (p: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(p)).toString('base64url')}.sig`

describe('describeSecretKeyProblem', () => {
  it('mengenali URL salah', () => {
    expect(d('nwwudkpvqcofesulcjdb', 'sb_secret_x')).toMatch(/tidak berbentuk/)
    expect(d(URL_OK + '/rest/v1/', 'sb_secret_x')).toMatch(/path/)
  })
  it('Supabase lokal & key lokal yang wajar tidak dianggap salah format', () => {
    expect(f('http://127.0.0.1:54321', 'sb_secret_' + 'Ab3-_x'.repeat(5))).toBeNull()
    expect(f('http://127.0.0.1:54321', jwt({ iss: 'supabase-demo', role: 'service_role' }))).toBeNull()
    expect(f(URL_OK, 'sb_secret_' + 'a'.repeat(31))).toBeNull()
  })
  it('mengenali nilai key yang rusak saat ditempel', () => {
    expect(d(URL_OK, 'sb_secret_abc ')).toMatch(/spasi/)
    expect(d(URL_OK, '"sb_secret_abc"')).toMatch(/kutip/)
    expect(d(URL_OK, 'sb_secret_ol9wy••••••')).toMatch(/tersamar/)
  })
  it('mengenali key yang tertukar / salah jenis', () => {
    expect(d(URL_OK, 'sb_publishable_abc')).toMatch(/publishable/)
    expect(d(URL_OK, jwt({ role: 'anon', ref: 'nwwudkpvqcofesulcjdb' }))).toMatch(/anon/)
    expect(d(URL_OK, jwt({ role: 'service_role', ref: 'projectlainxxxxxxxxx' }))).toMatch(/project lain/)
    expect(d(URL_OK, 'abc')).toMatch(/sb_secret_/)
  })
  it('key berbentuk benar tapi tidak dikenal: tampilkan potongan awal saja', () => {
    const k = 'sb_secret_p3t3U' + 'x'.repeat(26)
    const m = d(URL_OK, k)
    expect(m).toMatch(/tidak mengenali/)
    expect(m).toContain('sb_secret_p3t3U…')
    expect(m).not.toContain('x'.repeat(5))
  })
})
