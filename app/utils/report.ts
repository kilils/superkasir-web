import { formatRp } from '#shared/money'

export interface Named { name: string; total: number; count: number }
export interface SalesReport {
  from: string; to: string; timezone: string
  order_count: number; item_count: number; gross_sales: number; discounts: number; service_charge: number; tax: number
  net_sales: number; void_count: number; void_total: number; offline_count: number
  daily: { date: string; total: number; count: number }[]
  hourly: { hour: number; total: number; count: number }[]
  payments: { method: string; total: number; count: number }[]
  channels: Named[]; categories: Named[]; cashiers: Named[]
  branches?: (Named & { id: string; cogs?: number; gross_profit?: number })[]
  products: { name: string; qty: number; total: number; cost?: number; profit?: number; has_cost?: boolean; uncosted_qty?: number }[]
  /** HPP & laba kotor (tahap 4B). Laba kotor = penjualan setelah diskon (tanpa pajak & service) - HPP. */
  cogs?: number; gross_profit?: number; uncosted_qty?: number; uncosted_products?: string[]
}

/** Margin laba kotor (%) dari pendapatan setelah diskon. */
export function grossMargin(r: Pick<SalesReport, 'cogs' | 'gross_profit'>): number | null {
  const rev = (r.gross_profit ?? 0) + (r.cogs ?? 0)
  return rev > 0 ? Math.round(((r.gross_profit ?? 0) / rev) * 1000) / 10 : null
}

export const METHOD_LABEL: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', TRANSFER: 'Transfer Bank', EWALLET: 'E-Wallet' }

export const REVIEW_LABEL: Record<string, string> = {
  STOCK_NEGATIVE: 'Stok minus', VOUCHER_QUOTA: 'Kuota voucher terlampaui', VOUCHER_INACTIVE: 'Voucher tidak aktif',
  NUMBER_COLLISION: 'Nomor transaksi bentrok', PAID_AFTER_VOID: 'Dibayar setelah dibatalkan', PRICE_MISMATCH: 'Harga beda dari katalog',
  DOUBLE_PAYMENT: 'Pembayaran ganda', OPEN_ORDER_CONFLICT: 'Konflik open bill', OTHER: 'Lainnya',
}

export const avgTicket = (r: Pick<SalesReport, 'net_sales' | 'order_count'>) => (r.order_count ? Math.round(r.net_sales / r.order_count) : 0)

/** CSV laporan (pemisah titik koma agar rapi di Excel berbahasa Indonesia). */
export function reportCsv(r: SalesReport, storeName: string, branchLabel = ''): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows: unknown[][] = [
    [`Laporan Penjualan ${storeName}`], ...(branchLabel ? [['Cabang', branchLabel]] : []), [`Periode`, r.from === r.to ? r.from : `${r.from} s.d. ${r.to}`], [],
    ['Ringkasan'], ['Penjualan kotor', r.gross_sales], ['Diskon promo & voucher', -r.discounts], ['Service charge', r.service_charge],
    ['Pajak', r.tax], ['Penjualan bersih', r.net_sales], ['Transaksi', r.order_count], ['Item terjual', r.item_count],
    ['Rata-rata per transaksi', avgTicket(r)], ['Transaksi dibatalkan', r.void_count],
    ['HPP', r.cogs ?? 0], ['Laba kotor', r.gross_profit ?? 0], [],
    ['Per hari', 'Penjualan', 'Transaksi'], ...r.daily.map((d) => [d.date, d.total, d.count]), [],
    ['Per jam', 'Penjualan', 'Transaksi'], ...r.hourly.map((h) => [`${String(h.hour).padStart(2, '0')}:00`, h.total, h.count]), [],
    ['Metode pembayaran', 'Total', 'Transaksi'], ...r.payments.map((p) => [METHOD_LABEL[p.method] ?? p.method, p.total, p.count]), [],
    ['Channel', 'Total', 'Transaksi'], ...r.channels.map((c) => [c.name, c.total, c.count]), [],
    ['Kategori', 'Total', 'Porsi'], ...r.categories.map((c) => [c.name, c.total, c.count]), [],
    ...((r.branches?.length ?? 0) > 1 ? [['Cabang', 'Total', 'Transaksi', 'HPP', 'Laba kotor'], ...r.branches!.map((b) => [b.name, b.total, b.count, b.cogs ?? 0, b.gross_profit ?? 0]), []] : []),
    ['Kasir', 'Total', 'Transaksi'], ...r.cashiers.map((c) => [c.name, c.total, c.count]), [],
    ['Menu', 'Terjual', 'Total', 'HPP', 'Laba kotor'], ...r.products.map((p) => [p.name, p.qty, p.total, p.has_cost ? p.cost ?? 0 : '', p.has_cost ? p.profit ?? 0 : '']),
  ]
  return '﻿' + rows.map((row) => row.map(q).join(';')).join('\r\n')
}

export const rp = (n: number) => formatRp(n)
