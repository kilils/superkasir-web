<script setup lang="ts">
const emit = defineEmits<{ close: []; opened: [] }>()
const shift = useShift()
const toast = useToast()
const cash = ref(0)
const busy = ref(false)
async function open() {
  busy.value = true
  try {
    await shift.open(cash.value)
    toast.success('Shift dibuka')
    emit('opened')
  } catch (e) { toast.error(errorMessage(e)) } finally { busy.value = false }
}
</script>

<template>
  <UiModal title="Buka Shift" @close="emit('close')">
    <p class="text-ink-2 mb-4">Masukkan modal awal (uang tunai di laci kasir) sebelum mulai transaksi.</p>
    <MoneyInput id="shift-cash" v-model="cash" label="Modal awal" placeholder="0" autofocus />
    <template #footer>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button class="btn-primary" :disabled="busy" @click="open">Buka Shift</button>
    </template>
  </UiModal>
</template>
