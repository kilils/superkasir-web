<script setup lang="ts">
const props = withDefaults(defineProps<{
  title: string; message?: string; confirmText?: string; danger?: boolean; reasonLabel?: string; busy?: boolean
}>(), { message: '', confirmText: 'Ya', reasonLabel: '' })
const emit = defineEmits<{ confirm: [reason: string]; close: [] }>()
const reason = ref('')
const ok = computed(() => !props.reasonLabel || reason.value.trim().length > 0)
</script>

<template>
  <UiModal :title="title" @close="emit('close')">
    <p v-if="message" class="text-ink-2 mb-3 whitespace-pre-line">{{ message }}</p>
    <div v-if="reasonLabel" class="mb-2">
      <label class="label" for="confirm-reason">{{ reasonLabel }}</label>
      <input id="confirm-reason" v-model="reason" class="input" maxlength="200" autofocus @keyup.enter="ok && emit('confirm', reason.trim())">
    </div>
    <template #footer>
      <button class="btn-outline" @click="emit('close')">Batal</button>
      <button :class="danger ? 'btn-danger' : 'btn-primary'" :disabled="!ok || busy" @click="emit('confirm', reason.trim())">{{ confirmText }}</button>
    </template>
  </UiModal>
</template>
