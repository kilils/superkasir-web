<script setup lang="ts">
import { SCHEDULE_STATUS_LABEL, type ScheduleStatus } from '#shared/schedule'
defineProps<{ status: ScheduleStatus }>()
const CLS: Record<ScheduleStatus, string> = {
  RUNNING: 'bg-success/10 text-success', WAITING: 'bg-warning/10 text-warning', UPCOMING: 'bg-warning/10 text-warning',
  ENDED: 'bg-danger/10 text-danger', INACTIVE: 'bg-line/60 text-ink-2',
}
</script>

<template>
  <span class="inline-flex text-[11px] font-semibold rounded-full px-2 py-0.5" :class="CLS[status]">{{ SCHEDULE_STATUS_LABEL[status] }}</span>
</template>
