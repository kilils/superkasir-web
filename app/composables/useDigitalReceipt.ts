/** Link struk digital publik (berlaku 7 hari sejak dibayar). */
export function receiptLink(token: string | null | undefined, expiresAt?: string | null): string | null {
  if (!token || import.meta.server) return null
  if (expiresAt && new Date(expiresAt).getTime() < Date.now()) return null
  return `${window.location.origin}/r/${token}`
}

export async function shareReceipt(url: string, storeName: string, number: string) {
  const text = `Struk ${storeName} ${number}`
  if (navigator.share) {
    try { await navigator.share({ title: text, text, url }); return 'shared' } catch { return 'cancelled' }
  }
  await navigator.clipboard.writeText(url)
  return 'copied'
}

/** Kirim link lewat WhatsApp (nomor opsional, format Indonesia). */
export function whatsappLink(url: string, storeName: string, phone = ''): string {
  let p = phone.replace(/\D/g, '')
  if (p.startsWith('0')) p = '62' + p.slice(1)
  const msg = encodeURIComponent(`Terima kasih telah berbelanja di ${storeName}. Struk digital Anda: ${url}`)
  return `https://wa.me/${p}?text=${msg}`
}
