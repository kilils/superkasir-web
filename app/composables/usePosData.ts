/** Muat katalog, shift & keranjang sekali saat masuk layar kasir. */
export async function usePosData() {
  const catalog = useCatalog()
  const shift = useShift()
  const cart = useCart()
  const session = useSession()
  const toast = useToast()
  if (!cart.cart.lines.length && !cart.cart.orderId) cart.restore()
  try {
    await Promise.all([catalog.loaded ? null : catalog.load(), shift.loaded ? null : shift.load()])
  } catch (e) { toast.error(`Gagal memuat data: ${errorMessage(e)}`) }
  if (!cart.cart.channelId || !catalog.activeChannels.some((c) => c.id === cart.cart.channelId)) {
    const def = catalog.activeChannels.find((c) => c.id === session.settings.defaultChannelId) ?? catalog.activeChannels[0]
    cart.setChannel(def?.id ?? null)
  }
}
