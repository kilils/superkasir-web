<script setup lang="ts">
import { validateVoucher } from '#shared/pricing'
import { localNow } from '#shared/schedule'
const emit = defineEmits<{ close: [] }>()
const cart = useCart()
const catalog = useCatalog()
const session = useSession()
const code = ref('')
const error = ref('')
const busy = ref(false)
async function apply() {
  const c = code.value.trim().toUpperCase()
  if (!c) return
  busy.value = true
  error.value = ''
  try {
    const v = await catalog.findVoucher(c)
    if (!v) { error.value = `Kode voucher "${c}" tidak ditemukan`; return }
    const err = validateVoucher(v, cart.priced.result.subtotal, localNow(session.timezone))
    if (err) { error.value = err; return }
    cart.setVoucher(v)
    emit('close')
  } catch (e) {
    error.value = errorMessage(e)
  } finally { busy.value = false }
}
</script>

<template>
  <UiModal title="Kode Voucher" @close="emit('close')">
    <form @submit.prevent="apply">
      <label class="label" for="v-code">Masukkan kode</label>
      <input id="v-code" v-model="code" class="input uppercase tracking-wider" maxlength="20" autofocus autocomplete="off" @input="error = ''">
      <p v-if="error" class="text-danger text-sm mt-2" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button class="btn-primary" :disabled="busy || !code.trim()" @click="apply">Pakai</button>
    </template>
  </UiModal>
</template>
