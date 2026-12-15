<script setup lang="ts">
import { Plus, BadgePercent } from 'lucide-vue-next'
import { describeSchedule, localNow, scheduleStatus } from '#shared/schedule'
import { describePromo, PROMO_TYPES, type PromoForm } from '~/utils/promo'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Promo — SuperKasir' })

const { catalog, toast, reload } = useCatalogAdmin()
const session = useSession()
await reload()
const now = localNow(session.timezone)
const promos = computed(() => (catalog.promos as unknown as PromoForm[]).slice().sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name)))
const sched = (p: PromoForm) => ({ startDate: p.start_date, endDate: p.end_date, daysMask: p.days_mask, startMinute: p.start_minute, endMinute: p.end_minute })
const editing = ref<PromoForm | null | undefined>(undefined)

async function toggle(p: PromoForm) {
  try {
    await sbQuery(useSupabase().from('promos').update({ is_active: !p.is_active }).eq('id', p.id!))
    p.is_active = !p.is_active
  } catch (e) { toast.error(errorMessage(e)) }
}
async function saved() { editing.value = undefined; await reload() }
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8">
      <PageHeader title="Promo" subtitle="Diterapkan otomatis di kasir sesuai jadwal">
        <NuxtLink to="/kelola/voucher" class="btn-outline">Voucher</NuxtLink>
        <button class="btn-primary" @click="editing = null"><Plus class="h-5 w-5" /> Promo Baru</button>
      </PageHeader>
      <EmptyState v-if="!promos.length" :icon="BadgePercent" title="Belum ada promo" text="Contoh: Diskon 10% hari Senin, Happy hour minuman 14:00–16:00" />
      <ul class="grid gap-3 md:grid-cols-2">
        <li v-for="p in promos" :key="p.id" class="card p-4 flex items-start gap-3">
          <button class="flex-1 min-w-0 text-left" :aria-label="`Edit promo ${p.name}`" @click="editing = p">
            <div class="flex flex-wrap items-center gap-2"><span class="font-semibold">{{ p.name }}</span><StatusPill :status="scheduleStatus(p.is_active, sched(p), now)" /></div>
            <div class="text-xs text-ink-3">{{ PROMO_TYPES[p.type].label }}</div>
            <div class="text-sm mt-1">{{ describePromo(p, catalog.data) }}</div>
            <div class="text-xs text-ink-2 mt-0.5">{{ describeSchedule(sched(p)) }}</div>
          </button>
          <button role="switch" :aria-checked="p.is_active" :aria-label="`Aktifkan promo ${p.name}`"
            class="relative h-7 w-12 shrink-0 rounded-full transition mt-1" :class="p.is_active ? 'bg-maroon' : 'bg-line'" @click="toggle(p)">
            <span class="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all" :class="p.is_active ? 'left-6' : 'left-1'" />
          </button>
        </li>
      </ul>
    </div>
    <PromoEditor v-if="editing !== undefined" :promo="editing" @close="editing = undefined" @saved="saved" />
  </div>
</template>
