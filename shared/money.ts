/** Semua nominal uang dalam rupiah penuh (integer). Sama dengan Money.kt di Android. */

export function formatNumber(amount: number): string {
  const s = Math.abs(Math.trunc(amount)).toString()
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += '.'
    out += s[i]
  }
  return amount < 0 ? '-' + out : out
}

/** 17000 -> "Rp17.000", -5000 -> "-Rp5.000" */
export function formatRp(amount: number, withPrefix = true): string {
  const body = (withPrefix ? 'Rp' : '') + formatNumber(Math.abs(amount))
  return amount < 0 ? '-' + body : body
}

/** 17000 -> "17K", 17500 -> "17,5K" */
export function shortRp(amount: number): string {
  if (amount < 1000) return String(amount)
  if (amount % 1000 === 0) return `${amount / 1000}K`
  return `${(amount / 1000).toFixed(1).replace('.', ',')}K`
}

/** Ambil angka saja: "Rp 17.000" -> 17000 */
export function parseRp(input: string): number {
  const digits = (input ?? '').replace(/\D/g, '').slice(0, 15)
  return digits ? Number(digits) : 0
}

/** Persentase dari nominal, dibulatkan half-up ke rupiah (persen dibulatkan 2 desimal). */
export function percentOf(amount: number, percent: number): number {
  const p100 = Math.round(percent * 100)
  const raw = amount * p100
  return raw >= 0 ? Math.floor((raw + 5000) / 10000) : -Math.floor((-raw + 5000) / 10000)
}

/** Bulatkan ke atas ke kelipatan step (mis. 500). */
export function roundUp(amount: number, step: number): number {
  if (step <= 1) return amount
  const r = amount % step
  return r === 0 ? amount : amount + (step - r)
}

export function formatPercent(p: number): string {
  return Number.isInteger(p) ? `${p}%` : `${String(p).replace(/0+$/, '').replace(/\.$/, '')}%`
}
