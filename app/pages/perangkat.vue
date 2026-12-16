<script setup lang="ts">
import type { DeviceInfo } from '~/composables/useDevice'
definePageMeta({ layout: 'blank', public: true })
useHead({ title: 'Daftarkan Perangkat — SuperKasir' })

const { device, save, forget } = useDevice()
const session = useSession()
const toast = useToast()
const needsSetup = ref(false)
/** Pesan bila server gagal mengecek status toko (mis. env Supabase di hosting belum benar). */
const statusError = ref('')
const statusDetail = ref('')
/** Sakelar Owner aktif: browser baru didaftarkan otomatis sebagai Kasir. */
const autoBusy = ref(false)
const busy = ref(false)
const error = ref('')
const f = reactive({ email: '', password: '', name: 'Kasir 2', kind: 'POS' as DeviceInfo['kind'] })
/** Toko dengan beberapa cabang: Owner memilih cabang perangkat setelah masuk. */
const branchChoices = ref<{ id: string; name: string }[]>([])
const branchId = ref<string | null>(null)
const KINDS = [
  { v: 'POS', label: 'Kasir', hint: 'Transaksi & pembayaran' },
  { v: 'KITCHEN', label: 'Tablet Dapur', hint: 'Proses pesanan' },
  { v: 'TV', label: 'TV Dapur', hint: 'Tampilan saja, teks besar' },
] as const

onMounted(async () => {
  try {
    const s = await $fetch<{ needsSetup: boolean; openDevices?: boolean }>('/api/setup/status')
    needsSetup.value = !!s.needsSetup
    if (s.openDevices && !device.value) await autoRegister()
  } catch (e) {
    statusError.value = errorMessage(e)
    statusDetail.value = (e as { data?: { data?: { why?: string } } })?.data?.data?.why ?? ''
  }
})

async function autoRegister() {
  autoBusy.value = true
  try {
    const sync = useSync()
    await sync.reload()
    if (sync.count) return // ada transaksi lama yang belum terkirim: biarkan Owner menangani lewat form
    const res = await $fetch<{ deviceToken: string; device: DeviceInfo }>('/api/devices/auto', { method: 'POST' })
    save(res.deviceToken, res.device)
    await navigateTo('/login')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    autoBusy.value = false
  }
}

async function register() {
  error.value = ''
  busy.value = true
  const sb = useSupabase()
  try {
    const sync = useSync()
    await sync.reload()
    if (sync.count) throw new Error(`Masih ada ${sync.count} transaksi yang belum terkirim di perangkat ini. Sinkronkan dulu.`)
    let token = (await sb.auth.getSession()).data.session?.access_token
    if (!branchChoices.value.length || !token) {
      const { data, error: e } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password })
      if (e || !data.session) throw new Error('Email atau kata sandi Owner salah')
      token = data.session.access_token
      const branches = await sbQuery<{ id: string; name: string }[]>(sb.from('branches').select('id, name').eq('is_active', true).order('sort_order').order('created_at'))
      if (branches.length > 1) {
        // Tetap masuk sebentar sampai Owner memilih cabang.
        branchChoices.value = branches
        branchId.value = null
        return
      }
    }
    if (branchChoices.value.length && !branchId.value) throw new Error('Pilih cabang perangkat ini')
    const res = await $fetch<{ deviceToken: string; device: DeviceInfo }>('/api/devices/register', {
      method: 'POST', body: { name: f.name, kind: f.kind, branchId: branchId.value ?? undefined }, headers: { authorization: `Bearer ${token}` },
    })
    branchChoices.value = []
    save(res.deviceToken, res.device)
    await sb.auth.signOut({ scope: 'local' }) // keluar dari sesi email; staf masuk dengan PIN
    session.staff = null
    session.store = null
    toast.success(`Perangkat "${res.device.name}" (${res.device.code}) terdaftar`)
    await navigateTo('/login')
  } catch (e) {
    if (!(branchChoices.value.length && !branchId.value)) {
      await sb.auth.signOut({ scope: 'local' }).catch(() => {})
      branchChoices.value = []
    }
    error.value = errorMessage(e)
  } finally {
    busy.value = false
    if (!branchChoices.value.length) f.password = ''
  }
}
async function cancelBranch() {
  branchChoices.value = []
  branchId.value = null
  f.password = ''
  await useSupabase().auth.signOut({ scope: 'local' }).catch(() => {})
}

async function unregister() {
  if (!confirm('Lepas perangkat ini? Perlu login email Owner untuk mendaftarkan lagi.')) return
  try { await session.logout() } catch (e) { toast.error(errorMessage(e)); return }
  forget()
}
</script>

<template>
  <div class="card w-full max-w-lg p-6 sm:p-8">
    <div class="flex items-center gap-3 mb-4">
      <StoreLogo class="h-10 w-10" />
      <h1 class="text-2xl font-bold">Perangkat</h1>
    </div>

    <div v-if="device">
      <p class="text-ink-2 mb-4">Browser ini sudah terdaftar.</p>
      <dl class="rounded-xl bg-maroon-50 p-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 mb-6">
        <dt class="text-ink-2">Nama</dt><dd class="font-semibold">{{ device.name }}</dd>
        <dt class="text-ink-2">Kode</dt><dd class="font-semibold">{{ device.code }}</dd>
        <dt class="text-ink-2">Jenis</dt><dd class="font-semibold">{{ KINDS.find(k => k.v === device!.kind)?.label }}</dd>
      </dl>
      <div class="flex gap-2">
        <NuxtLink to="/login" class="btn-primary flex-1">Ke layar masuk</NuxtLink>
        <button class="btn-outline" @click="unregister">Lepas perangkat</button>
      </div>
    </div>

    <div v-else-if="autoBusy" class="py-6 text-center text-ink-2" role="status">Menyiapkan perangkat…</div>

    <div v-else-if="needsSetup">
      <p class="text-ink-2 mb-6">Toko belum disiapkan. Buat akun Owner terlebih dahulu.</p>
      <NuxtLink to="/setup" class="btn-primary w-full">Mulai setup</NuxtLink>
    </div>

    <form v-else class="space-y-4" @submit.prevent="register">
      <div v-if="statusError" class="rounded-xl border-2 border-danger/40 bg-red-50 p-3 text-sm" role="alert" data-testid="status-error">
        <p class="font-semibold text-danger">Server belum terhubung ke database</p>
        <p class="text-ink-2 mt-1">{{ statusError }}. Periksa environment variable Supabase di hosting (lihat README), lalu deploy ulang.</p>
        <p v-if="statusDetail" class="mt-2 font-medium break-words" data-testid="status-detail">{{ statusDetail }}</p>
      </div>
      <p class="text-ink-2">Browser ini belum terdaftar. Owner masuk dengan email & kata sandi untuk mendaftarkannya.</p>
      <div><label class="label" for="r-email">Email Owner</label><input id="r-email" v-model="f.email" type="email" class="input" autocomplete="username" required></div>
      <div><label class="label" for="r-pw">Kata sandi</label><input id="r-pw" v-model="f.password" type="password" class="input" autocomplete="current-password" required></div>
      <div><label class="label" for="r-name">Nama perangkat</label><input id="r-name" v-model="f.name" class="input" maxlength="40" required></div>
      <div>
        <span class="label">Jenis perangkat</span>
        <div class="grid grid-cols-3 gap-2">
          <button v-for="k in KINDS" :key="k.v" type="button" class="rounded-xl border p-3 text-left transition"
            :class="f.kind === k.v ? 'border-maroon bg-maroon-50 ring-2 ring-maroon/20' : 'border-line hover:bg-maroon-50'"
            :aria-pressed="f.kind === k.v" @click="f.kind = k.v">
            <div class="font-semibold text-sm">{{ k.label }}</div>
            <div class="text-xs text-ink-2">{{ k.hint }}</div>
          </button>
        </div>
      </div>
      <div v-if="branchChoices.length" class="rounded-xl border-2 border-maroon/40 bg-maroon-50 p-3">
        <span class="label">Cabang perangkat ini</span>
        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Cabang perangkat">
          <button v-for="b in branchChoices" :key="b.id" type="button" role="radio" class="chip" :class="branchId === b.id && 'chip-on'"
            :aria-checked="branchId === b.id" @click="branchId = b.id">{{ b.name }}</button>
        </div>
        <p class="text-xs text-ink-2 mt-2">Hanya staf yang ditugaskan di cabang ini yang muncul di layar masuk perangkat ini.</p>
      </div>
      <p v-if="error" class="text-danger text-sm" role="alert">{{ error }}</p>
      <button class="btn-primary w-full h-12" :disabled="busy || (branchChoices.length > 0 && !branchId)">{{ busy ? 'Mendaftarkan…' : 'Daftarkan Perangkat' }}</button>
      <button v-if="branchChoices.length" type="button" class="btn-ghost w-full" @click="cancelBranch">Batal</button>
    </form>
  </div>
</template>
