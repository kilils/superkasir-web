<script setup lang="ts">
import { ScrollText, Search, ReceiptText, Clock, Package, UtensilsCrossed, BadgePercent, ShieldCheck, Settings, CheckCheck } from 'lucide-vue-next'
import { dayRange, fmtDay, fmtTime } from '~/utils/dates'
import { AUDIT_GROUPS, AUDIT_SENSITIVE, FIELD_LABEL, auditGroup, type AuditGroup, type AuditRow } from '~/utils/audit'
import { ROLE_LABEL, type Role } from '~/utils/settings'

definePageMeta({ minRole: 'OWNER' })
useHead({ title: 'Log Aktivitas — SuperKasir' })

const session = useSession()
const toast = useToast()
const tz = session.timezone
const PAGE = 100
const ICON: Record<AuditGroup, unknown> = {
  ORDER: ReceiptText, SHIFT: Clock, STOCK: Package, MENU: UtensilsCrossed, PROMO: BadgePercent, ACCESS: ShieldCheck, SETTINGS: Settings, REVIEW: CheckCheck,
}

const range = ref<[string, string]>(['', ''])
const group = ref<AuditGroup | ''>('')
const q = ref('')
const rows = ref<AuditRow[]>([])
const more = ref(false)
const loading = ref(false)
const devices = ref<Record<string, string>>({})
staffFetch<{ id: string; name: string; code: string }[]>('/api/devices')
  .then((list) => (devices.value = Object.fromEntries(list.map((d) => [d.id, `${d.name} (${d.code})`])))).catch(() => {})

let seq = 0
async function load(append = false) {
  if (!range.value[0]) return
  const my = ++seq
  loading.value = true
  try {
    const [from] = dayRange(range.value[0], tz)
    const [, to] = dayRange(range.value[1], tz)
    let query = useSupabase().from('audit_log').select('id, at, staff_name, staff_role, device_id, branch_id, action, summary, details')
      .gte('at', from).lt('at', to).order('id', { ascending: false }).limit(PAGE + 1)
    if (group.value) query = query.in('action', [...AUDIT_GROUPS[group.value].actions])
    const term = q.value.trim().replace(/[%_,()\\]/g, ' ').trim()
    if (term) query = query.ilike('summary', `%${term}%`)
    if (append && rows.value.length) query = query.lt('id', rows.value[rows.value.length - 1]!.id)
    const data = await sbQuery<AuditRow[]>(query)
    if (my !== seq) return
    more.value = data.length > PAGE
    rows.value = append ? [...rows.value, ...data.slice(0, PAGE)] : data.slice(0, PAGE)
  } catch (e) { toast.error(errorMessage(e)) } finally { if (my === seq) loading.value = false }
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, () => { clearTimeout(timer); timer = setTimeout(() => load(), 350) })
watch([range, group], () => load(), { immediate: true })

const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
const byDay = computed(() => {
  const out: { day: string; items: AuditRow[] }[] = []
  for (const r of rows.value) {
    const d = day(r.at)
    if (out.at(-1)?.day !== d) out.push({ day: d, items: [] })
    out.at(-1)!.items.push(r)
  }
  return out
})
const branchOf = (id: string | null | undefined) => (id && session.multiBranch ? session.branches.find((b) => b.id === id)?.name ?? '' : '')
const who = (r: AuditRow) => [r.staff_name || 'Sistem', ROLE_LABEL[r.staff_role as Role], r.device_id ? devices.value[r.device_id] : '', branchOf(r.branch_id)].filter(Boolean).join(' · ')
const expanded = ref<number | null>(null)
/** Rincian perubahan pengaturan: kunci → lama/baru. */
function changes(r: AuditRow) {
  const d = r.details as { old?: Record<string, unknown>; new?: Record<string, unknown> }
  if (!d.old || !d.new) return []
  return Object.keys({ ...d.old, ...d.new }).map((k) => ({ k, from: show(d.old![k]), to: show(d.new![k]) }))
}
const show = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'aktif' : 'nonaktif') : String(v))
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Log Aktivitas" subtitle="Catatan aksi penting oleh staf. Tidak bisa diubah atau dihapus." />
      <div class="space-y-3 mb-4">
        <DateRangeBar v-model="range" initial="week" />
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="chip" :class="!group && 'chip-on'" :aria-pressed="!group" @click="group = ''">Semua</button>
          <button v-for="(g, k) in AUDIT_GROUPS" :key="k" type="button" class="chip" :class="group === k && 'chip-on'" :aria-pressed="group === k" @click="group = k">{{ g.label }}</button>
        </div>
        <label class="relative block max-w-md">
          <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input v-model="q" type="search" class="input pl-9" placeholder="Cari: nomor nota, nama menu, nama staf…" aria-label="Cari log">
        </label>
      </div>

      <EmptyState v-if="!loading && !rows.length" :icon="ScrollText" title="Belum ada aktivitas" text="Tidak ada catatan pada filter ini." />

      <div class="space-y-5" :class="loading && 'opacity-60'" data-testid="audit-list">
        <section v-for="g in byDay" :key="g.day">
          <h2 class="text-sm font-semibold text-ink-2 mb-2">{{ fmtDay(g.day, true) }}</h2>
          <ul class="card divide-y divide-line/50">
            <li v-for="r in g.items" :key="r.id" class="p-3 lg:p-4">
              <button type="button" class="w-full text-left flex items-start gap-3" :aria-expanded="expanded === r.id" @click="expanded = expanded === r.id ? null : r.id">
                <span class="h-9 w-9 shrink-0 rounded-full grid place-items-center" :class="AUDIT_SENSITIVE.has(r.action) ? 'bg-danger/10 text-danger' : 'bg-maroon-50 text-maroon'">
                  <component :is="ICON[auditGroup(r.action)]" class="h-4 w-4" />
                </span>
                <span class="flex-1 min-w-0">
                  <span class="block font-medium break-words" data-testid="audit-summary">{{ r.summary }}</span>
                  <span class="block text-xs text-ink-2">{{ fmtTime(r.at, tz) }} · {{ who(r) }}</span>
                </span>
              </button>
              <div v-if="expanded === r.id && changes(r).length" class="mt-2 ml-12 text-sm rounded-xl bg-bg p-3 space-y-1">
                <div v-for="c in changes(r)" :key="c.k" class="grid grid-cols-[8rem_1fr] gap-2">
                  <span class="text-ink-2">{{ FIELD_LABEL[c.k] ?? c.k }}</span>
                  <span class="break-words"><span class="line-through text-ink-3">{{ c.from }}</span> → {{ c.to }}</span>
                </div>
              </div>
            </li>
          </ul>
        </section>
      </div>
      <div v-if="more" class="text-center mt-4">
        <button class="btn-outline" :disabled="loading" @click="load(true)">Muat lebih banyak</button>
      </div>
    </div>
  </div>
</template>
