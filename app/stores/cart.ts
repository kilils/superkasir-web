import { defineStore } from 'pinia'
import { emptyCart, priceCart, sameLine, type CartLine, type CartModifier, type CartState, type PricedCart } from '#shared/cart'
import { localNow } from '#shared/schedule'
import type { VoucherRule } from '#shared/pricing'
import type { Product } from '#shared/catalog'

const KEY = 'sk-cart'
const uuid = () => crypto.randomUUID()

/** Keranjang aktif di layar kasir (bertahan saat pindah layar & muat ulang halaman). */
export const useCart = defineStore('cart', {
  state: () => ({
    cart: emptyCart() as CartState,
    voucher: null as VoucherRule | null,
    /** Penanda waktu untuk menghitung ulang promo berjadwal. */
    tick: Date.now(),
    /** Id & nomor yang sudah disiapkan untuk pesanan baru (dipakai ulang bila kirim gagal & diulang). */
    draft: null as { id: string; number: string; createdAt: string } | null,
  }),
  getters: {
    priced(s): PricedCart {
      void s.tick
      const catalog = useCatalog()
      const session = useSession()
      return priceCart(s.cart, catalog.data, catalog.promoRules, s.voucher, session.settings, localNow(session.timezone))
    },
    itemCount: (s) => s.cart.lines.reduce((a, l) => a + l.qty, 0),
    isEmpty: (s) => s.cart.lines.length === 0,
    hasCustomerInfo: (s) => !!(s.cart.customerName.trim() || s.cart.tableNo.trim()),
  },
  actions: {
    persist() {
      localStorage.setItem(KEY, JSON.stringify({ cart: this.cart, voucher: this.voucher, draft: this.draft }))
    },
    restore() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
        if (v?.cart) { this.cart = { ...emptyCart(), ...v.cart }; this.voucher = v.voucher ?? null; this.draft = v.draft ?? null }
      } catch { /* abaikan */ }
    },
    add(product: Product, categoryName: string, qty: number, modifiers: CartModifier[], note: string) {
      const line: CartLine = {
        key: uuid(), productId: product.id, productName: product.name, categoryId: product.category_id, categoryName,
        qty, modifiers, note: note.trim(), sentQty: 0,
      }
      const idx = this.cart.lines.findIndex((l) => sameLine(l, line))
      const existing = this.cart.lines[idx]
      if (existing) existing.qty += qty
      else this.cart.lines.push(line)
      this.persist()
    },
    replaceLine(key: string, qty: number, modifiers: CartModifier[], note: string) {
      const l = this.cart.lines.find((x) => x.key === key)
      if (l) Object.assign(l, { qty, modifiers, note: note.trim() })
      this.persist()
    },
    changeQty(key: string, delta: number) {
      const l = this.cart.lines.find((x) => x.key === key)
      if (!l) return
      l.qty += delta
      if (l.qty <= 0) this.cart.lines = this.cart.lines.filter((x) => x.key !== key)
      this.persist()
    },
    remove(key: string) {
      this.cart.lines = this.cart.lines.filter((x) => x.key !== key)
      this.persist()
    },
    setChannel(id: string | null) { this.cart.channelId = id; this.persist() },
    setCustomer(name: string, table: string, note: string) {
      Object.assign(this.cart, { customerName: name.trim(), tableNo: table.trim(), note: note.trim() })
      this.persist()
    },
    setVoucher(v: VoucherRule | null) { this.voucher = v; this.cart.voucherCode = v?.code ?? null; this.persist() },
    markSent() { this.cart.lines.forEach((l) => (l.sentQty = l.qty)); this.persist() },
    setOrder(id: string, number: string, createdAt: string) {
      Object.assign(this.cart, { orderId: id, orderNumber: number, createdAt })
      this.persist()
    },
    clear(keepChannel = true) {
      this.cart = emptyCart(keepChannel ? this.cart.channelId : null)
      this.voucher = null
      this.draft = null
      this.persist()
    },
    load(state: CartState) { this.cart = state; this.voucher = null; this.draft = null; this.persist() },
  },
})
