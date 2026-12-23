<script setup lang="ts">
import { referenceLabel, type Reference } from './linked';

defineProps<{ references?: Reference[]; open?: boolean }>();
</script>

<template>
  <details v-for="r in references" :key="referenceLabel(r)" class="reference" :open="open && !!r.lines?.length">
    <summary>{{ referenceLabel(r) }}</summary>
    <pre v-if="r.lines?.length"><span v-for="[n, text] in r.lines" :key="n" :class="{ cited: n === r.line }"><i aria-hidden="true">{{ n }}</i>{{ text }}
</span></pre>
    <small v-else>{{ r.item ? 'Claude looked this up in ' + r.source + '.' : 'Claude opened this file.' }}</small>
  </details>
</template>

<style scoped>
.reference { margin-top: 8px; font-size: 13px }
.reference summary { color: var(--purple); font-weight: 570; cursor: pointer; overflow-wrap: anywhere }
pre { margin: 6px 0 0; padding: 8px 0; background: #f3f4f9; border-radius: 8px; font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere }
pre span { display: block; padding: 0 12px 0 48px; text-indent: -38px; min-height: 1.6em }
pre i { display: inline-block; width: 38px; text-indent: 0; color: var(--muted); font-style: normal; user-select: none }
.cited { background: #fff3cf }
small { display: block; margin-top: 4px }
</style>
