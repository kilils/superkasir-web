<script setup lang="ts">
import { Plus, Minus, Trash2, ChevronUp, ChevronDown, Search } from 'lucide-vue-next'
import { formatNumber, parseRp } from '#shared/money'
import type { GroupWithOptions } from '#shared/catalog'

const props = defineProps<{ group: GroupWithOptions | null }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const catalog = useCatalog()
const toast = useToast()
const g = props.group

interface OptDraft { id?: string; name: string; price: string; is_active: boolean }
const name = ref(g?.name ?? '')
const single = ref(g ? g.max_select === 1 : true)
const required = ref(g ? g.min_select > 0 : false)
const active = ref(g?.is_active ?? true)
const options = ref<OptDraft[]>(g?.options.map((o) => ({ id: o.id, name: o.name, price: o.price ? formatNumber(o.price) : '', is_active: o.is_active }))
  ?? [{ name: '', price: '', is_active: true }])
const productIds = ref<string[]>(g ? Object.entries(catalog.data.productGroups).filter(([, ids]) => ids.includes(g.id)).map(([pid]) => pid) : [])
const pq = ref('')
const busy = ref(false)
const confirmDelete = ref(false)

/** "Level 3" -> 3 (sama dengan Android). */
const levelNo = (n: string) => { const m = /^\s*level\s*(\d+)\s*$/i.exec(n); return m ? Number(m[1]) : null }
const levels = computed(() => options.value.map((o, i) => ({ n: levelNo(o.name), i })).filter((x) => x.n != null) as { n: number; i: number }[])
const showLevels = computed(() => /level/i.test(name.value) || levels.value.length > 0)
function addLevel() {
  const top = levels.value.reduce((a, b) => (b.n > a.n ? b : a), { n: 0, i: options.value.length - 1 })
  options.value.splice(top.i + 1, 0, { name: `Level ${top.n + 1}`, price: '', is_active: true })
}
function removeLevel() {
  const top = levels.value.reduce<{ n: number; i: number } | null>((a, b) => (!a || b.n > a.n ? b : a), null)
  if (top) options.value.splice(top.i, 1)
}
function move(i: number, d: number) {
  const arr = options.value
  const j = i + d
  if (j < 0 || j >= arr.length) return
  ;[arr[i], arr[j]] = [arr[j]!, arr[i]!]
}
const filteredProducts = computed(() => {
  const q = pq.value.trim().toLowerCase()
  return catalog.data.products.filter((p) => !q || p.name.toLowerCase().includes(q))
})
function toggleProduct(id: string) {
  productIds.value = productIds.value.includes(id) ? productIds.value.filter((x) => x !== id) : [...productIds.value, id]
}

async function save() {
  const valid = options.value.filter((o) => o.name.trim())
  if (!name.value.trim()) { toast.error('Nama grup wajib diisi'); return }
  if (!valid.length) { toast.error('Tambahkan minimal 1 pilihan'); return }
  busy.value = true
  try {
    await rpc('save_modifier_group', { p: {
      id: g?.id, name: name.value.trim(), min_select: required.value ? 1 : 0, max_select: single.value ? 1 : 0, is_active: active.value,
      options: valid.map((o) => ({ id: o.id, name: o.name.trim(), price: parseRp(o.price), is_active: o.is_active })),
      product_ids: productIds.value,
    } })
    toast.success('Add-on disimpan')
    emit('saved')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
async function remove() {
  if (!g) return
  busy.value = true
  try {
    await sbQuery(useSupabase().from('modifier_groups').delete().eq('id', g.id))
    toast.success('Grup add-on dihapus')
    emit('saved')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false; confirmDelete.value = false }
}
</script>

<template>
  <UiModal :title="g ? 'Edit Add-on' : 'Add-on Baru'" wide @close="emit('close')">
    <div class="grid lg:grid-cols-2 gap-x-6 gap-y-4 pb-2">
      <div class="space-y-3">
        <div><label class="label" for="mg-name">Nama grup (mis. Extra Topping)</label><input id="mg-name" v-model="name" class="input" maxlength="40"></div>
        <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jumlah pilihan">
          <button type="button" role="radio" :aria-checked="single" class="chip justify-center h-10" :class="single && 'chip-on'" @click="single = true">Pilih satu</button>
          <button type="button" role="radio" :aria-checked="!single" class="chip justify-center h-10" :class="!single && 'chip-on'" @click="single = false">Boleh banyak</button>
        </div>
        <div class="divide-y divide-line/50">
          <ToggleSwitch v-model="required" label="Wajib dipilih" subtitle="Kasir harus memilih sebelum menambah ke keranjang" />
          <ToggleSwitch v-model="active" label="Aktif" :subtitle="active ? 'Matikan untuk menyembunyikan grup ini dari semua menu sekaligus' : 'Grup disembunyikan dari semua menu'" />
        </div>
        <div v-if="showLevels" class="rounded-2xl bg-surface-2 p-4">
          <div class="font-semibold mb-1">Jumlah Level</div>
          <div class="flex items-center gap-3">
            <button type="button" class="btn-outline h-11 w-11 px-0" :disabled="!levels.length" aria-label="Kurangi level" @click="removeLevel"><Minus class="h-5 w-5" /></button>
            <div class="flex-1 text-center">
              <div class="text-2xl font-bold" data-testid="level-count">{{ levels.length }} level</div>
              <div class="text-xs text-ink-2">{{ levels.length ? `Level ${Math.min(...levels.map((l) => l.n))} sampai Level ${Math.max(...levels.map((l) => l.n))}` : 'Tekan + untuk menambah Level 1' }}</div>
            </div>
            <button type="button" class="btn-outline h-11 w-11 px-0" aria-label="Tambah level" @click="addLevel"><Plus class="h-5 w-5" /></button>
          </div>
          <p class="text-xs text-ink-2 mt-2">Level tertinggi ditambah / dihapus. Ubah nama atau harga per level di bagian Pilihan.</p>
        </div>
        <div>
          <div class="font-semibold mb-2">Pilihan</div>
          <div class="space-y-2">
            <div v-for="(o, i) in options" :key="i" class="flex items-center gap-1.5">
              <input v-model="o.name" class="input flex-[1.4]" maxlength="40" placeholder="Nama" :aria-label="`Nama pilihan ${i + 1}`">
              <div class="relative flex-1">
                <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 text-sm">+Rp</span>
                <input v-model="o.price" inputmode="numeric" class="input pl-11" placeholder="0" :aria-label="`Harga pilihan ${i + 1}`"
                  @input="o.price = o.price ? formatNumber(parseRp(o.price)) : ''">
              </div>
              <button type="button" class="btn-ghost h-9 w-8 px-0" :disabled="i === 0" :aria-label="`Naikkan pilihan ${i + 1}`" @click="move(i, -1)"><ChevronUp class="h-4 w-4" /></button>
              <button type="button" class="btn-ghost h-9 w-8 px-0" :disabled="i === options.length - 1" :aria-label="`Turunkan pilihan ${i + 1}`" @click="move(i, 1)"><ChevronDown class="h-4 w-4" /></button>
              <button type="button" class="btn-ghost h-9 w-8 px-0 text-danger" :aria-label="`Hapus pilihan ${i + 1}`" @click="options.splice(i, 1)"><Trash2 class="h-4 w-4" /></button>
            </div>
          </div>
          <button type="button" class="btn-ghost mt-2 -ml-2" @click="options.push({ name: '', price: '', is_active: true })"><Plus class="h-4 w-4" /> Tambah pilihan</button>
        </div>
      </div>
      <div>
        <div class="font-semibold mb-2">Dipakai di menu ({{ productIds.length }})</div>
        <div class="relative mb-2">
          <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input v-model="pq" type="search" class="input pl-9" placeholder="Cari menu" aria-label="Cari menu">
        </div>
        <div class="max-h-[50vh] overflow-y-auto border border-line/50 rounded-xl divide-y divide-line/40">
          <label v-for="p in filteredProducts" :key="p.id" class="flex items-center gap-3 px-3 py-2 hover:bg-maroon-50 cursor-pointer">
            <input type="checkbox" class="h-4 w-4 accent-maroon" :checked="productIds.includes(p.id)" @change="toggleProduct(p.id)">
            <span class="text-sm">{{ p.name }}</span>
          </label>
        </div>
      </div>
    </div>
    <template #footer>
      <button v-if="g" class="btn-ghost text-danger mr-auto" @click="confirmDelete = true"><Trash2 class="h-4 w-4" /> Hapus</button>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button class="btn-primary" :disabled="busy" @click="save">Simpan</button>
    </template>
  </UiModal>
  <ConfirmDialog v-if="confirmDelete" :title="`Hapus add-on ${name}?`" danger confirm-text="Hapus" :busy="busy"
    message="Grup dilepas dari semua menu. Riwayat transaksi tetap tersimpan. Alternatif: matikan grup." @confirm="remove" @close="confirmDelete = false" />
</template>
