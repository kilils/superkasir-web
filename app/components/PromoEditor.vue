<script setup lang="ts">
import { Trash2, Search } from 'lucide-vue-next'
import { describeSchedule } from '#shared/schedule'
import { PROMO_TYPES, PROMO_SCOPES, validatePromo, describePromo, minuteToTime, timeToMinute, type PromoForm, type PromoType, type PromoScope } from '~/utils/promo'

const props = defineProps<{ promo: PromoForm | null }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const catalog = useCatalog()
const session = useSession()
const toast = useToast()

const p = reactive<PromoForm>(props.promo ? { ...props.promo, value: Number(props.promo.value), channel_ids: [...props.promo.channel_ids], target_ids: [...props.promo.target_ids], branch_ids: [...(props.promo.branch_ids ?? [])] } : {
  name: '', description: '', type: 'PERCENT', scope: 'ORDER', value: 0, special_price: null, min_purchase: 0, max_discount: null,
  start_date: null, end_date: null, days_mask: 127, start_minute: null, end_minute: null, channel_ids: [], target_ids: [], branch_ids: [],
  buy_product_id: null, buy_qty: 1, get_product_id: null, get_qty: 1, is_active: true,
})
const useTime = ref(p.start_minute != null && p.end_minute != null)
const pq = ref('')
const busy = ref(false)
const confirmDelete = ref(false)

function setType(t: PromoType) {
  p.type = t
  if ((t === 'SPECIAL_PRICE' && p.scope === 'ORDER') || t === 'BUY_X_GET_Y') { p.scope = 'PRODUCT'; p.target_ids = [] }
}
function setScope(s: PromoScope) { p.scope = s; p.target_ids = [] }
const toggleIn = (arr: string[], id: string) => { const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id) }
watch(useTime, (on) => { if (on && p.start_minute == null) { p.start_minute = 14 * 60; p.end_minute = 16 * 60 } })
const startTime = computed({ get: () => minuteToTime(p.start_minute), set: (v: string) => { p.start_minute = v ? timeToMinute(v) : null } })
const endTime = computed({ get: () => minuteToTime(p.end_minute), set: (v: string) => { p.end_minute = v ? timeToMinute(v) : null } })
const scheduleText = computed(() => describeSchedule({ startDate: p.start_date, endDate: p.end_date, daysMask: p.days_mask,
  startMinute: useTime.value ? p.start_minute : null, endMinute: useTime.value ? p.end_minute : null }))
const products = computed(() => catalog.data.products.filter((x) => !pq.value || x.name.toLowerCase().includes(pq.value.toLowerCase())))
const maxDiscount = computed({ get: () => p.max_discount ?? 0, set: (v: number) => { p.max_discount = v > 0 ? v : null } })
const specialPrice = computed({ get: () => p.special_price ?? 0, set: (v: number) => { p.special_price = v } })

async function save() {
  const row: PromoForm = { ...p, start_minute: useTime.value ? p.start_minute : null, end_minute: useTime.value ? p.end_minute : null,
    start_date: p.start_date || null, end_date: p.end_date || null }
  if (row.type !== 'PERCENT') row.max_discount = null
  if (row.type !== 'SPECIAL_PRICE') row.special_price = null
  const err = validatePromo(row)
  if (err) { toast.error(err); return }
  busy.value = true
  const sb = useSupabase()
  try {
    const { id, ...data } = row
    if (id) await sbQuery(sb.from('promos').update({ ...data, name: data.name.trim() }).eq('id', id))
    else await sbQuery(sb.from('promos').insert({ ...data, name: data.name.trim(), store_id: session.store!.id }))
    toast.success('Promo disimpan')
    emit('saved')
  } catch (e) { toast.error(dbMessage(e)) } finally { busy.value = false }
}
async function remove() {
  if (!p.id) return
  busy.value = true
  try {
    await sbQuery(useSupabase().from('promos').delete().eq('id', p.id))
    toast.success('Promo dihapus')
    emit('saved')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false; confirmDelete.value = false }
}
</script>

<template>
  <UiModal :title="p.id ? 'Edit Promo' : 'Promo Baru'" wide @close="emit('close')">
    <div class="grid lg:grid-cols-2 gap-x-6 gap-y-5 pb-2">
      <div class="space-y-4">
        <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis promo">
          <button v-for="(t, k) in PROMO_TYPES" :key="k" type="button" role="radio" :aria-checked="p.type === k"
            class="text-left rounded-2xl border p-3 transition" :class="p.type === k ? 'border-maroon border-2 bg-maroon-50' : 'border-line hover:bg-maroon-50'"
            @click="setType(k)">
            <div class="font-semibold text-sm">{{ t.label }}</div>
            <div class="text-xs text-ink-2">{{ t.description }}</div>
          </button>
        </div>
        <div><label class="label" for="pr-name">Nama promo *</label><input id="pr-name" v-model="p.name" class="input" maxlength="60"></div>
        <div><label class="label" for="pr-desc">Keterangan (opsional)</label><input id="pr-desc" v-model="p.description" class="input" maxlength="200"></div>

        <template v-if="p.type === 'BUY_X_GET_Y'">
          <div class="grid grid-cols-[5rem_1fr] gap-2">
            <div><label class="label" for="pr-bq">Beli</label><input id="pr-bq" v-model.number="p.buy_qty" type="number" min="1" class="input"></div>
            <div><label class="label" for="pr-bp">Menu dibeli</label>
              <select id="pr-bp" v-model="p.buy_product_id" class="input"><option :value="null">Pilih menu</option><option v-for="x in catalog.data.products" :key="x.id" :value="x.id">{{ x.name }}</option></select></div>
            <div><label class="label" for="pr-gq">Gratis</label><input id="pr-gq" v-model.number="p.get_qty" type="number" min="1" class="input"></div>
            <div><label class="label" for="pr-gp">Menu gratis</label>
              <select id="pr-gp" v-model="p.get_product_id" class="input"><option :value="null">Pilih menu</option><option v-for="x in catalog.data.products" :key="x.id" :value="x.id">{{ x.name }}</option></select></div>
          </div>
          <p class="text-sm text-ink-2">Item gratis harus ditambahkan ke keranjang; kasir diberi petunjuk otomatis.</p>
        </template>
        <template v-else>
          <div>
            <div class="label">Berlaku untuk</div>
            <div class="flex flex-wrap gap-2">
              <button v-for="(l, k) in PROMO_SCOPES" v-show="!(p.type === 'SPECIAL_PRICE' && k === 'ORDER')" :key="k" type="button" class="chip" :class="p.scope === k && 'chip-on'" @click="setScope(k)">{{ l }}</button>
            </div>
          </div>
          <div v-if="p.scope === 'CATEGORY'" class="flex flex-wrap gap-2">
            <button v-for="c in catalog.data.categories" :key="c.id" type="button" class="chip" :class="p.target_ids.includes(c.id) && 'chip-on'" @click="toggleIn(p.target_ids, c.id)">{{ c.name }}</button>
          </div>
          <div v-if="p.scope === 'PRODUCT'">
            <div class="relative mb-2">
              <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input v-model="pq" type="search" class="input pl-9" :placeholder="`Cari menu (${p.target_ids.length} dipilih)`" aria-label="Cari menu">
            </div>
            <div class="max-h-48 overflow-y-auto border border-line/50 rounded-xl divide-y divide-line/40">
              <label v-for="x in products" :key="x.id" class="flex items-center gap-3 px-3 py-2 hover:bg-maroon-50 cursor-pointer text-sm">
                <input type="checkbox" class="h-4 w-4 accent-maroon" :checked="p.target_ids.includes(x.id)" @change="toggleIn(p.target_ids, x.id)">{{ x.name }}
              </label>
            </div>
          </div>
          <div v-if="p.type === 'PERCENT'"><label class="label" for="pr-val">Diskon (%)</label><input id="pr-val" v-model.number="p.value" type="number" min="1" max="100" step="0.5" class="input"></div>
          <MoneyInput v-if="p.type === 'AMOUNT'" id="pr-amt" v-model="p.value" :label="p.scope === 'ORDER' ? 'Potongan' : 'Potongan per item'" />
          <MoneyInput v-if="p.type === 'SPECIAL_PRICE'" id="pr-sp" v-model="specialPrice" label="Harga spesial" />
        </template>
        <MoneyInput id="pr-min" v-model="p.min_purchase" label="Minimal belanja" placeholder="Tanpa minimal" />
        <MoneyInput v-if="p.type === 'PERCENT'" id="pr-max" v-model="maxDiscount" label="Maksimal potongan" placeholder="Tanpa batas" />
      </div>

      <div class="space-y-4">
        <div>
          <h3 class="font-semibold mb-2">Jadwal</h3>
          <div class="grid grid-cols-2 gap-2">
            <div><label class="label" for="pr-sd">Mulai</label><input id="pr-sd" v-model="p.start_date" type="date" class="input"></div>
            <div><label class="label" for="pr-ed">Berakhir</label><input id="pr-ed" v-model="p.end_date" type="date" class="input"></div>
          </div>
        </div>
        <div><div class="label">Hari berlaku</div><DaysPicker v-model="p.days_mask" /></div>
        <ToggleSwitch v-model="useTime" label="Hanya jam tertentu (happy hour)" />
        <div v-if="useTime" class="grid grid-cols-2 gap-2">
          <div><label class="label" for="pr-st">Dari</label><input id="pr-st" v-model="startTime" type="time" class="input"></div>
          <div><label class="label" for="pr-et">Sampai</label><input id="pr-et" v-model="endTime" type="time" class="input"></div>
        </div>
        <p class="text-sm font-medium text-maroon">{{ scheduleText }}</p>
        <div>
          <h3 class="font-semibold mb-2">Channel</h3>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="chip" :class="!p.channel_ids.length && 'chip-on'" @click="p.channel_ids = []">Semua channel</button>
            <button v-for="c in catalog.data.channels" :key="c.id" type="button" class="chip" :class="p.channel_ids.includes(c.id) && 'chip-on'" @click="toggleIn(p.channel_ids, c.id)">{{ c.name }}</button>
          </div>
        </div>
        <BranchScope v-model="p.branch_ids!" />
        <ToggleSwitch v-model="p.is_active" label="Aktif" />
        <div class="rounded-xl bg-surface-2 p-3 text-sm"><span class="text-ink-2">Ringkasan:</span> {{ describePromo(p, catalog.data) }}</div>
      </div>
    </div>
    <template #footer>
      <button v-if="p.id" class="btn-ghost text-danger mr-auto" @click="confirmDelete = true"><Trash2 class="h-4 w-4" /> Hapus</button>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button class="btn-primary" :disabled="busy" @click="save">Simpan Promo</button>
    </template>
  </UiModal>
  <ConfirmDialog v-if="confirmDelete" :title="`Hapus promo ${p.name}?`" danger confirm-text="Hapus" :busy="busy"
    message="Riwayat transaksi yang memakai promo ini tetap tersimpan." @confirm="remove" @close="confirmDelete = false" />
</template>
