<script setup lang="ts">
import { Plus, ListPlus } from 'lucide-vue-next'
import type { GroupWithOptions } from '#shared/catalog'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Add-on — SuperKasir' })

const { catalog, toast, reload } = useCatalogAdmin()
await reload()
const editing = ref<GroupWithOptions | null | undefined>(undefined)
const used = (id: string) => Object.values(catalog.data.productGroups).filter((ids) => ids.includes(id)).length
const rule = (g: GroupWithOptions) => `${g.min_select > 0 ? 'Wajib' : 'Opsional'}, ${g.max_select === 1 ? 'pilih satu' : 'boleh banyak'}`

async function toggle(g: GroupWithOptions) {
  const on = !g.is_active
  try {
    await sbQuery(useSupabase().from('modifier_groups').update({ is_active: on }).eq('id', g.id))
    g.is_active = on
    toast.success(on ? `${g.name} aktif lagi di ${used(g.id)} menu` : `${g.name} dimatikan untuk semua menu`)
  } catch (e) { toast.error(errorMessage(e)) }
}
async function saved() { editing.value = undefined; await reload() }
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Add-on" subtitle="Pilihan tambahan untuk menu: extra topping, sambal, level pedas">
        <button class="btn-primary" @click="editing = null"><Plus class="h-5 w-5" /> Add-on Baru</button>
      </PageHeader>
      <EmptyState v-if="!catalog.data.groups.length" :icon="ListPlus" title="Belum ada add-on" text="Contoh: Extra Topping, Level Pedas, Pilihan Minuman" />
      <ul class="grid gap-3 md:grid-cols-2">
        <li v-for="g in catalog.data.groups" :key="g.id" class="card p-4 flex items-start gap-3" :class="!g.is_active && 'opacity-70'">
          <button class="flex-1 min-w-0 text-left" :aria-label="`Edit add-on ${g.name}`" @click="editing = g">
            <div class="font-semibold">{{ g.name }}</div>
            <div class="text-sm text-ink-2">{{ rule(g) }} · dipakai di {{ used(g.id) }} menu</div>
            <div class="text-sm text-ink-3 line-clamp-2 mt-1">{{ g.options.map((o) => o.name).join(', ') }}</div>
          </button>
          <button role="switch" :aria-checked="g.is_active" :aria-label="`Aktifkan ${g.name} untuk semua menu`"
            class="relative h-7 w-12 shrink-0 rounded-full transition mt-1" :class="g.is_active ? 'bg-maroon' : 'bg-line'" @click="toggle(g)">
            <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="g.is_active ? 'left-6' : 'left-1'" />
          </button>
        </li>
      </ul>
    </div>
    <ModifierGroupEditor v-if="editing !== undefined" :group="editing" @close="editing = undefined" @saved="saved" />
  </div>
</template>
