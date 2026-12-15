<script setup lang="ts">
import { formatNumber, formatRp } from '#shared/money'
import { groupsFor, modifierPrice, priceFor, type Product } from '#shared/catalog'
import type { CartLine, CartModifier } from '#shared/cart'

const props = defineProps<{ product: Product; line?: CartLine | null; channelId: string | null }>()
const emit = defineEmits<{ close: []; save: [qty: number, modifiers: CartModifier[], note: string]; remove: [] }>()
const catalog = useCatalog()

const groups = computed(() => groupsFor(catalog.data, props.product.id))
const channel = computed(() => catalog.data.channels.find((c) => c.id === props.channelId) ?? null)
const qty = ref(props.line?.qty ?? 1)
const note = ref(props.line?.note ?? '')
const selected = reactive<Record<string, string[]>>({})
for (const g of groups.value) selected[g.id] = []
for (const m of props.line?.modifiers ?? []) {
  const g = groups.value.find((x) => x.options.some((o) => o.id === m.optionId))
  if (g) (selected[g.id] ??= []).push(m.optionId)
}

function toggle(gid: string, oid: string, max: number) {
  const cur = selected[gid] ?? []
  if (cur.includes(oid)) selected[gid] = cur.filter((x) => x !== oid)
  else if (max === 1) selected[gid] = [oid]
  else if (max === 0 || cur.length < max) selected[gid] = [...cur, oid]
}

const sel = (gid: string) => selected[gid] ?? []
const missing = computed(() => groups.value.filter((g) => sel(g.id).length < g.min_select))
const modifiers = computed<CartModifier[]>(() => groups.value.flatMap((g) =>
  g.options.filter((o) => sel(g.id).includes(o.id)).map((o) => ({ optionId: o.id, groupName: g.name, optionName: o.name, basePrice: o.price }))))
const unit = computed(() => priceFor(catalog.data, props.product, channel.value) + modifiers.value.reduce((a, m) => a + modifierPrice(m.basePrice, channel.value), 0))
const rule = (g: { min_select: number; max_select: number }) =>
  g.min_select > 0 ? (g.max_select === 1 ? 'Wajib pilih 1' : `Wajib pilih min. ${g.min_select}`)
    : g.max_select === 1 ? 'Opsional, pilih 1' : g.max_select > 1 ? `Opsional, maks. ${g.max_select}` : 'Opsional'

function save() { if (!missing.value.length) emit('save', qty.value, modifiers.value, note.value) }
</script>

<template>
  <UiModal :title="product.name" wide @close="emit('close')">
    <p class="text-ink-2 -mt-2 mb-4">{{ formatRp(priceFor(catalog.data, product, channel)) }}<span v-if="product.description"> · {{ product.description }}</span></p>
    <div class="space-y-5">
      <section v-for="g in groups" :key="g.id">
        <div class="flex items-baseline gap-2 mb-2">
          <h3 class="font-semibold">{{ g.name }}</h3>
          <span class="text-xs" :class="g.min_select > 0 && sel(g.id).length < g.min_select ? 'text-danger font-semibold' : 'text-ink-3'">{{ rule(g) }}</span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button v-for="o in g.options" :key="o.id" type="button"
            class="rounded-xl border px-3 py-2.5 text-left text-sm transition flex justify-between gap-2"
            :class="sel(g.id).includes(o.id) ? 'border-maroon bg-maroon-50 ring-2 ring-maroon/20 font-semibold' : 'border-line hover:bg-maroon-50'"
            :aria-pressed="sel(g.id).includes(o.id)" @click="toggle(g.id, o.id, g.max_select)">
            <span>{{ o.name }}</span>
            <span v-if="o.price" class="text-ink-2">+{{ formatNumber(modifierPrice(o.price, channel)) }}</span>
          </button>
        </div>
      </section>
      <div>
        <label class="label" for="opt-note">Catatan (opsional)</label>
        <input id="opt-note" v-model="note" class="input" maxlength="120" placeholder="mis. tidak pakai kol, sambal dipisah">
      </div>
    </div>
    <template #footer>
      <button v-if="line" class="btn-ghost text-danger mr-auto" @click="emit('remove')">Hapus</button>
      <div class="flex items-center gap-1 mr-auto sm:mr-2">
        <button class="btn-outline w-11 px-0" aria-label="Kurangi" :disabled="qty <= 1" @click="qty--">−</button>
        <span class="w-10 text-center font-bold text-lg" aria-live="polite">{{ qty }}</span>
        <button class="btn-outline w-11 px-0" aria-label="Tambah" @click="qty++">+</button>
      </div>
      <button class="btn-primary min-w-48" :disabled="missing.length > 0" @click="save">
        <span v-if="missing.length">Pilih {{ missing[0]?.name }}</span>
        <span v-else>{{ line ? 'Simpan' : 'Tambah' }} · {{ formatRp(unit * qty) }}</span>
      </button>
    </template>
  </UiModal>
</template>
