import pg from 'pg'

/**
 * E2E butuh toko kosong (alur "Buat akun Owner").
 * Hanya boleh menghapus database lokal — tidak pernah database produksi.
 */
export default async function globalSetup() {
  const url = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
  const host = new URL(url).hostname
  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`E2E menolak mengosongkan database non-lokal (${host})`)
  }
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  try {
    const { rows } = await db.query<{ t: string }>(
      `select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname = 'public'`)
    if (rows.length) await db.query(`truncate ${rows.map(r => r.t).join(', ')} cascade`)
    await db.query(`delete from auth.users`)
  } finally {
    await db.end()
  }
}
