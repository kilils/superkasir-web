/** Struk digital publik: dibuka pelanggan lewat link/QR. Berlaku 7 hari sejak dibayar. */
export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') ?? ''
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw createError({ statusCode: 404, statusMessage: 'Struk tidak ditemukan' })
  const { data, error } = await supabaseAdmin().rpc('receipt_by_token', { p_token: token })
  if (error) dbError(error)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Struk tidak ditemukan atau sudah kedaluwarsa' })
  return data
})
