<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleMinus, LoaderCircle, TriangleAlert } from '@lucide/vue';

const icons = {
  Ready: CircleCheck, Allowed: CircleCheck,
  Pending: CircleDashed, 'Not tested': CircleDashed,
  Checking: LoaderCircle, Preparing: LoaderCircle,
  Unavailable: CircleMinus, 'No models': CircleMinus,
  'Needs attention': TriangleAlert,
};
defineProps<{ label: keyof typeof icons }>();
</script>

<template>
  <span class="setup-status" role="status">
    <component :is="icons[label]" aria-hidden="true" />{{ label }}
  </span>
</template>

<style scoped>
.setup-status {
  display: inline-flex; align-items: center; gap: 6px; border-radius: 99px; padding: 4px 9px;
  font-size: 13px; font-weight: 570; letter-spacing: normal; color: #505872; background: #f1f2f8;
}
svg { width: 16px; height: 16px; stroke-width: 2.3 }
.setup-status:has(.lucide-circle-check) { color: #135f59; background: #d9f4ee }
.setup-status:has(.lucide-loader-circle) { color: var(--purple); background: var(--pale) }
.setup-status:has(.lucide-triangle-alert) { color: #794500; background: #fff1d6 }
@media (prefers-reduced-motion: no-preference) {
  .lucide-loader-circle { animation: rotate 1s linear infinite }
}
@keyframes rotate { to { transform: rotate(360deg) } }
</style>
