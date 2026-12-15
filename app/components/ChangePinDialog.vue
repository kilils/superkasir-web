<script setup lang="ts">
const emit = defineEmits<{ close: [] }>()
const session = useSession()
const toast = useToast()
const oldPin = ref('')
const newPin = ref('')
const confirmPin = ref('')
const busy = ref(false)
const error = ref('')

const valid = computed(() => /^\d{4,6}$/.test(newPin.value) && newPin.value === confirmPin.value && /^\d{4,6}$/.test(oldPin.value))

async function submit() {
  error.value = ''
  if (newPin.value !== confirmPin.value) { error.value = 'PIN baru dan ulangannya tidak sama'; return }
  busy.value = true
  try {
    await session.changePin(oldPin.value, newPin.value)
    toast.success('PIN berhasil diganti')
    emit('close')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
const digits = (e: Event) => ((e.target as HTMLInputElement).value = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6))
</script>

<template>
  <UiModal title="Ganti PIN" @close="emit('close')">
    <form id="change-pin" class="space-y-3" @submit.prevent="submit">
      <label class="block"><span class="label">PIN lama</span>
        <input v-model="oldPin" class="input" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" @input="digits"></label>
      <label class="block"><span class="label">PIN baru (4–6 angka)</span>
        <input v-model="newPin" class="input" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" @input="digits"></label>
      <label class="block"><span class="label">Ulangi PIN baru</span>
        <input v-model="confirmPin" class="input" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" @input="digits"></label>
      <p class="text-xs text-ink-3">Hindari PIN mudah ditebak seperti 1111 atau 1234.</p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <button class="btn-outline" type="button" @click="emit('close')">Batal</button>
      <button class="btn-primary" type="submit" form="change-pin" :disabled="!valid || busy">{{ busy ? 'Menyimpan…' : 'Simpan PIN' }}</button>
    </template>
  </UiModal>
</template>
