#!/usr/bin/env node
// Terapkan migrasi supabase/migrations/*.sql ke project Supabase lewat Management API.
// Pemakaian:
//   SUPABASE_ACCESS_TOKEN=sbp_xxx SUPABASE_PROJECT_REF=abcd npm run db:migrate:remote
// Alternatif resmi: `npx supabase link --project-ref <ref>` lalu `npx supabase db push`.
// Migrasi yang sudah tercatat di supabase_migrations.schema_migrations dilewati.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const ref = process.env.SUPABASE_PROJECT_REF
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!ref || !token) {
  console.error('Isi SUPABASE_PROJECT_REF dan SUPABASE_ACCESS_TOKEN (Personal Access Token Supabase).')
  process.exit(1)
}
const dryRun = process.argv.includes('--dry-run')
const dir = new URL('../supabase/migrations/', import.meta.url)

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`)
  return text ? JSON.parse(text) : []
}

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`

await query(`
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (
    version text primary key, statements text[], name text);`)
const done = new Set((await query('select version from supabase_migrations.schema_migrations')).map(r => r.version))

const files = (await readdir(dir)).filter(f => /^\d+_.+\.sql$/.test(f)).sort()
let applied = 0
for (const file of files) {
  const [, version, name] = file.match(/^(\d+)_(.+)\.sql$/)
  if (done.has(version)) { console.log(`✓ ${file} (sudah)`); continue }
  if (dryRun) { console.log(`• ${file} (akan diterapkan)`); continue }
  const sql = await readFile(join(dir.pathname, file), 'utf8')
  process.stdout.write(`→ ${file} … `)
  await query(`begin;
${sql}
;
insert into supabase_migrations.schema_migrations (version, name, statements)
values (${lit(version)}, ${lit(name)}, array[]::text[]);
commit;`)
  console.log('OK')
  applied++
}
console.log(dryRun ? 'Dry run selesai.' : `Selesai: ${applied} migrasi baru diterapkan.`)
