/** Perkecil gambar di browser sebelum diunggah/disimpan (sisi terpanjang = max px). */
export async function resizeImage(file: Blob, max: number, type: 'image/webp' | 'image/png' | 'image/jpeg' = 'image/webp', quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  if (type !== 'image/png') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h) }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality))
  if (!blob) throw new Error('Gagal memproses gambar')
  return blob
}

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}

/** Unggah foto menu ke Supabase Storage (bucket publik "media", folder toko). */
export async function uploadProductImage(file: File, storeId: string): Promise<string> {
  const blob = await resizeImage(file, 640, 'image/webp', 0.82)
  const path = `${storeId}/${crypto.randomUUID()}.webp`
  const sb = useSupabase()
  const { error } = await sb.storage.from('media').upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000' })
  if (error) throw new Error(isNetworkError(error) ? 'Tidak ada koneksi internet' : `Gagal mengunggah foto: ${error.message}`)
  return sb.storage.from('media').getPublicUrl(path).data.publicUrl
}

/** Hapus foto lama milik toko (abaikan kegagalan). */
export async function removeProductImage(url: string | null | undefined) {
  if (!url) return
  const m = /\/storage\/v1\/object\/public\/media\/(.+)$/.exec(url)
  if (m?.[1]) await useSupabase().storage.from('media').remove([decodeURIComponent(m[1])]).catch(() => {})
}
