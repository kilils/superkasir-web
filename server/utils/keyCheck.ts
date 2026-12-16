/**
 * Diagnosis saat Supabase menolak NUXT_SUPABASE_SECRET_KEY. Hanya dipanggil setelah key DITOLAK,
 * jadi potongan awal key yang ditampilkan (sama seperti yang terlihat di dashboard Supabase) tidak berbahaya.
 */
/** Masalah bentuk URL/key yang terlihat tanpa menghubungi Supabase; null bila bentuknya wajar. */
export function secretKeyFormatProblem(url: string, key: string): string | null {
  const hint = `Key yang terbaca server: ${key.slice(0, 15)}… (${key.length} karakter)`
  const u = (() => { try { return new URL(url) } catch { return null } })()
  if (!u || !/^https?:$/.test(u.protocol)) return `NUXT_PUBLIC_SUPABASE_URL tidak berbentuk https://<ref>.supabase.co (terbaca: "${url}")`
  // Pemeriksaan ref hanya untuk Supabase hosted (Supabase lokal memakai http://127.0.0.1:54321).
  const hosted = u.host.endsWith('.supabase.co')
  if (hosted && !/^[a-z0-9]{20}\.supabase\.co$/.test(u.host)) return `NUXT_PUBLIC_SUPABASE_URL tidak berbentuk https://<ref>.supabase.co (terbaca: "${url}")`
  if (u.pathname !== '/' && u.pathname !== '') return `NUXT_PUBLIC_SUPABASE_URL jangan memakai path (hapus "${u.pathname}")`
  const ref = hosted ? u.host.split('.')[0] : null
  if (key !== key.trim() || /\s/.test(key)) return `Nilai key mengandung spasi atau baris baru. Hapus lalu tempel ulang. ${hint}`
  if (/^["'`]|["'`]$/.test(key)) return `Nilai key diapit tanda kutip. Hapus tanda kutipnya. ${hint}`
  if (/[•*…]/.test(key)) return `Key yang tertempel masih tersamar (ada titik/bintang). Di Supabase tekan ikon salin (copy), jangan menyalin teks yang tersamar. ${hint}`
  if (key.startsWith('sb_publishable_')) return 'Yang diisi adalah publishable key. NUXT_SUPABASE_SECRET_KEY harus secret key (sb_secret_…)'
  if (key.startsWith('eyJ')) {
    try {
      const p = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')) as { role?: string; ref?: string }
      if (p.role !== 'service_role') return `Key lama (JWT) ini ber-role "${p.role}". Pakai secret key (sb_secret_…)`
      if (ref && p.ref && p.ref !== ref) return `Key milik project lain (${p.ref}), sedangkan URL mengarah ke project ${ref}`
    } catch { return 'Key lama (JWT) rusak. Pakai secret key (sb_secret_…)' }
  } else if (!key.startsWith('sb_secret_')) {
    return `Key tidak diawali sb_secret_. ${hint}`
  }
  return null
}

export function describeSecretKeyProblem(url: string, key: string): string {
  const found = secretKeyFormatProblem(url, key)
  if (found) return found
  const hint = `Key yang terbaca server: ${key.slice(0, 15)}… (${key.length} karakter)`
  const ref = new URL(url).host.split('.')[0]
  return `Project ${ref} tidak mengenali key ini: mungkin key dari project lain, sudah dihapus, atau Netlify belum deploy ulang setelah env diganti. ${hint} — cocokkan dengan Supabase › Project Settings › API Keys`
}
