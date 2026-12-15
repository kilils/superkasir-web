<script setup lang="ts">
import type { DeviceInfo } from '~/composables/useDevice'
definePageMeta({ layout: 'blank', public: true })
useHead({ title: 'Setup Toko — SuperKasir' })

const { save } = useDevice()
const toast = useToast()
const status = ref<{ needsSetup: boolean; needsCode: boolean } | null>(null)
const busy = ref(false)
const error = ref('')
const f = reactive({
  storeName: 'Ayam Warkop Sofiah', address: 'Cibinong, Bogor', phone: 'WA 0878-2175-8085',
  ownerName: 'Owner', email: '', password: '', password2: '', pin: '', pin2: '', deviceName: 'Kasir 1', setupCode: '',
})

onMounted(async () => {
  status.value = await $fetch('/api/setup/status').catch(() => null)
  if (status.value && !status.value.needsSetup) await navigateTo('/perangkat')
})

const problems = computed(() => {
  const p: string[] = []
  if (!/^\S+@\S+\.\S+$/.test(f.email)) p.push('Isi email Owner yang valid')
  if (f.password.length < 8) p.push('Kata sandi minimal 8 karakter')
  else if (f.password !== f.password2) p.push('Ulangi kata sandi dengan benar')
  if (!/^\d{4,6}$/.test(f.pin)) p.push('PIN Owner 4–6 angka')
  else if (f.pin !== f.pin2) p.push('Ulangi PIN dengan benar')
  return p
})

async function submit() {
  error.value = ''
  if (problems.value.length) { error.value = problems.value[0] ?? ''; return }
  busy.value = true
  try {
    const res = await $fetch<{ deviceToken: string; device: DeviceInfo }>('/api/setup', { method: 'POST', body: f })
    save(res.deviceToken, res.device)
    toast.success('Toko siap. Silakan masuk dengan PIN Owner.')
    await navigateTo('/login')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="card w-full max-w-2xl p-6 sm:p-8" @submit.prevent="submit">
    <div class="flex items-center gap-3 mb-1">
      <StoreLogo class="h-10 w-10" />
      <h1 class="text-2xl font-bold">Buat akun Owner</h1>
    </div>
    <p class="text-ink-2 mb-6">Setup ini hanya dilakukan sekali. Browser ini otomatis menjadi perangkat kasir pertama.</p>

    <div v-if="status && !status.needsSetup" class="text-ink-2">Toko sudah disiapkan. Mengalihkan…</div>
    <template v-else>
      <fieldset class="grid sm:grid-cols-2 gap-4 mb-6">
        <legend class="font-semibold text-maroon mb-2">Profil toko</legend>
        <div class="sm:col-span-2"><label class="label" for="s-name">Nama toko</label><input id="s-name" v-model="f.storeName" class="input" maxlength="80" required></div>
        <div><label class="label" for="s-addr">Alamat</label><input id="s-addr" v-model="f.address" class="input" maxlength="200"></div>
        <div><label class="label" for="s-phone">Telepon / WA</label><input id="s-phone" v-model="f.phone" class="input" maxlength="60"></div>
      </fieldset>
      <fieldset class="grid sm:grid-cols-2 gap-4 mb-6">
        <legend class="font-semibold text-maroon mb-2">Akun Owner</legend>
        <div><label class="label" for="o-name">Nama Owner</label><input id="o-name" v-model="f.ownerName" class="input" maxlength="40" required></div>
        <div><label class="label" for="o-email">Email</label><input id="o-email" v-model="f.email" type="email" class="input" autocomplete="username" required></div>
        <div><label class="label" for="o-pw">Kata sandi</label><input id="o-pw" v-model="f.password" type="password" class="input" autocomplete="new-password" minlength="8" required></div>
        <div><label class="label" for="o-pw2">Ulangi kata sandi</label><input id="o-pw2" v-model="f.password2" type="password" class="input" autocomplete="new-password" required></div>
        <div><label class="label" for="o-pin">PIN Owner (4–6 angka)</label><input id="o-pin" v-model="f.pin" type="password" inputmode="numeric" maxlength="6" class="input" autocomplete="off" required></div>
        <div><label class="label" for="o-pin2">Ulangi PIN</label><input id="o-pin2" v-model="f.pin2" type="password" inputmode="numeric" maxlength="6" class="input" autocomplete="off" required></div>
        <p class="sm:col-span-2 text-sm text-ink-2">Email & kata sandi dipakai untuk mendaftarkan perangkat baru dan memantau toko dari jauh. PIN dipakai untuk masuk di kasir.</p>
      </fieldset>
      <fieldset class="grid sm:grid-cols-2 gap-4 mb-6">
        <legend class="font-semibold text-maroon mb-2">Perangkat ini</legend>
        <div><label class="label" for="d-name">Nama perangkat</label><input id="d-name" v-model="f.deviceName" class="input" maxlength="40" required></div>
        <div v-if="status?.needsCode"><label class="label" for="d-code">Kode setup</label><input id="d-code" v-model="f.setupCode" class="input" autocomplete="off" required></div>
      </fieldset>
      <p class="rounded-xl bg-gold-100 text-gold-ink text-sm p-3 mb-4">
        Staf bawaan <b>Kasir</b> (PIN 1111) dan <b>Dapur</b> (PIN 3333) juga dibuat. Segera ganti PIN-nya.
      </p>
      <p v-if="error" class="text-danger text-sm mb-3" role="alert">{{ error }}</p>
      <button class="btn-primary w-full h-12 text-base" :disabled="busy">{{ busy ? 'Menyiapkan…' : 'Buat Toko & Akun Owner' }}</button>
    </template>
  </form>
</template>
