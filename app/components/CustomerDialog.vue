<script setup lang="ts">
const props = defineProps<{ name: string; table: string; note: string; required: boolean; confirmText?: string }>()
const emit = defineEmits<{ close: []; save: [name: string, table: string, note: string] }>()
const n = ref(props.name), t = ref(props.table), no = ref(props.note)
const valid = computed(() => !props.required || !!(n.value.trim() || t.value.trim()))
function save() { if (valid.value) emit('save', n.value, t.value, no.value) }
</script>

<template>
  <UiModal title="Nama Pemesan & Meja" @close="emit('close')">
    <form class="space-y-4" @submit.prevent="save">
      <div class="grid grid-cols-[1fr_2fr] gap-3">
        <div><label class="label" for="c-table">No. meja</label><input id="c-table" v-model="t" class="input" maxlength="10" placeholder="mis. 5 atau A2"></div>
        <div><label class="label" for="c-name">Nama pemesan</label><input id="c-name" v-model="n" class="input" maxlength="40" autofocus></div>
      </div>
      <div><label class="label" for="c-note">Catatan pesanan (opsional)</label><textarea id="c-note" v-model="no" class="input h-20 py-2" maxlength="300" /></div>
      <p v-if="required && !valid" class="text-danger text-sm">Isi minimal salah satu: nama pemesan atau no. meja.</p>
      <button type="submit" class="hidden" />
    </form>
    <template #footer>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button class="btn-primary" :disabled="!valid" @click="save">{{ confirmText ?? 'Simpan' }}</button>
    </template>
  </UiModal>
</template>
