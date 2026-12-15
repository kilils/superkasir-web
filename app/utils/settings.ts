/** Pengaturan toko (disimpan di stores.settings). Default sama dengan Android. */
export interface StoreSettings {
  receiptHeader: string
  receiptFooter: string
  paperWidthMm: 58 | 80
  autoPrintReceipt: boolean
  receiptCopies: number
  printKitchenOnSave: boolean
  serviceEnabled: boolean
  servicePercent: number
  taxEnabled: boolean
  taxPercent: number
  taxName: string
  requireShift: boolean
  requireCustomerInfo: boolean
  defaultChannelId: string
  kitchenDisplayEnabled: boolean
  logoUrl: string | null
  qrisImageUrl: string | null
}

export const DEFAULT_SETTINGS: StoreSettings = {
  receiptHeader: '',
  receiptFooter: 'Terima kasih, selamat menikmati!\nIG @ayamwarkopsofiah',
  paperWidthMm: 58,
  autoPrintReceipt: false,
  receiptCopies: 1,
  printKitchenOnSave: false,
  serviceEnabled: false,
  servicePercent: 5,
  taxEnabled: false,
  taxPercent: 10,
  taxName: 'PB1',
  requireShift: true,
  requireCustomerInfo: true,
  defaultChannelId: '',
  kitchenDisplayEnabled: true,
  logoUrl: null,
  qrisImageUrl: null,
}

export const ROLE_LABEL = { OWNER: 'Owner', ADMIN: 'Admin', CASHIER: 'Kasir', KITCHEN: 'Dapur' } as const
export type Role = keyof typeof ROLE_LABEL
const LEVEL: Record<Role, number> = { OWNER: 3, ADMIN: 2, CASHIER: 1, KITCHEN: 0 }
export const roleAtLeast = (r: Role | undefined | null, min: Role) => !!r && LEVEL[r] >= LEVEL[min]

export const PAYMENT_METHODS = {
  CASH: { label: 'Tunai', needsReference: false },
  QRIS: { label: 'QRIS', needsReference: false },
  TRANSFER: { label: 'Transfer Bank', needsReference: true },
  EWALLET: { label: 'E-Wallet', needsReference: true },
} as const
export type PaymentMethod = keyof typeof PAYMENT_METHODS
export const BANKS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI']
export const EWALLETS = ['GoPay', 'OVO', 'DANA', 'ShopeePay', 'LinkAja']
