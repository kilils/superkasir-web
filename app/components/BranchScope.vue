<script setup lang="ts">
/** Pilih cabang tempat promo/voucher berlaku. Kosong = semua cabang. Tidak tampil bila hanya ada satu cabang. */
const model = defineModel<string[]>({ required: true })
const session = useSession()
const show = computed(() => session.branches.length > 1)
function toggle(id: string) {
  model.value = model.value.includes(id) ? model.value.filter((x) => x !== id) : [...model.value, id]
}
</script>

<template>
  <div v-if="show">
    <h3 class="font-semibold mb-2">Cabang</h3>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Cabang berlaku">
      <button type="button" class="chip" :class="!model.length && 'chip-on'" :aria-pressed="!model.length" @click="model = []">Semua cabang</button>
      <button v-for="b in session.branches" :key="b.id" type="button" class="chip" :class="model.includes(b.id) && 'chip-on'"
        :aria-pressed="model.includes(b.id)" @click="toggle(b.id)">{{ b.name }}</button>
    </div>
  </div>
</template>
