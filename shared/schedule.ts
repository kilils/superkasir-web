/**
 * Jadwal promo & voucher (sama dengan Schedule.kt).
 * daysMask: bit0 = Senin … bit6 = Minggu. Menit sejak 00:00; start > end = lewat tengah malam.
 * Tanggal "YYYY-MM-DD" (zona waktu toko).
 */
export interface Schedule {
  startDate?: string | null
  endDate?: string | null
  daysMask?: number
  startMinute?: number | null
  endMinute?: number | null
}

/** Waktu lokal toko. dow: 1 = Senin … 7 = Minggu. */
export interface LocalNow {
  date: string
  dow: number
  minute: number
}

export const ALL_DAYS = 0b1111111
export const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
export const DAY_LONG = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']

const dowIndex: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

/** Waktu sekarang di zona toko (default Asia/Jakarta). */
export function localNow(timeZone = 'Asia/Jakarta', at: Date = new Date()): LocalNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      weekday: 'short', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    dow: dowIndex[parts.weekday as string] ?? 1,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

/** Untuk tes: dari tanggal & jam lokal. */
export function localAt(date: string, hour: number, minute = 0): LocalNow {
  const d = new Date(`${date}T00:00:00Z`)
  const dow = ((d.getUTCDay() + 6) % 7) + 1
  return { date, dow, minute: hour * 60 + minute }
}

export function hasDay(mask: number, dow: number) {
  return (mask & (1 << (dow - 1))) !== 0
}

export function isScheduleActive(s: Schedule, now: LocalNow): boolean {
  if (s.startDate && now.date < s.startDate) return false
  if (s.endDate && now.date > s.endDate) return false
  if (!hasDay(s.daysMask ?? ALL_DAYS, now.dow)) return false
  if (s.startMinute != null && s.endMinute != null) {
    const m = now.minute
    const inWindow = s.startMinute <= s.endMinute ? m >= s.startMinute && m < s.endMinute : m >= s.startMinute || m < s.endMinute
    if (!inWindow) return false
  }
  return true
}

export function minuteLabel(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export function describeDays(mask: number): string {
  if (mask === ALL_DAYS) return 'Setiap hari'
  if (mask === 0b0011111) return 'Senin–Jumat'
  if (mask === 0b1100000) return 'Sabtu & Minggu'
  const names = DAY_LONG.filter((_, i) => (mask & (1 << i)) !== 0)
  return names.length === 1 ? `Setiap ${names[0]}` : names.join(', ')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
export function formatDate(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return `${day} ${MONTHS[(m ?? 1) - 1]} ${y}`
}

export function describeSchedule(s: Schedule): string {
  const parts: string[] = []
  if (s.startDate || s.endDate) {
    const a = s.startDate ? formatDate(s.startDate) : '…'
    const b = s.endDate ? formatDate(s.endDate) : '…'
    parts.push(s.startDate === s.endDate ? a : `${a} – ${b}`)
  }
  const mask = s.daysMask ?? ALL_DAYS
  if (mask !== ALL_DAYS) parts.push(describeDays(mask))
  if (s.startMinute != null && s.endMinute != null) parts.push(`${minuteLabel(s.startMinute)}–${minuteLabel(s.endMinute)}`)
  return parts.length ? parts.join(' • ') : 'Berlaku setiap saat'
}

export type ScheduleStatus = 'RUNNING' | 'WAITING' | 'UPCOMING' | 'ENDED' | 'INACTIVE'
export const SCHEDULE_STATUS_LABEL: Record<ScheduleStatus, string> = {
  RUNNING: 'Berjalan', WAITING: 'Di luar jadwal', UPCOMING: 'Akan datang', ENDED: 'Berakhir', INACTIVE: 'Nonaktif',
}
/** Status promo/voucher untuk daftar (sama dengan scheduleStatus di Android). */
export function scheduleStatus(active: boolean, s: Schedule, now: LocalNow): ScheduleStatus {
  if (!active) return 'INACTIVE'
  if (s.endDate && s.endDate < now.date) return 'ENDED'
  if (s.startDate && s.startDate > now.date) return 'UPCOMING'
  return isScheduleActive(s, now) ? 'RUNNING' : 'WAITING'
}
