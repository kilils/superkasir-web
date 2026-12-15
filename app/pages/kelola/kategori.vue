<script setup lang="ts">
import { Plus, ChevronUp, ChevronDown, Tags } from 'lucide-vue-next'
import type { Category } from '#shared/catalog'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Kategori — SuperKasir' })

const { catalog, toast, reload, swapOrder } = useCatalogAdmin()
await reload()
const cats = computed(() => [...catalog.data.categories].sort((a, b) => a.sort_order - b.sort_order))
const count = (id: string) => catalog.data.products.filter((p) => p.category_id === id).length

const editing = ref<Partial<Category> | null>(null)
const confirmDelete = ref(false)
const busy = ref(false)
function open(c?: Category) {
  editing.value = c ? { ...c } : { name: '', color: CATEGORY_COLORS[0], is_active: true }
}
async function save() {
  const e = editing.value
  if (!e?.name?.trim()) { toast.error('Nama kategori wajib diisi'); return }
  busy.value = true
  const sb = useSupabase()
  try {
    if (e.id) {
      await sbQuery(sb.from('categories').update({ name: e.name.trim(), color: e.color, is_active: e.is_active }).eq('id', e.id))
    } else {
      const next = Math.max(-1, ...catalog.data.categories.map((c) => c.sort_order)) + 1
      await sbQuery(sb.from('categories').insert({ store_id: useSession().store!.id, name: e.name.trim(), color: e.color, is_active: e.is_active, sort_order: next }))
    }
    toast.success('Kategori disimpan')
    editing.value = null
    await reload()
  } catch (err) { toast.error(dbMessage(err)) } finally { busy.value = false }
}
async function remove() {
  if (!editing.value?.id) return
  busy.value = true
  try {
    await sbQuery(useSupabase().from('categories').delete().eq('id', editing.value.id))
    toast.success('Kategori dihapus')
    editing.value = null
    await reload()
  } catch (err) { toast.error(errorMessage(err)) } finally { busy.value = false; confirmDelete.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-3xl mx-auto p-4 lg:p-8">
      <PageHeader title="Kategori" :subtitle="`${cats.length} kategori · urutan sama dengan di kasir`">
        <button class="btn-primary" @click="open()"><Plus class="h-5 w-5" /> Kategori Baru</button>
      </PageHeader>
      <EmptyState v-if="!cats.length" :icon="Tags" title="Belum ada kategori" />
      <ul class="card divide-y divide-line/50">
        <li v-for="(c, i) in cats" :key="c.id" class="flex items-center gap-2 p-2 pl-4">
          <button class="flex-1 min-w-0 flex items-center gap-3 text-left py-1" :aria-label="`Edit kategori ${c.name}`" @click="open(c)">
            <span class="h-8 w-8 rounded-lg shrink-0" :style="{ background: c.color }" />
            <span class="min-w-0">
              <span class="block font-semibold truncate">{{ c.name }}</span>
              <span class="block text-sm text-ink-2">{{ count(c.id) }} menu<template v-if="!c.is_active"> · disembunyikan</template></span>
            </span>
          </button>
          <button class="btn-ghost h-9 w-9 px-0" :disabled="i === 0" :aria-label="`Naikkan ${c.name}`" @click="swapOrder('categories', c, cats[i - 1]!)"><ChevronUp class="h-5 w-5" /></button>
          <button class="btn-ghost h-9 w-9 px-0" :disabled="i === cats.length - 1" :aria-label="`Turunkan ${c.name}`" @click="swapOrder('categories', c, cats[i + 1]!)"><ChevronDown class="h-5 w-5" /></button>
        </li>
      </ul>
    </div>
    <UiModal v-if="editing" :title="editing.id ? 'Edit Kategori' : 'Kategori Baru'" @close="editing = null">
      <div class="space-y-4 pb-2">
        <div><label class="label" for="cat-name">Nama kategori</label><input id="cat-name" v-model="editing.name" class="input" maxlength="60" autofocus></div>
        <div>
          <div class="label">Warna</div>
          <div class="flex flex-wrap gap-2">
            <button v-for="col in CATEGORY_COLORS" :key="col" type="button" class="h-9 w-9 rounded-full ring-offset-2"
              :class="editing.color === col && 'ring-2 ring-ink'" :style="{ background: col }" :aria-label="`Warna ${col}`"
              :aria-pressed="editing.color === col" @click="editing.color = col" />
          </div>
        </div>
        <ToggleSwitch v-model="editing.is_active!" label="Tampil di kasir" />
      </div>
      <template #footer>
        <button v-if="editing.id" class="btn-ghost text-danger mr-auto" @click="confirmDelete = true">Hapus</button>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="confirmDelete && editing" :title="`Hapus kategori ${editing.name}?`" danger confirm-text="Hapus" :busy="busy"
      message="Menu di kategori ini tidak ikut terhapus, tetapi menjadi tanpa kategori." @confirm="remove" @close="confirmDelete = false" />
  </div>
</template>
