/**
 * Struk berbasis teks lebar tetap (32 kolom = 58 mm, 48 kolom = 80 mm) — sama dengan ReceiptFormatter Android.
 * Dipakai untuk cetak lewat browser, struk digital, dan nanti ESC/POS.
 */
import { formatNumber, formatPercent } from './money'

export interface RLine { text: string; bold?: boolean; big?: boolean; align?: 'left' | 'center' }

export class ReceiptDoc {
  lines: RLine[] = []
  constructor(readonly cols: number) {}
  private wrap(s: string, width: number): string[] {
    const out: string[] = []
    for (const para of s.split('\n')) {
      const indent = /^\s*/.exec(para)![0]
      const w = Math.max(4, width - indent.length)
      let line = ''
      for (const word of para.trim().split(/\s+/)) {
        if (!line) line = word
        else if ((line + ' ' + word).length <= w) line += ' ' + word
        else { out.push(indent + line); line = word }
        while (line.length > w) { out.push(indent + line.slice(0, w)); line = line.slice(w) }
      }
      out.push(indent + line)
    }
    return out
  }
  center(s: string, opts: { bold?: boolean; big?: boolean } = {}) {
    const width = opts.big ? Math.floor(this.cols / 2) : this.cols
    for (const l of this.wrap(s, width)) this.lines.push({ text: l, align: 'center', ...opts })
  }
  text(s: string, opts: { bold?: boolean } = {}) {
    for (const l of this.wrap(s, this.cols)) this.lines.push({ text: l, ...opts })
  }
  row(left: string, right: string, opts: { bold?: boolean; big?: boolean } = {}) {
    const width = opts.big ? Math.floor(this.cols / 2) : this.cols
    const space = width - right.length - 1
    const ls = this.wrap(left, Math.max(8, space))
    ls.forEach((l, i) => {
      const r = i === ls.length - 1 ? right : ''
      this.lines.push({ text: l + ' '.repeat(Math.max(1, width - l.length - r.length)) + r, ...opts })
    })
  }
  separator(ch = '-') { this.lines.push({ text: ch.repeat(this.cols) }) }
  feed(n = 1) { for (let i = 0; i < n; i++) this.lines.push({ text: '' }) }
}

export interface ReceiptOrder {
  number: string; status: string; created_at: string; paid_at: string | null; cashier_name: string; channel_name: string
  table_no: string; customer_name: string; subtotal: number; service_charge: number; tax: number; total: number
  change_amount: number; void_reason: string | null
}
export interface ReceiptItem {
  product_name: string; qty: number; unit_price: number; modifiers_total: number; discount: number; promo_name: string | null
  note: string; modifiers: { option_name: string; price: number }[]
}
export interface ReceiptStore {
  name: string; address: string; phone: string; receiptHeader: string; receiptFooter: string
  /** Diisi bila toko punya lebih dari satu cabang. */
  branchName?: string
  servicePercent: number; taxName: string; taxPercent: number; paperWidthMm: number
}

const METHOD: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', TRANSFER: 'Transfer Bank', EWALLET: 'E-Wallet' }
const m = (v: number) => formatNumber(Number(v))

export function receiptDateTime(iso: string, timeZone = 'Asia/Jakarta') {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

export function buildReceipt(o: ReceiptOrder, items: ReceiptItem[], discounts: { source: string; name: string; amount: number }[],
  payments: { method: string; amount: number; reference: string }[], s: ReceiptStore, opts: { reprint?: boolean; timeZone?: string } = {}) {
  const doc = new ReceiptDoc(s.paperWidthMm >= 80 ? 48 : 32)
  doc.center(s.name, { bold: true, big: true })
  if (s.branchName) doc.center(`Cabang ${s.branchName}`)
  if (s.address) doc.center(s.address)
  if (s.phone) doc.center(s.phone)
  if (s.receiptHeader) doc.center(s.receiptHeader)
  doc.separator()
  doc.row(o.number, receiptDateTime(o.paid_at ?? o.created_at, opts.timeZone))
  doc.row(`Kasir: ${o.cashier_name}`, o.channel_name)
  if (o.table_no || o.customer_name) {
    doc.separator()
    if (o.table_no) doc.center(`MEJA ${o.table_no}`, { bold: true, big: true })
    if (o.customer_name) doc.center(`Pemesan: ${o.customer_name}`, { bold: true })
  }
  if (o.status === 'OPEN') doc.center('** BELUM DIBAYAR **', { bold: true })
  doc.separator()
  for (const i of items) {
    doc.text(i.product_name, { bold: true })
    for (const mod of i.modifiers ?? []) doc.text(`  + ${mod.option_name}` + (Number(mod.price) > 0 ? ` (${m(mod.price)})` : ''))
    if (i.note) doc.text(`  * ${i.note}`)
    const unit = Number(i.unit_price) + Number(i.modifiers_total)
    doc.row(`  ${i.qty} x ${m(unit)}`, m(unit * i.qty))
    if (Number(i.discount) > 0) doc.row(`  ${i.promo_name ?? 'Diskon'}`, `-${m(i.discount)}`)
  }
  doc.separator()
  doc.row(`Subtotal (${items.reduce((a, i) => a + i.qty, 0)} item)`, m(o.subtotal))
  const linePromo = items.reduce((a, i) => a + Number(i.discount), 0)
  if (linePromo > 0) doc.row('Total promo item', `-${m(linePromo)}`)
  const lineNames = new Set(items.map((i) => i.promo_name).filter(Boolean))
  for (const d of discounts) if (!(d.source === 'PROMO' && lineNames.has(d.name))) doc.row(d.name, `-${m(d.amount)}`)
  if (Number(o.service_charge) > 0) doc.row(`Service ${formatPercent(s.servicePercent)}`, m(o.service_charge))
  if (Number(o.tax) > 0) doc.row(`${s.taxName} ${formatPercent(s.taxPercent)}`, m(o.tax))
  doc.separator('=')
  doc.row('TOTAL', 'Rp' + m(o.total), { bold: true, big: doc.cols >= 48 })
  doc.separator('=')
  for (const p of payments) {
    const label = (METHOD[p.method] ?? p.method) + (p.reference ? ` (${p.reference})` : '')
    doc.row(label, m(p.method === 'CASH' ? Number(p.amount) + Number(o.change_amount) : p.amount))
  }
  if (Number(o.change_amount) > 0) doc.row('Kembali', m(o.change_amount), { bold: true })
  if (o.status === 'VOID') {
    doc.feed(); doc.center('*** TRANSAKSI DIBATALKAN ***', { bold: true })
    if (o.void_reason) doc.center(`Alasan: ${o.void_reason}`)
  }
  if (opts.reprint) { doc.feed(); doc.center('-- CETAK ULANG --') }
  if (s.receiptFooter) { doc.feed(); doc.center(s.receiptFooter) }
  return doc
}

export interface ShiftReportData {
  storeName: string; branchName?: string; openedAt: string; openedBy: string; closedAt: string | null; closedBy: string | null
  orderCount: number; discounts: number; sales: number; payments: { method: string; total: number; count: number }[]
  openingCash: number; expectedCash: number; closingCash: number | null; note: string; paperWidthMm: number
}

export function buildShiftReport(d: ShiftReportData, timeZone?: string) {
  const doc = new ReceiptDoc(d.paperWidthMm >= 80 ? 48 : 32)
  doc.center(d.storeName, { bold: true })
  if (d.branchName) doc.center(`Cabang ${d.branchName}`)
  doc.center('LAPORAN TUTUP SHIFT', { bold: true })
  doc.separator()
  doc.row('Dibuka', receiptDateTime(d.openedAt, timeZone))
  doc.row('Oleh', d.openedBy)
  if (d.closedAt) doc.row('Ditutup', receiptDateTime(d.closedAt, timeZone))
  if (d.closedBy) doc.row('Oleh', d.closedBy)
  doc.separator()
  doc.row('Transaksi', String(d.orderCount))
  doc.row('Total diskon', m(d.discounts))
  doc.row('Total penjualan', m(d.sales), { bold: true })
  doc.separator()
  doc.text('Per metode bayar:')
  for (const p of d.payments) doc.row(`  ${METHOD[p.method] ?? p.method} (${p.count})`, m(p.total))
  if (!d.payments.length) doc.text('  -')
  doc.separator()
  const cash = d.payments.find((p) => p.method === 'CASH')?.total ?? 0
  doc.row('Modal awal', m(d.openingCash))
  doc.row('Penjualan tunai', m(cash))
  doc.row('Kas seharusnya', m(d.expectedCash), { bold: true })
  if (d.closingCash != null) {
    doc.row('Kas dihitung', m(d.closingCash))
    const diff = d.closingCash - d.expectedCash
    doc.row('Selisih', (diff > 0 ? '+' : '') + m(diff), { bold: true })
  }
  if (d.note) doc.text(`Catatan: ${d.note}`)
  return doc
}

export interface KitchenTicketData {
  paperWidthMm: number; number: string | null; channelName: string; customerName: string; tableNo: string; cashierName: string
  isAddition: boolean; note: string; at: string
  items: { name: string; qty: number; modifiers: string[]; note: string }[]
}

/** Tiket dapur cetak (bila dapur memakai printer, bukan layar) — sama dengan kitchenTicket di Android. */
export function buildKitchenTicket(d: KitchenTicketData, timeZone?: string) {
  const doc = new ReceiptDoc(d.paperWidthMm >= 80 ? 48 : 32)
  doc.center(d.isAddition ? 'TAMBAHAN PESANAN' : 'TIKET DAPUR', { bold: true, big: true })
  doc.separator()
  if (d.tableNo) doc.center(`MEJA ${d.tableNo}`, { bold: true, big: true })
  if (d.customerName) doc.center(`Pemesan: ${d.customerName}`, { bold: true })
  doc.row(d.number ?? '-', receiptDateTime(d.at, timeZone))
  doc.row(d.channelName, `Kasir: ${d.cashierName}`)
  doc.separator()
  for (const i of d.items) {
    doc.text(`${i.qty} x ${i.name}`, { bold: true })
    for (const mod of i.modifiers) doc.text(`    + ${mod}`)
    if (i.note) doc.text(`    * ${i.note}`, { bold: true })
  }
  if (d.note) { doc.separator(); doc.text(`Catatan: ${d.note}`, { bold: true }) }
  doc.separator()
  return doc
}

/** Halaman tes printer. */
export function buildTestPage(storeName: string, paperWidthMm: number, printerName: string) {
  const doc = new ReceiptDoc(paperWidthMm >= 80 ? 48 : 32)
  doc.center(storeName, { bold: true })
  doc.center('TES PRINTER', { bold: true, big: true })
  doc.center(`Kertas ${paperWidthMm >= 80 ? 80 : 58}mm - ${doc.cols} karakter`)
  if (printerName) doc.center(printerName)
  doc.separator()
  doc.text('1234567890'.repeat(5).slice(0, doc.cols))
  doc.row('Kiri', 'Kanan')
  doc.row('Paket Komplit Pedas BBQ Mozzarella', '28.000')
  doc.text('Teks tebal', { bold: true })
  doc.separator('=')
  doc.center('Printer siap digunakan!')
  return doc
}
