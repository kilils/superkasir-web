/** Format tanggal/jam Indonesia di zona waktu toko. */
function fmt(iso: string | Date, timeZone: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('id-ID', { timeZone, ...opts }).format(typeof iso === 'string' ? new Date(iso) : iso)
}
export const fmtTime = (iso: string | Date, tz: string) => fmt(iso, tz, { hour: '2-digit', minute: '2-digit' })
export const fmtDateTime = (iso: string | Date, tz: string) => fmt(iso, tz, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
/** "2026-12-15" -> "Sen, 15 Des 2026" (tanpa geser zona waktu). */
export function fmtDay(ymd: string, long = false) {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: long ? 'long' : 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(`${ymd}T00:00:00Z`))
}
export const fmtDayShort = (ymd: string) =>
  new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${ymd}T00:00:00Z`))
/** Tambah n hari ke "YYYY-MM-DD". */
export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Batas awal & akhir (ISO) satu hari lokal toko — untuk query rentang waktu. */
export function dayRange(ymd: string, timeZone: string): [string, string] {
  const start = zonedMidnight(ymd, timeZone)
  return [start.toISOString(), zonedMidnight(addDays(ymd, 1), timeZone).toISOString()]
}
function zonedMidnight(ymd: string, timeZone: string): Date {
  const guess = new Date(`${ymd}T00:00:00Z`)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(guess).map((p) => [p.type, p.value]))
  const asLocal = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute))
  return new Date(guess.getTime() - (asLocal - guess.getTime()))
}
