/** Kelompok aksi di Log Aktivitas. */
export const AUDIT_GROUPS = {
  ORDER: { label: 'Transaksi', actions: ['ORDER_VOID', 'ORDER_CANCEL'] },
  SHIFT: { label: 'Shift', actions: ['SHIFT_OPEN', 'SHIFT_CLOSE'] },
  STOCK: { label: 'Stok & bahan', actions: ['STOCK', 'INGREDIENT', 'PURCHASE', 'OPNAME'] },
  MENU: { label: 'Menu & katalog', actions: ['MENU_CREATE', 'MENU_UPDATE', 'MENU_PRICE', 'MENU_DELETE', 'CATALOG', 'RECIPE', 'MENU_COST'] },
  PROMO: { label: 'Promo & voucher', actions: ['PROMO', 'VOUCHER'] },
  ACCESS: { label: 'Pengguna, perangkat & cabang', actions: ['BRANCH', 'STAFF_CREATE', 'STAFF_UPDATE', 'PIN_RESET', 'PIN_CHANGE', 'PIN_RECOVERY', 'PIN_RECOVERY_FAILED', 'LOGIN_LOCKED', 'DEVICE_REGISTER', 'DEVICE_AUTO_REGISTER', 'DEVICE_OPEN_ON', 'DEVICE_OPEN_OFF', 'DEVICE_UPDATE', 'DEVICE_REVOKE', 'STORE_SETUP'] },
  SETTINGS: { label: 'Pengaturan', actions: ['SETTINGS'] },
  REVIEW: { label: 'Tinjauan', actions: ['REVIEW_RESOLVE'] },
} as const
export type AuditGroup = keyof typeof AUDIT_GROUPS

export function auditGroup(action: string): AuditGroup {
  for (const [k, g] of Object.entries(AUDIT_GROUPS)) if ((g.actions as readonly string[]).includes(action)) return k as AuditGroup
  return 'SETTINGS'
}

/** Aksi yang perlu perhatian lebih (ditandai merah). */
export const AUDIT_SENSITIVE = new Set(['PIN_RECOVERY', 'PIN_RECOVERY_FAILED', 'ORDER_VOID', 'MENU_PRICE', 'MENU_DELETE', 'PIN_RESET', 'LOGIN_LOCKED', 'DEVICE_REVOKE', 'DEVICE_REGISTER', 'DEVICE_OPEN_ON', 'DEVICE_OPEN_OFF'])

export interface AuditRow {
  id: number; at: string; staff_name: string; staff_role: string; device_id: string | null; branch_id?: string | null; action: string; summary: string
  details: Record<string, unknown>
}

/** Nama pengaturan untuk rincian perubahan. */
export const FIELD_LABEL: Record<string, string> = {
  name: 'Nama', address: 'Alamat', phone: 'Telepon', receiptHeader: 'Teks atas struk', receiptFooter: 'Teks bawah struk',
  paperWidthMm: 'Lebar kertas', autoPrintReceipt: 'Cetak otomatis', receiptCopies: 'Salinan struk', printKitchenOnSave: 'Cetak tiket dapur',
  serviceEnabled: 'Service charge', servicePercent: 'Service (%)', taxEnabled: 'Pajak', taxPercent: 'Pajak (%)', taxName: 'Nama pajak',
  requireShift: 'Wajib shift', requireCustomerInfo: 'Wajib nama pemesan', defaultChannelId: 'Channel utama', kitchenDisplayEnabled: 'Layar dapur',
  unit: 'Satuan', pack_name: 'Nama kemasan', pack_size: 'Isi kemasan', low_stock: 'Batas menipis',
}
