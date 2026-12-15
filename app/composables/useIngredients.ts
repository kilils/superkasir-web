import type { Ingredient, IngredientStock, RecipeLine } from '#shared/ingredients'

export interface RecipeRow extends RecipeLine { id: string; product_id: string | null; option_id: string | null; sort_order: number }

/** Bahan baku (daftar pusat) + stok & harga rata-rata di satu cabang. Hanya untuk Admin ke atas. */
export function useIngredients() {
  const toast = useToast()
  const list = ref<IngredientStock[]>([])
  const loading = ref(false)
  const byId = computed(() => new Map(list.value.map((i) => [i.id, i])))
  const avgById = computed(() => new Map(list.value.map((i) => [i.id, i.avg_cost])))
  const stockById = computed(() => new Map(list.value.map((i) => [i.id, i.stock])))

  async function load(branchId: string | null) {
    loading.value = true
    const sb = useSupabase()
    try {
      const [ings, rows] = await Promise.all([
        sbQuery<Ingredient[]>(sb.from('ingredients').select('id, name, unit, pack_name, pack_size, low_stock, is_active').order('name')),
        branchId
          ? sbQuery<{ ingredient_id: string; stock: number; avg_cost: number }[]>(sb.from('ingredient_branches')
              .select('ingredient_id, stock, avg_cost').eq('branch_id', branchId))
          : Promise.resolve([]),
      ])
      const m = new Map(rows.map((r) => [r.ingredient_id, r]))
      list.value = ings.map((i) => ({
        ...i, pack_size: i.pack_size == null ? null : Number(i.pack_size), low_stock: Number(i.low_stock),
        stock: Number(m.get(i.id)?.stock ?? 0), avg_cost: Number(m.get(i.id)?.avg_cost ?? 0),
      }))
    } catch (e) { toast.error(errorMessage(e)) } finally { loading.value = false }
  }
  return { list, loading, byId, avgById, stockById, load }
}

/** Semua resep toko (menu & add-on). */
export async function loadRecipes(): Promise<RecipeRow[]> {
  const rows = await sbQuery<RecipeRow[]>(useSupabase().from('recipe_items')
    .select('id, product_id, option_id, ingredient_id, qty, sort_order').order('sort_order'))
  return rows.map((r) => ({ ...r, qty: Number(r.qty) }))
}
