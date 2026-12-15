<script setup lang="ts">
import { Plus, Ticket, Trash2 } from 'lucide-vue-next'
import { formatPercent, formatRp } from '#shared/money'
import { describeSchedule, localNow, scheduleStatus } from '#shared/schedule'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Voucher — SuperKasir' })

interface VForm {
  id?: string; code: string; name: string; type: 'PERCENT' | 'AMOUNT'; value: number; min_purchase: number; max_discount: number | null
  start_date: string | null; end_date: string | null; days_mask: number; quota: number | null; used_count: number; stackable: boolean; is_active: boolean
  branch_ids: string[]
}
const { catalog, toast, reload } = useCatalogAdmin()
const session = useSession()
await reload()
const now = localNow(session.timezone)
const list = computed(() => (catalog.vouchers as unknown as VForm[]).slice().sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.code.localeCompare(b.code)))
const sched = (v: VForm) => ({ startDate: v.start_date, endDate: v.end_date, daysMask: v.days_mask })
function describe(v: VForm) {
  const base = v.type === 'PERCENT' ? `Diskon ${formatPercent(Number(v.value))}` : `Potongan ${formatRp(Number(v.value))}`
  const extra = [v.min_purchase > 0 ? `min. ${formatRp(Number(v.min_purchase))}` : '', v.max_discount ? `maks. ${formatRp(Number(v.max_discount))}` : ''].filter(Boolean)
  return extra.length ? `${base} (${extra.join(', ')})` : base
}

const editing = ref<VForm | null>(null)
const busy = ref(false)
const confirmDelete = ref(false)
const maxDiscount = computed({ get: () => editing.value?.max_discount ?? 0, set: (n: number) => { editing.value!.max_discount = n > 0 ? n : null } })
const quotaText = computed({ get: () => (editing.value?.quota == null ? '' : String(editing.value.quota)),
  set: (s: string) => { editing.value!.quota = s.trim() === '' ? null : Math.max(0, Math.floor(Number(s) || 0)) } })
function open(v?: VForm) {
  editing.value = v ? { ...v, value: Number(v.value), branch_ids: [...(v.branch_ids ?? [])] } : { code: '', name: '', type: 'PERCENT', value: 10, min_purchase: 0, max_discount: null,
    start_date: null, end_date: null, days_mask: 127, quota: null, used_count: 0, stackable: true, is_active: true, branch_ids: [] }
}
function validate(v: VForm) {
  if (!/^[A-Z0-9_-]{2,20}$/.test(v.code)) return 'Kode voucher 2–20 huruf/angka (tanpa spasi)'
  if (!v.name.trim()) return 'Nama voucher wajib diisi'
  if (!(v.value > 0)) return 'Nilai voucher wajib diisi'
  if (v.type === 'PERCENT' && v.value > 100) return 'Persentase maksimal 100'
  if (v.start_date && v.end_date && v.end_date < v.start_date) return 'Tanggal berakhir sebelum tanggal mulai'
  if (v.days_mask === 0) return 'Pilih minimal satu hari'
  return null
}
async function save() {
  const v = editing.value!
  v.code = v.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
  const err = validate(v)
  if (err) { toast.error(err); return }
  busy.value = true
  const row = { code: v.code, name: v.name.trim(), type: v.type, value: v.value, min_purchase: v.min_purchase,
    max_discount: v.type === 'PERCENT' ? v.max_discount : null, start_date: v.start_date || null, end_date: v.end_date || null,
    days_mask: v.days_mask, quota: v.quota, stackable: v.stackable, is_active: v.is_active, branch_ids: v.branch_ids }
  const sb = useSupabase()
  try {
    if (v.id) await sbQuery(sb.from('vouchers').update(row).eq('id', v.id))
    else await sbQuery(sb.from('vouchers').insert({ ...row, store_id: session.store!.id }))
    toast.success('Voucher disimpan')
    editing.value = null
    await reload()
  } catch (e) { toast.error(dbMessage(e, `Kode ${v.code} sudah dipakai voucher lain`)) } finally { busy.value = false }
}
async function toggle(v: VForm) {
  try { await sbQuery(useSupabase().from('vouchers').update({ is_active: !v.is_active }).eq('id', v.id!)); v.is_active = !v.is_active } catch (e) { toast.error(errorMessage(e)) }
}
async function remove() {
  const v = editing.value
  if (!v?.id) return
  busy.value = true
  try {
    await sbQuery(useSupabase().from('vouchers').delete().eq('id', v.id))
    toast.success('Voucher dihapus')
    editing.value = null
    await reload()
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false; confirmDelete.value = false }
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8">
      <PageHeader title="Voucher" subtitle="Kode yang dimasukkan kasir saat transaksi">
        <NuxtLink to="/kelola/promo" class="btn-outline">Promo</NuxtLink>
        <button class="btn-primary" @click="open()"><Plus class="h-5 w-5" /> Voucher Baru</button>
      </PageHeader>
      <EmptyState v-if="!list.length" :icon="Ticket" title="Belum ada voucher" />
      <ul class="grid gap-3 md:grid-cols-2">
        <li v-for="v in list" :key="v.id" class="card p-4 flex items-start gap-3">
          <button class="flex-1 min-w-0 text-left" :aria-label="`Edit voucher ${v.code}`" @click="open(v)">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono font-bold text-maroon border border-dashed border-maroon rounded px-2">{{ v.code }}</span>
              <StatusPill :status="scheduleStatus(v.is_active, sched(v), now)" />
            </div>
            <div class="font-medium mt-1">{{ v.name }}</div>
            <div class="text-sm">{{ describe(v) }}</div>
            <div class="text-xs text-ink-2 mt-0.5">{{ describeSchedule(sched(v)) }} · {{ v.quota == null ? `dipakai ${v.used_count}×` : `kuota ${v.used_count}/${v.quota}` }}</div>
          </button>
          <button role="switch" :aria-checked="v.is_active" :aria-label="`Aktifkan voucher ${v.code}`"
            class="relative h-7 w-12 shrink-0 rounded-full transition mt-1" :class="v.is_active ? 'bg-maroon' : 'bg-line'" @click="toggle(v)">
            <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="v.is_active ? 'left-6' : 'left-1'" />
          </button>
        </li>
      </ul>
    </div>

    <UiModal v-if="editing" :title="editing.id ? 'Edit Voucher' : 'Voucher Baru'" wide @close="editing = null">
      <div class="grid lg:grid-cols-2 gap-x-6 gap-y-4 pb-2">
        <div class="space-y-4">
          <div><label class="label" for="v-code">Kode voucher *</label>
            <input id="v-code" v-model="editing.code" class="input font-mono uppercase" maxlength="20" autocapitalize="characters"
              @input="editing.code = editing.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '')"></div>
          <div><label class="label" for="v-name">Nama / keterangan *</label><input id="v-name" v-model="editing.name" class="input" maxlength="60"></div>
          <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis voucher">
            <button type="button" role="radio" :aria-checked="editing.type === 'PERCENT'" class="chip justify-center h-10" :class="editing.type === 'PERCENT' && 'chip-on'" @click="editing.type = 'PERCENT'">Persen</button>
            <button type="button" role="radio" :aria-checked="editing.type === 'AMOUNT'" class="chip justify-center h-10" :class="editing.type === 'AMOUNT' && 'chip-on'" @click="editing.type = 'AMOUNT'">Nominal</button>
          </div>
          <div v-if="editing.type === 'PERCENT'"><label class="label" for="v-val">Diskon (%)</label><input id="v-val" v-model.number="editing.value" type="number" min="1" max="100" class="input"></div>
          <MoneyInput v-else id="v-amt" v-model="editing.value" label="Potongan" />
          <MoneyInput v-if="editing.type === 'PERCENT'" id="v-max" v-model="maxDiscount" label="Maksimal potongan" placeholder="Tanpa batas" />
        </div>
        <div class="space-y-4">
          <MoneyInput id="v-min" v-model="editing.min_purchase" label="Minimal belanja" placeholder="Tanpa minimal" />
          <div><label class="label" for="v-quota">Kuota pemakaian</label><input id="v-quota" v-model="quotaText" type="number" min="0" class="input" placeholder="Tanpa batas">
            <p v-if="editing.id" class="text-xs text-ink-2 mt-1">Sudah dipakai {{ editing.used_count }}×</p></div>
          <ToggleSwitch v-model="editing.stackable" label="Bisa digabung dengan promo"
            :subtitle="editing.stackable ? 'Voucher memotong total setelah promo' : 'Sistem memilih yang paling hemat untuk pelanggan: promo atau voucher'" />
          <div class="grid grid-cols-2 gap-2">
            <div><label class="label" for="v-sd">Mulai</label><input id="v-sd" v-model="editing.start_date" type="date" class="input"></div>
            <div><label class="label" for="v-ed">Berakhir</label><input id="v-ed" v-model="editing.end_date" type="date" class="input"></div>
          </div>
          <div><div class="label">Hari berlaku</div><DaysPicker v-model="editing.days_mask" /></div>
          <BranchScope v-model="editing.branch_ids" />
          <ToggleSwitch v-model="editing.is_active" label="Aktif" />
        </div>
      </div>
      <template #footer>
        <button v-if="editing.id" class="btn-ghost text-danger mr-auto" @click="confirmDelete = true"><Trash2 class="h-4 w-4" /> Hapus</button>
        <button class="btn-outline" @click="editing = null">Batal</button>
        <button class="btn-primary" :disabled="busy" @click="save">Simpan Voucher</button>
      </template>
    </UiModal>
    <ConfirmDialog v-if="confirmDelete && editing" :title="`Hapus voucher ${editing.code}?`" danger confirm-text="Hapus" :busy="busy"
      message="Riwayat transaksi yang memakai voucher ini tetap tersimpan." @confirm="remove" @close="confirmDelete = false" />
  </div>
</template>
