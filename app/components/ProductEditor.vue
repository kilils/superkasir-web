<script setup lang="ts">
import { ImagePlus, Trash2 } from 'lucide-vue-next'
import { formatNumber, parseRp } from '#shared/money'
import { applyMarkup, type Product } from '#shared/catalog'
import { uploadProductImage, removeProductImage } from '~/utils/image'

const props = defineProps<{ product: Product | null }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const catalog = useCatalog()
const session = useSession()
const toast = useToast()
const BADGES = ['Best Seller', 'Baru', 'Favorit', 'Pedas']

const p = props.product
const form = reactive({
  name: p?.name ?? '',
  category_id: p?.category_id ?? catalog.data.categories[0]?.id ?? '',
  price: p?.base_price ?? p?.price ?? 0,
  description: p?.description ?? '',
  badge: p?.badge ?? '',
  sku: p?.sku ?? '',
  image_url: p?.image_url ?? null as string | null,
  is_active: p?.is_active ?? true,
  track_stock: p?.track_stock ?? false,
  initial_stock: 0,
  low_stock_threshold: p?.low_stock_threshold ?? 5,
})
const channelPrice = reactive<Record<string, string>>(Object.fromEntries(catalog.data.channels.map((c) => {
  const v = p ? catalog.data.channelPrices[`${p.id}:${c.id}`] : undefined
  return [c.id, v != null ? formatNumber(v) : '']
})))
const groupIds = ref<string[]>(p ? [...(catalog.data.productGroups[p.id] ?? [])] : [])
const busy = ref(false)
const uploading = ref(false)
const confirmDelete = ref(false)
const fileInput = ref<HTMLInputElement>()
const newImages: string[] = []

const rule = (g: { min_select: number; max_select: number }) =>
  g.min_select > 0 ? (g.max_select === 1 ? 'Wajib pilih 1' : `Wajib min. ${g.min_select}`)
    : g.max_select === 1 ? 'Opsional, pilih 1' : g.max_select > 1 ? `Opsional, maks. ${g.max_select}` : 'Opsional, boleh banyak'
function toggleGroup(id: string) {
  groupIds.value = groupIds.value.includes(id) ? groupIds.value.filter((g) => g !== id) : [...groupIds.value, id]
}

async function pickImage(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = ''
  if (!file || !session.store) return
  if (!file.type.startsWith('image/')) { toast.error('Pilih file gambar'); return }
  uploading.value = true
  try {
    form.image_url = await uploadProductImage(file, session.store.id)
    newImages.push(form.image_url)
  } catch (err) { toast.error(errorMessage(err)) } finally { uploading.value = false }
}

async function save() {
  if (!form.name.trim()) { toast.error('Nama menu wajib diisi'); return }
  busy.value = true
  try {
    await rpc('save_product', { p: {
      id: p?.id, ...form, name: form.name.trim(), category_id: form.category_id || null,
      channel_prices: Object.entries(channelPrice).filter(([, v]) => v.trim() !== '').map(([channel_id, v]) => ({ channel_id, price: parseRp(v) })),
      group_ids: groupIds.value,
    } })
    // Foto lama yang diganti/dihapus dibersihkan dari penyimpanan.
    if (p?.image_url && p.image_url !== form.image_url) await removeProductImage(p.image_url)
    for (const u of newImages) if (u !== form.image_url) await removeProductImage(u)
    toast.success('Menu disimpan')
    emit('saved')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}

async function remove() {
  if (!p) return
  busy.value = true
  try {
    await sbQuery(useSupabase().from('products').delete().eq('id', p.id))
    await removeProductImage(p.image_url)
    toast.success('Menu dihapus')
    emit('saved')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false; confirmDelete.value = false }
}
async function close() {
  for (const u of newImages) await removeProductImage(u)
  emit('close')
}
</script>

<template>
  <UiModal :title="p ? 'Edit Menu' : 'Menu Baru'" wide @close="close">
    <div class="grid lg:grid-cols-2 gap-x-6 gap-y-4 pb-2">
      <div class="space-y-3">
        <div class="flex items-center gap-3">
          <button type="button" class="h-24 w-24 shrink-0 rounded-2xl bg-surface-2 grid place-items-center overflow-hidden border border-line/60"
            :aria-label="form.image_url ? 'Ganti foto menu' : 'Tambah foto menu'" :disabled="uploading" @click="fileInput?.click()">
            <img v-if="form.image_url" :src="form.image_url" alt="" class="h-full w-full object-cover">
            <ImagePlus v-else class="h-7 w-7 text-ink-3" />
          </button>
          <div class="text-sm">
            <div class="font-medium">Foto menu (opsional)</div>
            <div class="text-ink-2">{{ uploading ? 'Mengunggah…' : 'Diperkecil otomatis agar hemat kuota' }}</div>
            <button v-if="form.image_url" type="button" class="btn-ghost h-8 px-2 -ml-2 text-sm" @click="form.image_url = null">Hapus foto</button>
          </div>
          <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="pickImage">
        </div>
        <div><label class="label" for="pe-name">Nama menu *</label><input id="pe-name" v-model="form.name" class="input" maxlength="80"></div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="pe-cat">Kategori</label>
            <select id="pe-cat" v-model="form.category_id" class="input">
              <option value="">Tanpa kategori</option>
              <option v-for="c in catalog.data.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </div>
          <MoneyInput id="pe-price" v-model="form.price" label="Harga dasar *" />
        </div>
        <div><label class="label" for="pe-desc">Deskripsi</label><textarea id="pe-desc" v-model="form.description" class="input h-20 py-2" maxlength="300" /></div>
        <div>
          <div class="label">Label</div>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="chip" :class="!form.badge && 'chip-on'" @click="form.badge = ''">Tanpa label</button>
            <button v-for="b in BADGES" :key="b" type="button" class="chip" :class="form.badge === b && 'chip-on'" @click="form.badge = b">{{ b }}</button>
          </div>
        </div>
        <div><label class="label" for="pe-sku">Kode / SKU (opsional)</label><input id="pe-sku" v-model="form.sku" class="input" maxlength="40"></div>
        <div class="divide-y divide-line/50">
          <ToggleSwitch v-model="form.is_active" :label="session.multiBranch ? 'Tampil di semua cabang' : 'Tampil di kasir'" subtitle="Matikan untuk menyembunyikan tanpa menghapus" />
          <p class="text-sm text-ink-2 py-3">Tandai habis dari <b>Layar Dapur</b><template v-if="session.multiBranch"> atau <NuxtLink to="/kelola/menu-cabang" class="text-maroon underline">Menu Cabang</NuxtLink> (per cabang)</template>.</p>
        </div>
      </div>

      <div class="space-y-4">
        <div>
          <h3 class="font-semibold">Harga per channel</h3>
          <p class="text-sm text-ink-2 mb-2">Kosongkan untuk harga otomatis (harga dasar + markup channel).</p>
          <div class="space-y-2">
            <div v-for="c in catalog.data.channels" :key="c.id" class="flex items-center gap-3">
              <label :for="`pe-ch-${c.id}`" class="w-28 shrink-0 text-sm font-medium truncate">{{ c.name }}</label>
              <div class="relative flex-1">
                <span class="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3 text-sm">Rp</span>
                <input :id="`pe-ch-${c.id}`" v-model="channelPrice[c.id]" inputmode="numeric" class="input pl-9"
                  :placeholder="`${formatNumber(applyMarkup(form.price, c))} (otomatis)`"
                  @input="channelPrice[c.id] = channelPrice[c.id] ? formatNumber(parseRp(channelPrice[c.id]!)) : ''">
              </div>
            </div>
          </div>
        </div>
        <div>
          <h3 class="font-semibold mb-2">Add-on</h3>
          <p v-if="!catalog.data.groups.length" class="text-sm text-ink-2">Belum ada grup add-on. Buat di Kelola › Add-on.</p>
          <div class="space-y-1">
            <label v-for="g in catalog.data.groups" :key="g.id" class="flex items-start gap-3 p-2 rounded-xl hover:bg-maroon-50 cursor-pointer">
              <input type="checkbox" class="mt-1 h-4 w-4 accent-maroon" :checked="groupIds.includes(g.id)" @change="toggleGroup(g.id)">
              <span class="text-sm">
                <span class="font-medium">{{ g.name }}</span><span v-if="!g.is_active" class="text-ink-3"> (dimatikan)</span>
                <span class="block text-ink-2">{{ rule(g) }} · {{ g.options.map((o) => o.name).join(', ') }}</span>
              </span>
            </label>
          </div>
        </div>
        <div>
          <h3 class="font-semibold">Stok</h3>
          <ToggleSwitch v-model="form.track_stock" label="Lacak stok" subtitle="Stok berkurang saat terjual; menu tidak bisa dipilih jika habis" />
          <div v-if="form.track_stock" class="grid grid-cols-2 gap-3 mt-1">
            <div v-if="!p">
              <label class="label" for="pe-stock">Stok awal</label>
              <input id="pe-stock" v-model.number="form.initial_stock" type="number" min="0" class="input">
            </div>
            <div v-else class="text-sm self-end pb-2">Stok {{ session.multiBranch ? `cabang ${session.branchName}` : 'sekarang' }}: <b>{{ p.stock }}</b><br><NuxtLink to="/kelola/stok" class="text-maroon underline">Ubah di menu Stok</NuxtLink></div>
            <div>
              <label class="label" for="pe-low">Peringatan bila ≤</label>
              <input id="pe-low" v-model.number="form.low_stock_threshold" type="number" min="0" class="input">
            </div>
          </div>
        </div>
      </div>
    </div>
    <template #footer>
      <button v-if="p" class="btn-ghost text-danger mr-auto" :disabled="busy" @click="confirmDelete = true"><Trash2 class="h-4 w-4" /> Hapus</button>
      <button class="btn-outline" @click="close">Batal</button>
      <button class="btn-primary" :disabled="busy || uploading" @click="save">Simpan Menu</button>
    </template>
  </UiModal>
  <ConfirmDialog v-if="confirmDelete" :title="`Hapus menu ${form.name}?`" danger confirm-text="Hapus" :busy="busy"
    message="Menu dihapus permanen. Riwayat transaksi tetap tersimpan. Alternatif: matikan &quot;Tampil di kasir&quot;."
    @confirm="remove" @close="confirmDelete = false" />
</template>
