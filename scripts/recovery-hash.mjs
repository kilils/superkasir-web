// Buat hash untuk NUXT_RECOVERY_CODE_HASH dari kode pemulihan.
//   node scripts/recovery-hash.mjs            -> ketik kode (tidak tampil), atau
//   node scripts/recovery-hash.mjs --generate -> buat kode acak + hash-nya
// Simpan KODE di tempat aman (pengelola kata sandi). Yang dipasang di Netlify hanya HASH-nya.
import { randomBytes, scrypt as scryptCb } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb)
const P = { N: 16384, r: 8, p: 1 }

async function hash(code) {
  const salt = randomBytes(16)
  const key = await scrypt(code, salt, 32, P)
  return ['scrypt', P.N, P.r, P.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

function readHidden(prompt) {
  return new Promise((resolve) => {
    process.stdout.write(prompt)
    const stdin = process.stdin
    if (!stdin.isTTY) { let d = ''; stdin.on('data', (c) => (d += c)); stdin.on('end', () => resolve(d.trim())); return }
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8')
    let s = ''
    stdin.on('data', (ch) => {
      if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); process.stdout.write('\n'); resolve(s.trim()) }
      else if (ch === '\u0003') process.exit(1)
      else if (ch === '\u007f') s = s.slice(0, -1)
      else s += ch
    })
  })
}

let code
if (process.argv.includes('--generate')) {
  // 20 karakter dari huruf & angka yang tidak mirip (tanpa 0/O, 1/l/I), dikelompokkan agar mudah disalin.
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'
  const raw = [...randomBytes(20)].map((b) => abc[b % abc.length]).join('')
  code = raw.match(/.{1,5}/g).join('-')
  console.log(`Kode pemulihan (SIMPAN, tidak bisa dilihat lagi):\n  ${code}\n`)
} else {
  code = await readHidden('Kode pemulihan (min. 16 karakter): ')
}
if (code.length < 16 || code.length > 200) {
  console.error('Kode harus 16–200 karakter.')
  process.exit(1)
}
console.log(`NUXT_RECOVERY_CODE_HASH=${await hash(code)}`)
