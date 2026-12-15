import { onSynced } from '~/stores/sync'
import { receiptGet, receiptPrune, receiptSave } from '~/utils/idb'

/** Mulai antrean sinkron & service worker (mode offline kasir). */
export default defineNuxtPlugin(() => {
  // Struk digital untuk pelanggan: tanpa antrean sinkron & tanpa memasang aplikasi kasir.
  if (window.location.pathname.startsWith('/r/')) return
  const sync = useSync()
  // Nomor bisa diberi akhiran oleh server bila bentrok: samakan salinan struk lokal.
  onSynced(async (op, data) => {
    if (op.kind !== 'pay_order' || !op.orderId) return
    const number = (data as { number?: string })?.number
    const local = await receiptGet<{ order: { number: string } }>(op.orderId)
    if (local && number && local.order.number !== number) {
      local.order.number = number
      await receiptSave(op.orderId, local)
    }
  })
  onSynced(async (op) => {
    if (op.kind === 'save_open_order' || op.kind === 'cancel_open_order' || op.kind === 'pay_order') {
      const open = useOpenOrders()
      if (open.loaded) await open.applyOutbox()
    }
  })
  void sync.start()
  void receiptPrune().catch(() => {})

  if (!import.meta.dev && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const update = useAppUpdate()
      const watch = (w: ServiceWorker | null) => {
        if (!w) return
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) update.value = w })
      }
      if (reg.waiting && navigator.serviceWorker.controller) update.value = reg.waiting
      reg.addEventListener('updatefound', () => watch(reg.installing))
      setInterval(() => { void reg.update().catch(() => {}) }, 30 * 60_000)
    }).catch(() => {})
    // Muat ulang hanya saat versi baru menggantikan versi lama (bukan saat pertama kali dipasang).
    const hadController = !!navigator.serviceWorker.controller
    let reloading = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !hadController) return
      reloading = true
      location.reload()
    })
  }
})
