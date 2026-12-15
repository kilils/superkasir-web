<script setup lang="ts">
import type { DeviceInfo } from '~/composables/useDevice'
definePageMeta({ layout: 'blank', public: true })
useHead({ title: 'Daftarkan Perangkat — SuperKasir' })

const { device, save, forget } = useDevice()
const session = useSession()
const toast = useToast()
const needsSetup = ref(false)
const busy = ref(false)
const error = ref('')
const f = reactive({ email: '', password: '', name: 'Kasir 2', kind: 'POS' as DeviceInfo['kind'] })
const KINDS = [
  { v: 'POS', label: 'Kasir', hint: 'Transaksi & pembayaran' },
  { v: 'KITCHEN', label: 'Tablet Dapur', hint: 'Proses pesanan' },
  { v: 'TV', label: 'TV Dapur', hint: 'Tampilan saja, teks besar' },
] as const

onMounted(async () => {
  const s = await $fetch<{ needsSetup: boolean }>('/api/setup/status').catch(() => null)
  needsSetup.value = !!s?.needsSetup
})

async function register() {
  error.value = ''
  busy.value = true
  const sb = useSupabase()
  try {
    const sync = useSync()
    await sync.reload()
    if (sync.count) throw new Error(`Masih ada ${sync.count} transaksi yang belum terkirim di perangkat ini. Sinkronkan dulu.`)
    const { data, error: e } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password })
    if (e || !data.session) throw new Error('Email atau kata sandi Owner salah')
    const res = await $fetch<{ deviceToken: string; device: DeviceInfo }>('/api/devices/register', {
      method: 'POST', body: { name: f.name, kind: f.kind }, headers: { authorization: `Bearer ${data.session.access_token}` },
    })
    save(res.deviceToken, res.device)
    await sb.auth.signOut() // keluar dari sesi email; staf masuk dengan PIN
    session.staff = null
    session.store = null
    toast.success(`Perangkat "${res.device.name}" (${res.device.code}) terdaftar`)
    await navigateTo('/login')
  } catch (e) {
    await sb.auth.signOut().catch(() => {})
    error.value = errorMessage(e)
  } finally {
    busy.value = false
    f.password = ''
  }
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

    <div v-else-if="needsSetup">
      <p class="text-ink-2 mb-6">Toko belum disiapkan. Buat akun Owner terlebih dahulu.</p>
      <NuxtLink to="/setup" class="btn-primary w-full">Mulai setup</NuxtLink>
    </div>

    <form v-else class="space-y-4" @submit.prevent="register">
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
      <p v-if="error" class="text-danger text-sm" role="alert">{{ error }}</p>
      <button class="btn-primary w-full h-12" :disabled="busy">{{ busy ? 'Mendaftarkan…' : 'Daftarkan Perangkat' }}</button>
    </form>
  </div>
</template>
