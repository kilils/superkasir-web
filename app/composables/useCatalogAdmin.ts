/** Bantuan halaman kelola katalog: muat ulang katalog setelah perubahan & tukar urutan. */
export function useCatalogAdmin() {
  const catalog = useCatalog()
  const toast = useToast()
  async function reload() { await catalog.load().catch((e) => toast.error(errorMessage(e))) }
  /** Tukar sort_order dua baris (naik/turun). */
  async function swapOrder(table: 'categories' | 'channels' | 'modifier_groups', a: { id: string; sort_order: number }, b: { id: string; sort_order: number }) {
    const sb = useSupabase()
    const [x, y] = a.sort_order === b.sort_order ? [a.sort_order, a.sort_order + 1] : [a.sort_order, b.sort_order]
    try {
      await sbQuery(sb.from(table).update({ sort_order: y }).eq('id', a.id))
      await sbQuery(sb.from(table).update({ sort_order: x }).eq('id', b.id))
    } catch (e) { toast.error(errorMessage(e)) }
    await reload()
  }
  return { catalog, toast, reload, swapOrder }
}

export const CATEGORY_COLORS = ['#8B1E1E', '#B3261E', '#D84315', '#8E2C0E', '#6D1B1B', '#E37400', '#C99700', '#2E7D32',
  '#00796B', '#1565C0', '#5E35B1', '#AD1457', '#5D4037', '#455A64']
