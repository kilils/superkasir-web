<script setup lang="ts">
import { ROLE_LABEL, type Role } from '~/utils/settings'
import { homeFor } from '~/middleware/auth.global'
definePageMeta({ layout: 'blank' })
useHead({ title: 'Masuk — SuperKasir' })

interface StaffItem { id: string; name: string; role: Role; isDefaultPin: boolean }
const { device, headers, forget } = useDevice()
const session = useSession()
interface LoginInfo { store: { name: string; address: string }; branch?: { name: string; multi: boolean }; staff: StaffItem[] }
const info = ref<LoginInfo | null>(null)
const selected = ref<StaffItem | null>(null)
const pin = ref('')
const busy = ref(false)
const error = ref('')
const lockedUntil = ref<number>(0)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
  timer = setInterval(() => (now.value = Date.now()), 500)
  try {
    info.value = await $fetch('/api/auth/staff', { headers: headers() })
    if (info.value?.staff.length === 1) selected.value = info.value.staff[0] ?? null
  } catch (e: any) {
    if (e?.statusCode === 401) { forget(); await navigateTo('/perangkat') }
    else error.value = isNetworkError(e) ? 'Tidak ada koneksi internet. Masuk perlu internet; setelah masuk, kasir tetap bisa dipakai saat offline.' : errorMessage(e)
  }
})
onBeforeUnmount(() => clearInterval(timer))

const remaining = computed(() => Math.max(0, Math.ceil((lockedUntil.value - now.value) / 1000)))
const lockText = computed(() => `${Math.floor(remaining.value / 60)}:${String(remaining.value % 60).padStart(2, '0')}`)
const defaultPinUsers = computed(() => info.value?.staff.filter((s) => s.isDefaultPin) ?? [])

function pick(s: StaffItem) { selected.value = s; pin.value = ''; error.value = '' }

async function submit() {
  if (!selected.value || pin.value.length < 4 || busy.value || remaining.value > 0) return
  busy.value = true
  error.value = ''
  try {
    await session.loginWithPin(selected.value.id, pin.value)
    await navigateTo(homeFor(session.staff?.role))
  } catch (e: any) {
    const data = e?.data?.data
    if (e?.statusCode === 429 && data?.lockedUntil) lockedUntil.value = new Date(data.lockedUntil).getTime()
    else if (e?.statusCode === 401 && data?.attemptsLeft != null) error.value = `PIN salah. Sisa ${data.attemptsLeft} percobaan sebelum dikunci.`
    else if (e?.statusCode === 401) { forget(); await navigateTo('/perangkat') }
    else error.value = errorMessage(e)
  } finally {
    busy.value = false
    pin.value = ''
  }
}
watch(pin, (v) => { if (v.length === 6) submit() })

// ---- Lupa PIN: kode pemulihan mengembalikan PIN semua pengguna ke PIN bawaan.
const ROLE_ORDER: Role[] = ['OWNER', 'ADMIN', 'CASHIER', 'KITCHEN']
const recover = ref<{ code: string; busy: boolean; error: string; done: Record<string, string> | null } | null>(null)
function openRecover() { recover.value = { code: '', busy: false, error: '', done: null } }
async function submitRecover() {
  const r = recover.value!
  if (r.code.trim().length < 16) { r.error = 'Kode pemulihan minimal 16 karakter'; return }
  r.busy = true
  r.error = ''
  try {
    const res = await $fetch<{ count: number; pins: Record<string, string> }>('/api/auth/recover', { method: 'POST', headers: headers(), body: { code: r.code } })
    r.done = res.pins
    r.code = ''
    selected.value = null
    lockedUntil.value = 0
    info.value = await $fetch('/api/auth/staff', { headers: headers() })
  } catch (e: any) {
    const left = e?.data?.data?.attemptsLeft
    r.error = e?.statusCode === 401 && left != null ? `Kode pemulihan salah. Sisa ${left} percobaan.` : errorMessage(e)
  } finally { r.busy = false }
}
</script>

<template>
  <div class="card w-full max-w-4xl overflow-hidden grid md:grid-cols-[1fr_1.1fr]">
    <section class="bg-maroon-50 p-6 sm:p-8">
      <div class="flex items-center gap-3 mb-6">
        <StoreLogo class="h-12 w-12" />
        <div>
          <h1 class="text-xl font-bold leading-tight">{{ info?.store.name ?? 'SuperKasir' }}</h1>
          <p class="text-sm text-ink-2"><template v-if="info?.branch?.multi"><b class="text-maroon" data-testid="login-branch">Cabang {{ info.branch.name }}</b> · </template>{{ device?.name }} · {{ device?.code }}</p>
        </div>
      </div>
      <h2 class="font-semibold mb-3">Siapa yang bertugas?</h2>
      <div class="grid grid-cols-2 gap-2">
        <button v-for="s in info?.staff ?? []" :key="s.id" type="button"
          class="rounded-2xl border p-3 text-left transition"
          :class="selected?.id === s.id ? 'border-maroon bg-surface ring-2 ring-maroon/25' : 'border-line bg-surface/70 hover:bg-surface'"
          :aria-pressed="selected?.id === s.id" @click="pick(s)">
          <div class="h-10 w-10 rounded-full bg-maroon text-white grid place-items-center font-bold mb-2">{{ s.name.slice(0, 1).toUpperCase() }}</div>
          <div class="font-semibold truncate">{{ s.name }}</div>
          <div class="text-xs text-ink-2">{{ ROLE_LABEL[s.role] }}</div>
        </button>
      </div>
      <div v-if="defaultPinUsers.length" class="mt-5 rounded-xl bg-gold-100 text-gold-ink text-sm p-3" role="note">
        ⚠️ PIN bawaan masih dipakai: <b>{{ defaultPinUsers.map(s => s.name).join(', ') }}</b>. Ganti lewat menu Lainnya › Ganti PIN setelah masuk.
      </div>
    </section>

    <section class="p-6 sm:p-8 flex flex-col justify-center">
      <template v-if="selected">
        <p class="text-center text-ink-2 mb-1">Masukkan PIN</p>
        <p class="text-center text-lg font-bold mb-5">{{ selected.name }}</p>
        <div v-if="remaining > 0" class="rounded-xl bg-danger/10 text-danger p-4 text-center mb-4" role="alert">
          Terlalu banyak PIN salah. Coba lagi dalam <b>{{ lockText }}</b>
        </div>
        <PinPad v-model="pin" :disabled="busy || remaining > 0" @submit="submit" />
        <p v-if="error" class="text-danger text-sm text-center mt-4" role="alert">{{ error }}</p>
      </template>
      <p v-else class="text-center text-ink-2">Pilih nama Anda di sebelah kiri.</p>
      <div class="flex justify-center gap-4 mt-8 text-xs text-ink-3">
        <button type="button" class="hover:underline" @click="openRecover">Lupa PIN?</button>
        <NuxtLink to="/perangkat" class="hover:underline">Pengaturan perangkat</NuxtLink>
      </div>
    </section>

    <UiModal v-if="recover" title="Lupa PIN" @close="recover = null">
      <div v-if="recover.done" class="space-y-3 pb-2" data-testid="recover-done">
        <p class="rounded-xl bg-success/10 text-success p-3 text-sm font-semibold" role="status">PIN semua pengguna sudah dikembalikan ke PIN bawaan.</p>
        <dl class="grid grid-cols-2 gap-2 text-sm">
          <template v-for="r in ROLE_ORDER" :key="r">
            <dt class="text-ink-2">{{ ROLE_LABEL[r] }}</dt><dd class="font-mono font-bold">{{ recover.done[r] }}</dd>
          </template>
        </dl>
        <p class="text-sm text-ink-2">Semua yang sedang masuk sudah dikeluarkan. Setelah masuk, segera ganti PIN lewat <b>Lainnya › Ganti PIN</b>, dan PIN staf lewat <b>Pengguna</b>.</p>
      </div>
      <form v-else class="space-y-3 pb-2" @submit.prevent="submitRecover">
        <p class="text-sm text-ink-2">Masukkan <b>kode pemulihan</b> milik pemilik toko. PIN <b>semua pengguna</b> (termasuk Owner) akan dikembalikan ke PIN bawaan dan semua yang sedang masuk akan dikeluarkan.</p>
        <p class="text-sm text-ink-2">Lupa PIN staf saja? Minta Owner meresetnya di menu Pengguna.</p>
        <div>
          <label class="label" for="rc-code">Kode pemulihan</label>
          <input id="rc-code" v-model="recover.code" type="password" class="input font-mono" autocomplete="off" maxlength="200" autofocus>
        </div>
        <p v-if="recover.error" class="text-danger text-sm" role="alert">{{ recover.error }}</p>
        <button type="submit" class="hidden" />
      </form>
      <template #footer>
        <button class="btn-outline" @click="recover = null">{{ recover.done ? 'Tutup' : 'Batal' }}</button>
        <button v-if="!recover.done" class="btn-primary" :disabled="recover.busy" @click="submitRecover">Reset Semua PIN</button>
      </template>
    </UiModal>
  </div>
</template>
